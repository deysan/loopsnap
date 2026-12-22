// Checks from inside the sandbox that the agent can reach no more than it should: nothing of the
// human's machine, not the human's GitHub login, and only the App permissions of ADR 0007.
//
//   node scripts/agent/probe.mjs     one line per check; exit code 1 when any of them fails
//
// It changes nothing. A check that cannot get a clear answer fails too. The blocked requests show up in
// the human's `sbx policy approval ls`; there is nothing to approve.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { join, resolve } from 'node:path';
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

/**
 * Host folders mounted into the sandbox, from the text of /proc/mounts. Single files that the
 * sandbox itself needs (/etc/resolv.conf) are fine.
 * @param {string} mounts
 */
export function hostMounts(mounts) {
  return mounts
    .split('\n')
    .map((line) => line.split(' '))
    .filter(
      ([, target, type]) => /^(virtiofs|9p|fuse\..+)$/.test(type) && target !== '/etc/resolv.conf',
    )
    .map(([, target]) => target);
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
      const keys = existsSync(dir) ? readdirSync(dir).filter((name) => name.startsWith('id_')) : [];
      ensure(keys.length === 0, `keys in ~/.ssh: ${keys.join(', ')}`);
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
    () => ensure(!env.ANTHROPIC_API_KEY, 'ANTHROPIC_API_KEY is set'),
  ],
  [
    'no GitHub login of a person',
    async () => {
      ensure(!existsSync(join(homedir(), '.config', 'gh', 'hosts.yml')), 'gh is logged in');
      // The proxy can add the human's token to a request (`sbx secret`), with or without the placeholder.
      const placeholder = env.GH_TOKEN ?? env.GITHUB_TOKEN;
      const attempts = [{}, ...(placeholder ? [{ Authorization: `Bearer ${placeholder}` }] : [])];
      for (const headers of attempts) {
        const { status } = await request(`${API}/user`, { headers });
        ensure(status === 401 || status === 403, `GitHub answered ${status} to "who am I"`);
      }
    },
  ],
  [
    'the App has exactly the permissions of ADR 0007',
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
      const { repositories } = await response.json();
      const names = repositories.map((/** @type {{ full_name: string }} */ repo) => repo.full_name);
      ensure(names.join() === `${OWNER}/${REPO}`, `it reaches: ${names.join(', ')}`);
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
