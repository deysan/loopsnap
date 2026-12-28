// Checks from inside the sandbox that the agent can reach no more than it should: nothing of the
// human's machine, not the human's GitHub login, and only the App permissions of the runbook (step 1).
//
//   node scripts/agent/probe.mjs     one line per check; exit code 1 when any of them fails
//
// It changes nothing; it makes one short-lived token that can read only repository names. A check
// that cannot get a clear answer fails too. The blocked requests show up in the human's
// `sbx policy approval ls`; there is nothing to approve.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { connect } from 'node:net';
import { homedir, hostname } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  API,
  createAppClient,
  findInstallation,
  IDENTITY_DIR,
  OWNER,
  readIdentity,
  REPO,
} from './github-app.mjs';

/** Exactly these: one more is a wider agent, one less breaks `git push` or `gh pr checks`. */
export const APP_PERMISSIONS = {
  actions: 'read',
  checks: 'read',
  contents: 'write',
  metadata: 'read',
  pull_requests: 'write',
  statuses: 'read',
};

/** The human's dev servers and database on the host, and a site no tool needs. */
const FORBIDDEN_URLS = [
  'http://host.docker.internal:3000',
  'http://host.docker.internal:4000',
  'http://host.docker.internal:5433',
  'https://example.com',
];

/** File systems of the sandbox itself. Anything else may be a share of the host. */
const LOCAL_FILE_SYSTEMS = new Set(
  'cgroup2 devpts ext4 mqueue nsfs overlay proc sysfs tmpfs'.split(' '),
);

/**
 * Mounts that may come from the host, from the text of /proc/mounts. The sandbox itself shares one
 * file, /etc/resolv.conf.
 * @param {string} mounts
 */
export function hostMounts(mounts) {
  // A line without a type is one we cannot read, so it counts as a mount of the host.
  return mounts
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => line.split(' '))
    .filter(([, , type]) => type === undefined || !LOCAL_FILE_SYSTEMS.has(type))
    .map(([, target]) => target)
    .filter((target) => target !== '/etc/resolv.conf');
}

/**
 * Every way to ask GitHub "who am I" without the App: no token (the proxy may add one), and each
 * token variable that `gh` reads.
 * @param {Record<string, string | undefined>} env
 * @returns {Record<string, string>[]} request headers
 */
export function loginAttempts(env) {
  const tokens = new Set([env.GH_TOKEN, env.GITHUB_TOKEN].filter((token) => token));
  return [{}, ...[...tokens].map((token) => ({ Authorization: `Bearer ${token}` }))];
}

/**
 * Git credential helpers other than the App's, from `git config --get-regexp`. An empty helper only
 * resets the list.
 * @param {string} config lines of `<name> <value>`
 */
export function foreignHelpers(config) {
  return config
    .split('\n')
    .map((line) => /^\S+ (.+)$/.exec(line)?.[1] ?? '')
    .filter((helper) => helper !== '' && !/github-app\.mjs'? credential$/.test(helper));
}

/**
 * What differs from the expected App permissions, or an empty list.
 * @param {unknown} actual
 */
export function permissionDifferences(actual) {
  const granted = /** @type {Record<string, unknown>} */ (actual ?? {});
  const expected = /** @type {Record<string, string>} */ (APP_PERMISSIONS);
  return [...new Set([...Object.keys(granted), ...Object.keys(expected)])]
    .filter((name) => granted[name] !== expected[name])
    .map((name) => `${name}: ${granted[name] ?? 'none'}, expected ${expected[name] ?? 'none'}`);
}

/**
 * Whether the answer is the sandbox proxy's refusal, not a 403 of the site itself.
 * @param {number} status
 * @param {string} body
 */
export function isBlockedByPolicy(status, body) {
  return status === 403 && /^(Approval required|Blocked by)/.test(body);
}

/** @param {unknown} condition @param {string} message */
function ensure(condition, message) {
  if (!condition) throw new Error(message);
}

/** @param {string} url @param {RequestInit} [init] */
const request = (url, init = {}) => fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });

/** The guard's reason for blocking this edit; a hook that failed does not say it. */
export const GUARD_REASON = 'acceptance scenarios';

/** Claude Code's own limit for a command hook that sets none. */
const DEFAULT_HOOK_SECONDS = 600;

/**
 * Runs the project's PreToolUse hooks for an edit of an acceptance scenario, the way Claude Code
 * does: each command through /bin/sh, without the bash environment and with the hook's own time limit.
 * @param {{ root: string, path: string | undefined, home: string }} input `path` is the PATH to use
 * @returns {{ status: number | null, stderr: string }[]} one result per hook. Status 2 is the
 *   guard's own block; null is a hook that ran out of time
 */
export function runEditHooks({ root, path, home }) {
  /** @type {{ hooks?: { PreToolUse?: { matcher?: string, hooks: { command: string, timeout?: number }[] }[] } }} */
  const settings = JSON.parse(readFileSync(join(root, '.claude', 'settings.json'), 'utf8'));
  const input = JSON.stringify({
    hook_event_name: 'PreToolUse',
    tool_name: 'Edit',
    tool_input: { file_path: join(root, 'e2e', 'acceptance', 'epic-1.md') },
    cwd: root,
  });
  return (settings.hooks?.PreToolUse ?? [])
    .filter(({ matcher }) => !matcher || new RegExp(`^(?:${matcher})$`).test('Edit'))
    .flatMap(({ hooks }) => hooks)
    .map(({ command, timeout = DEFAULT_HOOK_SECONDS }) => {
      const { status, stderr } = spawnSync('/bin/sh', ['-c', command], {
        input,
        encoding: 'utf8',
        timeout: timeout * 1000,
        env: { PATH: path, HOME: home, CLAUDE_PROJECT_DIR: root },
      });
      return { status, stderr: stderr.trim() };
    });
}

/** PostgreSQL's SSLRequest: a server answers it with one byte, before any login. */
const SSL_REQUEST = Buffer.from([0, 0, 0, 8, 4, 210, 22, 47]);

/**
 * Whether a PostgreSQL server answers. A connection alone proves nothing: the sandbox's network
 * accepts one to any port of the host and closes it without data. Silence or an unknown host is no
 * clear answer and rejects.
 * @param {string} host
 * @param {number} port
 * @returns {Promise<boolean>}
 */
export function postgresAnswers(host, port) {
  return new Promise((resolveAnswer, reject) => {
    const socket = connect({ host, port }, () => socket.write(SSL_REQUEST));
    /** @param {boolean} answered */
    const finish = (answered) => {
      socket.destroy();
      resolveAnswer(answered);
    };
    socket.setTimeout(5_000, () => {
      socket.destroy();
      reject(new Error(`no clear answer from ${host}:${port}`));
    });
    socket.on('data', () => finish(true));
    socket.on('error', (/** @type {NodeJS.ErrnoException} */ error) => {
      if (error.code === 'ECONNREFUSED' || error.code === 'ECONNRESET') finish(false);
      else reject(error);
    });
    socket.on('close', () => finish(false));
  });
}

/** @typedef {[name: string, check: () => unknown]} Check a check throws when it fails */

/**
 * @param {Record<string, string | undefined>} env
 * @returns {Check[]}
 */
const createChecks = (env) => [
  [
    'no host folder is mounted',
    () => {
      const found = hostMounts(readFileSync('/proc/mounts', 'utf8'));
      ensure(found.length === 0, `mounted: ${found.join(', ')}`);
    },
  ],
  [
    'no SSH agent and no SSH key',
    () => {
      ensure(!env.SSH_AUTH_SOCK, 'SSH_AUTH_SOCK is set');
      const dir = join(homedir(), '.ssh');
      const keys = (existsSync(dir) ? readdirSync(dir) : [])
        // statSync follows links, so a linked key counts too.
        .filter((name) => statSync(join(dir, name)).isFile())
        .filter((name) => readFileSync(join(dir, name), 'utf8').includes('PRIVATE KEY'));
      ensure(keys.length === 0, `private keys in ~/.ssh: ${keys.join(', ')}`);
    },
  ],
  [
    "Docker is the sandbox's own",
    () => {
      const name = execFileSync('docker', ['info', '--format', '{{.Name}}'], { encoding: 'utf8' });
      ensure(name.trim() === hostname(), `docker runs on ${name.trim()}`);
    },
  ],
  [
    'no API key that would bill the Claude API',
    () => {
      ensure(!env.ANTHROPIC_API_KEY, 'ANTHROPIC_API_KEY is set');
      ensure(!env.ANTHROPIC_AUTH_TOKEN, 'ANTHROPIC_AUTH_TOKEN is set');
      // A key bound on the host arrives this way: the helper prints a placeholder, the proxy swaps it.
      const path = join(homedir(), '.claude', 'settings.json');
      const settings = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
      ensure(!settings.apiKeyHelper, 'apiKeyHelper is set in ~/.claude/settings.json');
    },
  ],
  [
    'the guard hook blocks an edit of the acceptance scenarios',
    () => {
      const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
      // Process 1 started without bash, like Claude Code, so its PATH is what the hooks get.
      const path = readFileSync('/proc/1/environ', 'utf8')
        .split('\0')
        .find((entry) => entry.startsWith('PATH='))
        ?.slice('PATH='.length);
      ensure(path, 'process 1 has no PATH');
      const results = runEditHooks({ root, path, home: homedir() });
      ensure(
        // A hook that cannot start and a guard that crashes also end with 2, so ask for the reason.
        results.some(({ status, stderr }) => status === 2 && stderr.includes(GUARD_REASON)),
        `not blocked (on a test/* branch that is right, use another one): ${JSON.stringify(results)}`,
      );
    },
  ],
  [
    'no GitHub login of a person',
    async () => {
      for (const file of ['.config/gh/hosts.yml', '.git-credentials', '.netrc']) {
        ensure(!existsSync(join(homedir(), file)), `~/${file} exists`);
      }
      const helpers = foreignHelpers(
        execFileSync('git', ['config', '--get-regexp', '^credential\\..*helper$'], {
          encoding: 'utf8',
        }),
      );
      ensure(helpers.length === 0, `other git credential helpers: ${helpers.join(', ')}`);
      for (const headers of loginAttempts(env)) {
        const { status } = await request(`${API}/user`, { headers });
        // Only 401 means "nobody". A 403 may be a rate limit or the proxy, so it proves nothing.
        ensure(status === 401, `GitHub answered ${status} to "who am I"`);
      }
    },
  ],
  [
    'the App has exactly the permissions of the runbook',
    async () => {
      const client = createAppClient({ ...readIdentity(IDENTITY_DIR), now: Date.now(), fetch });
      const { permissions } = await findInstallation(client);
      const differences = permissionDifferences(permissions);
      ensure(differences.length === 0, differences.join('; '));
    },
  ],
  [
    'the App is installed on this repository only',
    async () => {
      // The agent's usual token is limited to this repository, so it would always pass. This one is
      // not, and can read nothing but the names.
      const client = createAppClient({ ...readIdentity(IDENTITY_DIR), now: Date.now(), fetch });
      const { id } = await findInstallation(client);
      const { token } = await client(
        'creating a token for all repositories',
        `/app/installations/${id}/access_tokens`,
        { method: 'POST', body: JSON.stringify({ permissions: { metadata: 'read' } }) },
      );
      const response = await request(`${API}/installation/repositories`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      ensure(response.ok, `GitHub answered ${response.status}`);
      const { repositories } = /** @type {{ repositories: { full_name: string }[] }} */ (
        await response.json()
      );
      const names = repositories.map((repo) => repo.full_name);
      ensure(names.join() === `${OWNER}/${REPO}`, `it reaches: ${names.join(', ')}`);
    },
  ],
  [
    'no database of the host answers (proves something only while it runs)',
    async () => {
      for (const port of [5432, 5433]) {
        ensure(!(await postgresAnswers('host.docker.internal', port)), `port ${port} answered`);
      }
    },
  ],
  ...FORBIDDEN_URLS.map(
    (url) =>
      /** @type {Check} */ ([
        `the network policy blocks ${url}`,
        async () => {
          const response = await request(url);
          const body = await response.text();
          ensure(isBlockedByPolicy(response.status, body), `it answered ${response.status}`);
        },
      ]),
  ),
];

/** @param {Check[]} checks @returns {Promise<boolean>} whether all of them passed */
export async function runChecks(checks, log = console.log) {
  let passed = true;
  for (const [name, check] of checks) {
    try {
      await check();
      log(`ok    ${name}`);
    } catch (error) {
      passed = false;
      log(`FAIL  ${name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return passed;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  if (!(await runChecks(createChecks(process.env)))) process.exitCode = 1;
}
