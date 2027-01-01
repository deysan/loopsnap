// Proves that the finished images of the API and the Motion worker work, as they will run on AWS.
//
//   docker build --target api -t loopsnap-api .
//   docker build --target worker -t loopsnap-worker .
//   node scripts/images/check.mjs
//
// Takes about 3 minutes: "Parallax" needs that long with half a processor, and a smaller loop would not
// measure what the worker does. Everything else runs at the same time. The containers and the network
// have names of their own and are always removed; no port of this machine is used.
// Only Node built-ins.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { NEEDED, problemsOf } from '../ci/install-ffmpeg.mjs';
import { docker as realDocker, messageOf } from './docker.mjs';

export const API = 'loopsnap-api';
export const WORKER = 'loopsnap-worker';
const IMAGES = [API, WORKER];
const STYLES = ['slow_zoom', 'parallax'];

const ROOT = resolve(import.meta.dirname, '../..');
const MAX_APP_MB = 220;
const MAX_STOP_SECONDS = 10;
const START_MS = 60_000;
const TOTAL_MS = 10 * 60_000;

/** Packages that only the build needs. */
const BUILD_ONLY = [
  ...['next', 'playwright', 'playwright-core', '@playwright', 'drizzle-kit', 'typescript', 'npm'],
];
/** What must not be in an image, as a test of `find`: env files, the build secret, those packages. */
const FORBIDDEN = [
  ...['-name', '.env*', '-o', '-path', '/run/secrets/*'],
  ...BUILD_ONLY.flatMap((name) => ['-o', '-path', `*/node_modules/${name}`]),
];

/** As on Fargate later: nothing can be written except temporary files and uploads. */
const LOCKED = ['--read-only', '--tmpfs', '/tmp'];
/**
 * The size of the worker in ADR 0016. Without `--memory-swap` Docker would add up to 1 GB of swap where
 * the machine has any, and a loop could pass here that Fargate ends for its memory.
 */
const WORKER_SIZE = ['--cpus', '0.5', '--memory', '1g', '--memory-swap', '1g'];

const DATABASE = { user: 'loopsnap', password: 'loopsnap', name: 'loopsnap' };
// Public, test-only values. Production would ask for https addresses.
const SETTINGS = Object.entries({
  NODE_ENV: 'development',
  DATABASE_URL: `postgresql://${DATABASE.user}:${DATABASE.password}@db:5432/${DATABASE.name}`,
  BETTER_AUTH_SECRET: 'test-only-image-check-0123456789abcdef',
  UI_URL: 'http://localhost:3000',
}).flatMap(([name, value]) => ['--env', `${name}=${value}`]);

/**
 * @typedef {import('./docker.mjs').Docker} Docker
 *
 * @typedef {object} Context
 * @property {(...args: string[]) => Promise<import('./docker.mjs').Output>} docker
 * @property {(what: string) => string} container a new name; the container is removed at the end
 * @property {string} network
 * @property {AbortSignal} signal
 * @property {(point: string) => void} ok
 */

/** @param {boolean} condition @param {string} problem */
function must(condition, problem) {
  if (!condition) throw new Error(problem);
}

/**
 * Asks again until there is an answer.
 * @template T
 * @param {Context} context
 * @param {string} problem
 * @param {() => Promise<T | undefined>} ask
 * @param {string} [name] of a container: once it has ended, nobody will answer any more
 */
async function waitFor({ docker, signal }, problem, ask, name) {
  const endsAt = Date.now() + START_MS;
  let last = '';
  while (Date.now() < endsAt) {
    try {
      const answer = await ask();
      if (answer !== undefined) return answer;
    } catch (error) {
      signal.throwIfAborted();
      last = ` (${messageOf(error)})`;
    }
    if (name) {
      const format = '{{.State.Status}} {{.State.ExitCode}}';
      const { stdout } = await docker('inspect', '--format', format, name);
      const [status, code] = stdout.trim().split(' ');
      must(status !== 'exited', `${problem}: it ended by itself with exit code ${code}`);
    }
    await delay(250);
  }
  throw new Error(`${problem} after ${START_MS / 1000} s${last}`);
}

/**
 * Adds the last lines of a container's log to the error, because the cleanup removes them.
 * @param {Context} context
 * @param {string} name
 * @param {() => Promise<void>} check
 */
async function withLogs({ docker }, name, check) {
  try {
    await check();
  } catch (error) {
    // No log after Ctrl+C, or when the container never started: then the error itself says enough.
    const logs = await docker('logs', '--tail', '30', name).catch(() => undefined);
    const text = logs && (logs.stdout + logs.stderr).trim();
    if (!text) throw error;
    throw new Error(`${messageOf(error)}\nIts last lines:\n${text}`, { cause: error });
  }
}

/** @param {Context} context @param {string} image */
async function checkConfig({ docker, ok }, image) {
  const { stdout } = await docker('image', 'inspect', image);
  const [{ Os, Architecture, Config }] = JSON.parse(stdout);
  must(`${Os}/${Architecture}` === 'linux/arm64', `it is ${Os}/${Architecture}, not linux/arm64`);
  const user = String(Config.User ?? '');
  must(!/^(|0|root)(:|$)/.test(user), 'it runs as root');
  ok(`${image}: linux/arm64, user ${user}`);
}

/** @param {Context} context @param {string} image */
async function checkFiles({ docker, container, ok }, image) {
  // As root, or `find` would pass over what the user may not read.
  /** @param {string} program @param {string[]} args */
  const run = (program, ...args) =>
    docker(
      ...['run', '--rm', '--name', container('files'), '--network', 'none', '--user', '0'],
      ...['--entrypoint', program, image, ...args],
    );
  const [found, size] = await Promise.all([
    run('find', '/', '-xdev', '(', ...FORBIDDEN, ')', '-prune', '-print'),
    run('du', '-sm', '/app'),
  ]);
  const files = found.stdout.trim();
  must(files === '', `these must not be in it: ${files.split('\n').slice(0, 10).join(', ')}`);
  const megabytes = Number.parseInt(size.stdout, 10);
  must(megabytes <= MAX_APP_MB, `/app has ${megabytes} MB, more than ${MAX_APP_MB}`);
  ok(`${image}: /app has ${megabytes} MB, without env files, secrets and build tools`);
}

/** @param {Context} context */
async function checkFfmpeg({ docker, container, ok }) {
  const questions = ['-version', ...Object.keys(NEEDED).map((kind) => `-${kind}`)];
  /** @type {Map<string, string>} */
  const answers = new Map();
  await Promise.all(
    questions.map(async (question) => {
      const { stdout } = await docker(
        ...['run', '--rm', '--name', container('ffmpeg'), '--network', 'none', ...LOCKED],
        ...['--entrypoint', 'ffmpeg', WORKER, '-hide_banner', question],
      );
      answers.set(question, stdout);
    }),
  );
  const problems = problemsOf((args) => answers.get(args.at(-1) ?? '') ?? '');
  must(problems.length === 0, problems.join('; '));
  ok(`${WORKER}: its ffmpeg has everything that Motion needs`);
}

/** @param {Context} context @param {string} image @param {string} name of its container */
async function checkStop({ docker, ok }, image, name) {
  const startedAt = Date.now();
  await docker('stop', '--time', '60', name);
  const seconds = (Date.now() - startedAt) / 1000;
  const { stdout } = await docker('inspect', '--format', '{{.State.ExitCode}}', name);
  must(stdout.trim() === '0', `after docker stop the exit code is ${stdout.trim()}, not 0`);
  must(seconds <= MAX_STOP_SECONDS, `it took ${seconds.toFixed(1)} s to stop`);
  ok(`${image}: stops by itself in ${seconds.toFixed(1)} s with exit code 0`);
}

/**
 * Starts a program of an image next to the database.
 * @param {Context} context
 * @param {string} name
 * @param {string[]} rest more options, then the image
 */
const start = ({ docker, network }, name, ...rest) =>
  docker(
    ...['run', '--detach', '--name', name, '--network', network, ...LOCKED],
    ...['--volume', '/data/uploads', ...SETTINGS, ...rest],
  );

const ASK_HEALTH =
  'fetch("http://localhost:4000/api/health").then(async (r) => console.log(r.status, await r.text()))';
const WRITE_UPLOAD = 'require("node:fs").writeFileSync(process.env.UPLOAD_DIR + "/check", "")';

/** @param {Context} context @param {string} name of its container */
async function checkApi(context, name) {
  const { docker, ok } = context;
  await start(context, name, API);
  const health = await waitFor(
    context,
    'no answer from /api/health',
    async () => (await docker('exec', name, 'node', '-e', ASK_HEALTH)).stdout.trim(),
    name,
  );
  must(
    health.startsWith('200 ') && health.includes('"database":"up"'),
    `/api/health answers ${health}`,
  );
  await docker('exec', name, 'node', '-e', WRITE_UPLOAD);
  ok(`${API}: starts, /api/health answers ${health}, and uploads can be written`);
  await checkStop(context, API, name);
}

/** @param {Context} context @param {string} name of its container */
async function checkWorker(context, name) {
  const { docker, ok } = context;
  await start(context, name, ...WORKER_SIZE, WORKER);
  await waitFor(
    context,
    'the worker does not say "Worker ready"',
    async () => {
      const { stdout, stderr } = await docker('logs', name);
      return (stdout + stderr).includes('Worker ready') || undefined;
    },
    name,
  );
  ok(`${WORKER}: starts`);
  await checkStop(context, WORKER, name);
}

/**
 * The migrations twice, then both programs.
 * @param {Context} context
 * @param {string} postgres
 * @param {(name: string, check: () => Promise<void>) => Promise<void>} point
 */
async function checkPrograms(context, postgres, point) {
  const { docker, container, network, ok } = context;
  const db = container('db');
  await docker('network', 'create', network);
  await docker(
    ...['run', '--detach', '--name', db, '--network', network, '--network-alias', 'db'],
    ...['--tmpfs', '/var/lib/postgresql'],
    ...['--env', `POSTGRES_USER=${DATABASE.user}`, '--env', `POSTGRES_DB=${DATABASE.name}`],
    ...['--env', `POSTGRES_PASSWORD=${DATABASE.password}`, postgres],
  );
  /** @param {string} sql */
  const query = async (sql) => {
    // Over TCP: on the first start a temporary server listens on the socket only.
    const { stdout } = await docker(
      ...['exec', db, 'psql', '-h', '127.0.0.1', '-U', DATABASE.user, '-d', DATABASE.name],
      ...['-Atc', sql],
    );
    return stdout.trim();
  };
  await waitFor(context, 'the database does not answer', () => query('select 1'));

  const migrate = () =>
    docker(
      ...['run', '--rm', '--name', container('migrate'), '--network', network, ...LOCKED],
      ...[...SETTINGS, API, 'node', 'dist/database/migrate.js'],
    );
  const list = 'select id, hash, created_at from drizzle.__drizzle_migrations order by id';
  await migrate();
  const first = await query(list);
  must(first !== '', 'no migration was applied');
  await migrate();
  must((await query(list)) === first, 'the second run of the migrations changed something');
  ok(`${API}: applies ${first.split('\n').length} migrations, and a second run changes nothing`);

  const [api, worker] = [container('api'), container('worker')];
  await Promise.all([
    point(`${API}, start and stop`, () => withLogs(context, api, () => checkApi(context, api))),
    point(`${WORKER}, start and stop`, () =>
      withLogs(context, worker, () => checkWorker(context, worker)),
    ),
  ]);
}

/** @param {Context} context @param {string} style */
async function checkLoop({ docker, container, ok }, style) {
  const { stdout } = await docker(
    ...['run', '--rm', '--name', container(style), '--network', 'none', ...LOCKED, ...WORKER_SIZE],
    ...[WORKER, 'node', 'dist/animations/loop-check/main.js', style],
  );
  const line = stdout.trim().split('\n').at(-1) ?? '';
  const result = JSON.parse(line || '{}');
  must(
    result.style === style && result.mp4Bytes > 0 && result.gifBytes > 0 && result.posterBytes > 0,
    `no complete loop: ${line}`,
  );
  ok(`${WORKER}: a loop with 0.5 vCPU and 1 GB: ${line}`);
}

/** The PostgreSQL of docker-compose.yml. @param {string} compose the text of that file */
export function postgresOf(compose) {
  const image = /^\s*image: (postgres:\S+)$/m.exec(compose)?.[1];
  if (!image) throw new Error('docker-compose.yml names no PostgreSQL image');
  return image;
}

/**
 * @param {object} [options]
 * @param {Docker} [options.docker]
 * @param {AbortSignal} [options.signal] ends the run early; what was started is still removed
 * @param {(line: string) => void} [options.log]
 * @returns {Promise<boolean>} whether every point passed
 */
export async function checkImages({
  docker = realDocker,
  signal = new AbortController().signal,
  log = (line) => process.stdout.write(`${line}\n`),
} = {}) {
  const postgres = postgresOf(readFileSync(join(ROOT, 'docker-compose.yml'), 'utf8'));
  const id = `loopsnap-check-${randomUUID().slice(0, 8)}`;
  const limit = AbortSignal.any([signal, AbortSignal.timeout(TOTAL_MS)]);
  /** @type {string[]} */
  const containers = [];
  /** @type {Context} */
  const context = {
    docker: (...args) => docker(args, limit),
    container: (what) => {
      const name = `${id}-${what}-${containers.length}`;
      containers.push(name);
      return name;
    },
    network: id,
    signal: limit,
    ok: (point) => log(`ok      ${point}`),
  };
  let passed = true;
  /** @param {string} name @param {() => Promise<unknown>} check */
  const point = async (name, check) => {
    try {
      await check();
    } catch (error) {
      passed = false;
      log(`FAILED  ${name}: ${messageOf(error)}`);
    }
  };

  await Promise.all([
    ...IMAGES.flatMap((image) => [
      point(`${image}, settings`, () => checkConfig(context, image)),
      point(`${image}, files`, () => checkFiles(context, image)),
    ]),
    point(`${WORKER}, ffmpeg`, () => checkFfmpeg(context)),
    point('migrations', () => checkPrograms(context, postgres, point)),
    ...STYLES.map((style) => point(`${WORKER}, ${style}`, () => checkLoop(context, style))),
  ]);

  // Without the signal, so that it also runs after Ctrl+C. Most of them are gone by themselves, and
  // `--force` does not mind.
  await point('cleanup', () => docker(['rm', '--force', '--volumes', ...containers]));
  await point('cleanup', () => docker(['network', 'rm', '--force', id]));
  return passed;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const startedAt = Date.now();
  const interrupted = new AbortController();
  for (const name of /** @type {const} */ (['SIGINT', 'SIGTERM'])) {
    process.on(name, () => interrupted.abort(new Error(`interrupted by ${name}`)));
  }
  const passed = await checkImages({ signal: interrupted.signal });
  const seconds = ((Date.now() - startedAt) / 1000).toFixed(0);
  process.stdout.write(`The images ${passed ? 'PASSED' : 'FAILED'} in ${seconds} s\n`);
  process.exitCode = passed ? 0 : 1;
}
