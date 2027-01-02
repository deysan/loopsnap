// Where the end-to-end tests find their web app, backend and database, so that several git worktrees
// can run them at the same time.
//
// - The main checkout keeps the usual ports (3000, 4000), the compose project of docker-compose.yml
//   and the root env file.
// - An extra worktree (`git worktree add`) gets its own ports, compose project and database, computed
//   from its path. They win over the shell and the root env file, which hold the values of the main
//   checkout.
//
// Both keep files in the uploads folder. Only `E2E_STORAGE=s3` in the shell takes S3 instead, and then it
// must be a server on this machine (`storageOf`).
//
// Both always start their own servers, with the settings in `MOTION`. A running `pnpm dev` is never
// reused: nobody can see from outside whether it makes loops with the real provider, which costs money.
//
// e2e/playwright.config.ts and e2e/support/urls.ts import this file. As a CLI, in an extra worktree:
//   node scripts/e2e-stack.mjs up     delete its data, start and migrate an empty database (the
//                                     tests do this themselves)
//   node scripts/e2e-stack.mjs down   remove its container and its data
// Only Node built-ins.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  statSync,
} from 'node:fs';
import { connect } from 'node:net';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

/**
 * @typedef {object} Stack
 * @property {string} root
 * @property {boolean} isExtraWorktree
 * @property {string} webUrl
 * @property {string} apiUrl
 * @property {number} webPort
 * @property {number} apiPort
 * @property {string | null} project the compose project of an extra worktree
 * @property {Record<string, string>} env what the servers get on top of the shell and the root env file
 */

export const ROOT = realpathSync(resolve(dirname(fileURLToPath(import.meta.url)), '..'));

/** Below the ports that Linux and macOS hand out by themselves (from 32768 and 49152). */
const FIRST_WEB_PORT = 21_000;
const FIRST_API_PORT = 22_000;
const FIRST_DB_PORT = 23_000;
const SLOTS = 1_000;

/** Motion in every end-to-end run, whatever the shell or the root env file says. */
export const MOTION = {
  // Free, and sends nothing.
  ANIMATION_PROVIDER: 'mock',
  // `test:hang` ends here. Longer than `test:slow`, which takes 10 seconds.
  ANIMATION_TIME_LIMIT_SECONDS: '20',
  // Out of reach: the mock sets $0.27 aside for a loop, and one database can see many runs a day.
  // The backend knows this setting from T-B.6 on; before that it has no effect.
  ANIMATION_DAILY_BUDGET_USD: '1000',
  // Not a key. It hides a real one in the root env file, so even a mistake could not pay.
  FAL_KEY: 'end-to-end-tests-have-no-key',
};

/** This machine, as `URL` writes it: 127.1 becomes 127.0.0.1. */
const THIS_MACHINE = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/;

/**
 * Where a run keeps its files. It leaves hundreds of them behind, so it must never reach a real bucket.
 * `STORAGE_TYPE` does not count, neither in the shell nor in the root env file: there it is meant for
 * `pnpm dev`. Bucket, region and keys of the local server come from the shell as they are.
 * @param {NodeJS.ProcessEnv} shell
 * @returns {Record<string, string>}
 */
export function storageOf({ E2E_STORAGE: wanted, AWS_ENDPOINT_URL_S3: endpoint }) {
  if (!wanted || wanted === 'local') return { STORAGE_TYPE: 'local' };
  if (wanted !== 's3') throw new Error(`E2E_STORAGE is "${wanted}", but it must be local or s3.`);
  const url = URL.parse(endpoint ?? '');
  if (!endpoint || !url || !/^https?:$/.test(url.protocol) || !THIS_MACHINE.test(url.hostname)) {
    throw new Error(
      'E2E_STORAGE=s3 needs AWS_ENDPOINT_URL_S3 with the address of an S3 server on this machine, for ' +
        'example http://127.0.0.1:7070. The end-to-end tests never use a real bucket.',
    );
  }
  return {
    STORAGE_TYPE: 's3',
    AWS_ENDPOINT_URL_S3: endpoint,
    // With `true`, here or in a profile of AWS, the SDK would forget the address and call the real S3.
    AWS_IGNORE_CONFIGURED_ENDPOINT_URLS: 'false',
  };
}

/**
 * In a worktree made by `git worktree add`, `.git` is a file that points into the main repository.
 * @param {string} root
 */
export function isExtraWorktree(root) {
  const git = join(root, '.git');
  if (!existsSync(git) || !statSync(git).isFile()) return false;
  return /^gitdir: .*[\\/]worktrees[\\/][^\\/]+\s*$/.test(readFileSync(git, 'utf8'));
}

/**
 * @param {string} [root]
 * @param {NodeJS.ProcessEnv} [shell]
 * @returns {Stack}
 */
export function loadStack(root = ROOT, shell = process.env) {
  const always = { ...MOTION, ...storageOf(shell) };
  if (!isExtraWorktree(root)) {
    return {
      root,
      isExtraWorktree: false,
      webPort: 3000,
      apiPort: 4000,
      webUrl: 'http://localhost:3000',
      apiUrl: 'http://localhost:4000',
      project: null,
      env: always,
    };
  }

  const hash = createHash('sha256').update(root).digest();
  // Two worktrees can get the same slot, though rarely. Then the second one finds its ports taken
  // and stops; it never shares, because the project name holds more of the hash.
  const slot = hash.readUInt32BE(0) % SLOTS;
  const webPort = FIRST_WEB_PORT + slot;
  const apiPort = FIRST_API_PORT + slot;
  const dbPort = FIRST_DB_PORT + slot;
  const webUrl = `http://localhost:${webPort}`;
  const apiUrl = `http://localhost:${apiPort}`;

  const example = parseEnv(readFileSync(join(root, '.env.example'), 'utf8'));
  /** @param {string} name */
  const valueOf = (name) => {
    const value = example[name];
    if (value === undefined) throw new Error(`.env.example has no ${name}`);
    return value;
  };
  const databaseUrl = new URL(valueOf('DATABASE_URL'));
  databaseUrl.port = String(dbPort);

  const name = basename(root)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 30);
  return {
    root,
    isExtraWorktree: true,
    webPort,
    apiPort,
    webUrl,
    apiUrl,
    project: `loopsnap-e2e-${name}-${hash.toString('hex').slice(0, 8)}`,
    env: {
      ...always,
      POSTGRES_USER: valueOf('POSTGRES_USER'),
      POSTGRES_PASSWORD: valueOf('POSTGRES_PASSWORD'),
      POSTGRES_DB: valueOf('POSTGRES_DB'),
      POSTGRES_PORT: String(dbPort),
      DATABASE_URL: databaseUrl.href,
      PORT: String(apiPort),
      BETTER_AUTH_SECRET: valueOf('BETTER_AUTH_SECRET'),
      BETTER_AUTH_URL: apiUrl,
      UI_URL: webUrl,
      API_URL: apiUrl,
      UPLOAD_DIR: join(root, 'uploads'),
    },
  };
}

/** Whether something listens on a port of localhost. @param {number} port @returns {Promise<boolean>} */
export function answers(port) {
  return new Promise((done) => {
    const socket = connect({ host: 'localhost', port });
    socket.setTimeout(2_000);
    /** @param {boolean} result */
    const end = (result) => {
      socket.destroy();
      done(result);
    };
    socket.once('connect', () => end(true));
    socket.once('error', () => end(false));
    // Something takes the connection but does not answer: count it as taken.
    socket.once('timeout', () => end(true));
  });
}

/**
 * @template T
 * @param {() => T} read
 */
function attempt(read) {
  try {
    return read();
  } catch {
    return undefined;
  }
}

/**
 * The working folders of the processes that listen on a port, from /proc.
 * @param {number} port
 */
function listenerFoldersLinux(port) {
  const LISTEN = '0A';
  const inodes = ['/proc/net/tcp', '/proc/net/tcp6']
    .filter((file) => existsSync(file))
    .flatMap((file) => readFileSync(file, 'utf8').trim().split('\n').slice(1))
    .map((line) => line.trim().split(/\s+/))
    .filter((f) => f[3] === LISTEN && parseInt(f[1]?.split(':')[1] ?? '', 16) === port)
    .map((f) => `socket:[${f[9]}]`);
  /** @type {Map<string, string[]>} */
  const folders = new Map(inodes.map((inode) => [inode, []]));
  for (const pid of readdirSync('/proc').filter((entry) => /^\d+$/.test(entry))) {
    // Nothing to read: the process or the file is closed by now, or belongs to another user.
    for (const fd of attempt(() => readdirSync(`/proc/${pid}/fd`)) ?? []) {
      const found = folders.get(attempt(() => readlinkSync(`/proc/${pid}/fd/${fd}`)) ?? '');
      const folder = found && attempt(() => readlinkSync(`/proc/${pid}/cwd`));
      if (folder) found.push(folder);
    }
  }
  // A listener without a visible process makes the whole answer unknown.
  const all = [...folders.values()];
  return all.some((found) => found.length === 0) ? [] : all.flat();
}

/**
 * The same with `lsof`, which macOS has. Windows has neither, so there the owner stays unknown.
 * @param {number} port
 * @param {(args: string[]) => string} [run]
 */
export function listenerFoldersLsof(
  port,
  run = (args) => spawnSync('lsof', args, { encoding: 'utf8' }).stdout ?? '',
) {
  /** @param {string[]} args @param {string} field */
  const lsof = (args, field) =>
    run(['-nP', ...args])
      .split('\n')
      .filter((line) => line.startsWith(field))
      .map((line) => line.slice(1));
  const pids = lsof([`-iTCP:${port}`, '-sTCP:LISTEN', '-Fp'], 'p');
  const folders = pids.map((pid) => lsof(['-a', '-p', pid, '-d', 'cwd', '-Fn'], 'n')[0]);
  const known = folders.flatMap((folder) => (folder ? [folder] : []));
  return known.length === folders.length ? known : [];
}

/**
 * The checkout a folder is in: the nearest folder upwards with a `.git`. A worktree can be inside
 * the main checkout, so "starts with the same path" is not enough. A folder that is gone belongs to
 * nobody: a server can outlive its worktree, and the walk would then end at the main checkout.
 * @param {string} folder
 */
function checkoutOf(folder) {
  if (!existsSync(folder)) return null;
  for (let current = folder; ; current = dirname(current)) {
    if (existsSync(join(current, '.git'))) return realpathSync(current);
    if (dirname(current) === current) return null;
  }
}

/** @param {number} port */
function listenerFolders(port) {
  return process.platform === 'linux' ? listenerFoldersLinux(port) : listenerFoldersLsof(port);
}

/**
 * @param {Stack} stack
 * @param {number} port
 * @param {string[]} folders of the processes that listen there
 */
function taken(stack, port, folders) {
  const foreign = folders.find((folder) => checkoutOf(folder) !== stack.root) ?? folders[0];
  const owner = foreign
    ? `a process that runs in ${foreign}`
    : 'a process whose folder cannot be read';
  return new Error(
    `Port ${port} is taken by ${owner}. The end-to-end tests of ${stack.root} do not use it: it may ` +
      'run other code on another database, or make loops that cost money. Stop that process (for ' +
      'example `pnpm dev`), then run the tests again.',
  );
}

/** @param {Stack} stack @param {string[]} folders */
const allOurs = (stack, folders) =>
  folders.length > 0 && folders.every((folder) => checkoutOf(folder) === stack.root);

/**
 * Before the servers start. Stops the run when anything listens on one of its ports, also our own
 * `pnpm dev`.
 * @param {Stack} stack
 */
export async function assertPortsAreFree(stack) {
  for (const port of [stack.webPort, stack.apiPort]) {
    if (await answers(port)) throw taken(stack, port, listenerFolders(port));
  }
}

/**
 * After the servers have answered. Another checkout can take a port between the first check and the
 * start of our server; then its answer would look like ours.
 * @param {Stack} stack
 * @param {{ foldersOf?: (port: number) => string[], platform?: string, warn?: (text: string) => void }} [system]
 */
export function assertServersAreOurs(
  stack,
  {
    foldersOf = listenerFolders,
    platform = process.platform,
    warn = (text) => process.stderr.write(text),
  } = {},
) {
  for (const port of [stack.webPort, stack.apiPort]) {
    const folders = foldersOf(port);
    // Linux always shows the owner of a server this run has started. Elsewhere "unknown" can be our
    // own server, for example on Windows. The first check has found the port free.
    if (folders.length === 0 && platform !== 'linux') {
      warn(`e2e-stack: cannot read which checkout the server on port ${port} belongs to.\n`);
      continue;
    }
    if (!allOurs(stack, folders)) throw taken(stack, port, folders);
  }
}

/**
 * @param {Stack} stack
 * @param {string[]} args
 */
function compose({ root, project, env }, args) {
  const files = ['-f', 'docker-compose.yml', '--env-file', '.env.example'];
  return spawnSync('docker', ['compose', '-p', String(project), ...files, ...args], {
    cwd: root,
    env: { ...process.env, ...env },
    // Playwright shows only what a server command writes to stderr.
    stdio: ['ignore', 2, 2],
  }).status;
}

/** @param {Stack} stack */
function down(stack) {
  if (compose(stack, ['down', '-v']) !== 0) {
    throw new Error(`Could not remove the database of this worktree (project ${stack.project}).`);
  }
}

/**
 * Starts from an empty database: the data may be from another branch that had the same folder.
 * @param {Stack} stack
 */
function up(stack) {
  down(stack);
  if (compose(stack, ['up', '-d', '--wait', '--wait-timeout', '90']) !== 0) {
    throw new Error(
      `The database of this worktree did not start (project ${stack.project}, port ${stack.env.POSTGRES_PORT}).`,
    );
  }
  const migrate = spawnSync('pnpm', ['--filter', 'backend', 'db:migrate'], {
    cwd: stack.root,
    env: { ...process.env, ...stack.env },
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
  if (migrate.status !== 0) {
    throw new Error(
      `The migrations of this worktree failed.\n${migrate.stdout ?? ''}${migrate.stderr ?? ''}`,
    );
  }
}

/** @param {string | undefined} command */
function main(command) {
  const stack = loadStack();
  if (command !== 'up' && command !== 'down') throw new Error('usage: e2e-stack.mjs up|down');
  if (!stack.isExtraWorktree) {
    throw new Error(
      'This is the main checkout: its database holds your development data. Use `docker compose` here.',
    );
  }
  if (command === 'up') up(stack);
  else down(stack);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    main(process.argv[2]);
  } catch (error) {
    process.stderr.write(`e2e-stack: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
