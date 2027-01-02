// Acceptance scenario A2.3: `pnpm dev` starts every app, and Ctrl+C stops all of them.
//
//   node scripts/check-dev.mjs
//
// Needs the local database (docker compose up -d --wait) with its migrations, and ports 3000 and 4000
// free. Runs in the foreground and always ends: after 5 minutes at the latest. Exit code 0 only when
// every point passed.
//
// It signals only processes that it started. They carry a mark, so they are not looked up by name or
// port, and a server of somebody else is never touched. What is left after Ctrl+C fails the scenario,
// and is then cleaned up. A SIGKILL to this script itself is the one case in which servers can stay.
//
// A new process of `pnpm dev` is one more entry in APPS. Linux only, like the ticket driver.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseEnv, stripVTControlCharacters } from 'node:util';

import { answers, ROOT } from './e2e-stack.mjs';

/**
 * @typedef {object} App
 * @property {string} name
 * @property {RegExp} ready matches the line of the output that says so
 * @property {number} [port] must be free before and after
 * @property {{ url: string, text: string }} [page] must answer 200 with this text
 *
 * @typedef {object} Limits all in milliseconds
 * @property {number} start until every app is ready and every page has answered
 * @property {number} stop from Ctrl+C until nothing is left
 * @property {number} cleanup from SIGTERM until SIGKILL; the driver kills a step 10 s after its SIGTERM
 *
 * @typedef {object} Options
 * @property {App[]} [apps]
 * @property {string[]} [command]
 * @property {string} [root] the folder with .env.example, where the command runs
 * @property {NodeJS.ProcessEnv} [env]
 * @property {Limits} [limits]
 * @property {AbortSignal} [signal] ends the run early
 * @property {(line: string) => void} [log]
 */

/** @type {App[]} */
export const APPS = [
  {
    name: 'web',
    ready: /^web:dev:.*\bReady in\b/,
    port: 3000,
    page: { url: 'http://localhost:3000/login', text: 'Sign in to your account' },
  },
  {
    name: 'backend',
    ready: /^backend:dev:.*\bBackend ready on\b/,
    port: 4000,
    page: { url: 'http://localhost:4000/api/health', text: '"status":"ok"' },
  },
  // The worker of Motion: the same package, a process of its own, and nothing to open.
  { name: 'worker', ready: /^backend:dev:.*\bWorker ready\b/ },
];

/** @type {Limits} */
const LIMITS = { start: 4 * 60_000, stop: 15_000, cleanup: 4_000 };
const LOOK_EVERY_MS = 100;
const SHOWN_LINES = 30;

/** Optional settings that would change the run: other ports, a provider that costs money, or a bucket. */
const LEFT_OUT =
  /^(ANIMATION_\w+|FAL_KEY|OPENAI_API_KEY|PORT|API_URL|BETTER_AUTH_URL|UPLOAD_DIR|STORAGE_TYPE|AWS_\w+)$/;

/**
 * The shell without the optional settings, and with the example values on top.
 * @param {NodeJS.ProcessEnv} env
 * @param {string} example the text of .env.example
 * @returns {NodeJS.ProcessEnv}
 */
export function devEnvironment(env, example) {
  const kept = Object.entries(env).filter(([name]) => !LEFT_OUT.test(name));
  return { ...Object.fromEntries(kept), ...parseEnv(example) };
}

/** @typedef {{ pid: number, command: string }} Process */

/**
 * The running processes with the mark in their PATH. Every process inherits it, also one that detaches
 * itself while its parent ends, as the telemetry of Next.js does at Ctrl+C. A variable of our own would
 * not reach the apps: Turbo hides the ones it does not know, but always passes PATH.
 * @param {string} mark
 * @returns {Process[]}
 */
function processesWith(mark) {
  return readdirSync('/proc')
    .filter((name) => /^\d+$/.test(name))
    .flatMap((name) => {
      try {
        // A zombie has an empty environment, so it does not count.
        const variables = readFileSync(`/proc/${name}/environ`, 'utf8').split('\0');
        if (!variables.some((one) => one.startsWith('PATH=') && one.includes(mark))) return [];
        const command = readFileSync(`/proc/${name}/cmdline`, 'utf8').replaceAll('\0', ' ').trim();
        return [{ pid: Number(name), command }];
      } catch {
        return []; // it ended in the meantime, or belongs to somebody else
      }
    });
}

/** @param {number} pid negative: a process group @param {NodeJS.Signals} signal */
function send(pid, signal) {
  try {
    process.kill(pid, signal);
  } catch {
    // It has ended already.
  }
}

/** @param {Process[]} processes */
const names = (processes) =>
  processes.map(({ pid, command }) => `${pid} ${command.slice(-160)}`).join('; ');

/** @param {App[]} apps @returns {Promise<number[]>} */
async function takenPorts(apps) {
  const ports = apps.flatMap(({ port }) => (port === undefined ? [] : [port]));
  const taken = await Promise.all(ports.map(answers));
  return ports.filter((_, i) => taken[i]);
}

/** @param {App[]} apps @param {string[]} command @param {string} root @param {NodeJS.ProcessEnv} env */
function start(apps, [program = '', ...args], root, env) {
  const child = spawn(program, args, {
    cwd: root,
    env,
    detached: true, // a process group of its own, as in a terminal
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  /** @type {Set<App>} */
  const ready = new Set();
  /** @type {string[]} */
  const lines = [];
  const state = { ended: '', ready, lines };
  child.on('error', (error) => (state.ended = error.message));
  child.on('exit', (code, signal) => (state.ended = signal ?? `exit code ${code}`));
  for (const stream of [child.stdout, child.stderr]) {
    let rest = '';
    stream.setEncoding('utf8').on('data', (/** @type {string} */ chunk) => {
      const parts = (rest + chunk).split('\n');
      rest = parts.pop() ?? '';
      for (const line of parts.map(stripVTControlCharacters)) {
        for (const app of apps) if (app.ready.test(line)) ready.add(app);
        lines.push(line);
        if (lines.length > SHOWN_LINES) lines.shift();
      }
    });
  }
  return { child, state };
}

/** @param {{ url: string, text: string }} page @param {AbortSignal} signal */
async function openPage({ url, text }, signal) {
  let status;
  let body;
  try {
    const response = await fetch(url, { signal, redirect: 'manual' });
    status = response.status;
    body = await response.text();
  } catch (error) {
    // "fetch failed" alone says nothing: the cause has the reason.
    const { message, cause } = /** @type {Error} */ (error);
    const reason = cause instanceof Error ? `${message} (${cause.message})` : message;
    throw new Error(`no answer from ${url}: ${reason}`, { cause: error });
  }
  if (status !== 200 || !body.includes(text)) {
    throw new Error(`${url} answered ${status}, expected 200 with ${text}`);
  }
}

/**
 * Runs the scenario and reports each point.
 * @param {Options} [options]
 * @returns {Promise<boolean>} whether every point passed
 */
export async function checkDev({
  apps = APPS,
  command = ['pnpm', 'dev'],
  root = ROOT,
  env = process.env,
  limits = LIMITS,
  signal = new AbortController().signal,
  log = (line) => process.stdout.write(`${line}\n`),
} = {}) {
  /** @param {string} point */
  const ok = (point) => log(`ok      ${point}`);
  /** @param {unknown} error */
  const failed = (error) => {
    log(`FAILED  ${error instanceof Error ? error.message : String(error)}`);
    return false;
  };

  if (process.platform !== 'linux') return failed('this check needs Linux');
  if (existsSync(join(root, '.env'))) {
    // The backend takes from it whatever the shell does not have, also a provider that costs money.
    return failed(
      'there is a root .env file, so the apps would not run with the example values only',
    );
  }
  const taken = await takenPorts(apps);
  if (taken.length > 0) return failed(`port ${taken.join(' and ')} is taken; nothing was started`);
  if (signal.aborted) return failed(signal.reason);
  ok('the ports are free');

  const example = readFileSync(join(root, '.env.example'), 'utf8');
  const mark = `check-dev-${randomUUID()}`;
  const ours = () => processesWith(mark);
  const values = devEnvironment(env, example);
  // A folder that does not exist: nothing is ever found in it.
  values.PATH = [values.PATH, `/${mark}`].join(delimiter);
  const { child, state } = start(apps, command, root, values);
  if (child.pid === undefined) {
    await delay(0); // the reason comes as an event
    return failed(`${command.join(' ')} did not start: ${state.ended}`);
  }
  const pid = child.pid;
  let passed = false;
  try {
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(limits.start)]);
    while (state.ready.size < apps.length) {
      const missing = apps.filter((app) => !state.ready.has(app)).map(({ name }) => name);
      if (state.ended) throw new Error(`${command.join(' ')} ended before ready: ${state.ended}`);
      signal.throwIfAborted();
      if (deadline.aborted) {
        throw new Error(`not ready after ${limits.start / 1000} s: ${missing.join(', ')}`);
      }
      await delay(50);
    }
    ok(`ready: ${apps.map(({ name }) => name).join(', ')}`);

    for (const { page } of apps) {
      if (!page) continue;
      await openPage(page, deadline);
      ok(`${page.url} answers 200 with ${page.text}`);
    }

    if (state.ended) throw new Error(`${command.join(' ')} ended before Ctrl+C: ${state.ended}`);
    const sentAt = Date.now();
    send(-pid, 'SIGINT');
    let left = ours();
    let open = await takenPorts(apps);
    // One empty look is not enough: a process can start its successor and end while we read the list.
    let emptyLooks = 0;
    while (emptyLooks < 2 && Date.now() - sentAt < limits.stop) {
      signal.throwIfAborted();
      await delay(LOOK_EVERY_MS);
      left = ours();
      open = await takenPorts(apps);
      emptyLooks = left.length > 0 || open.length > 0 ? 0 : emptyLooks + 1;
    }
    const seconds = ((Date.now() - sentAt) / 1000).toFixed(1);
    if (emptyLooks < 2) {
      const what = [
        left.length > 0 && `still running: ${names(left)}`,
        open.length > 0 && `still listening on port ${open.join(' and ')}`,
      ].filter(Boolean);
      throw new Error(
        `${seconds} s after Ctrl+C: ${what.join('; ') || 'the last processes were just ending'}`,
      );
    }
    ok(`Ctrl+C: no process and no listener left after ${seconds} s (${state.ended})`);
    passed = true;
  } catch (error) {
    failed(error);
    log(`Last output of ${command.join(' ')}:`);
    for (const line of state.lines) log(`  | ${line}`);
  }

  const stopped = await cleanUp(ours, limits.cleanup);
  if (stopped.length > 0) {
    // Whatever was said before: what the cleanup finds was left after Ctrl+C.
    if (passed) passed = failed(`still running after all: ${names(stopped)}`);
    log(`cleanup: stopped what this check had started, ${stopped.length} in number`);
  }
  const rest = ours();
  if (rest.length > 0) passed = failed(`could not stop: ${names(rest)}`);
  // A process that is ending loses its environment, and so its mark, just before its sockets close.
  const closeBy = Date.now() + 1_000;
  let open = await takenPorts(apps);
  while (open.length > 0 && Date.now() < closeBy) {
    await delay(LOOK_EVERY_MS);
    open = await takenPorts(apps);
  }
  if (rest.length === 0 && open.length > 0) {
    passed = failed(
      `port ${open.join(' and ')} is taken by a process that this check did not start`,
    );
  }
  child.stdout.destroy();
  child.stderr.destroy();
  return passed;
}

/**
 * SIGTERM, then SIGKILL.
 * @param {() => Process[]} ours
 * @param {number} graceMs
 * @returns {Promise<Process[]>} what was running
 */
export async function cleanUp(ours, graceMs) {
  /** @type {Map<number, Process>} everything that any look has seen */
  const found = new Map();
  const look = () => {
    const now = ours();
    for (const one of now) {
      if (!found.has(one.pid)) send(one.pid, 'SIGTERM');
      found.set(one.pid, one);
    }
    return now;
  };
  const killAt = Date.now() + graceMs;
  while (look().length > 0 && Date.now() < killAt) await delay(LOOK_EVERY_MS);
  // Again and again: a process can start another one between the look and the signal.
  const giveUpAt = Date.now() + graceMs;
  for (let left = look(); left.length > 0 && Date.now() < giveUpAt; left = look()) {
    for (const { pid } of left) send(pid, 'SIGKILL');
    await delay(LOOK_EVERY_MS);
  }
  return [...found.values()];
}

/**
 * The command line: the same, and a signal ends it with a cleanup.
 * @param {Options} [options]
 */
export async function main(options) {
  const startedAt = Date.now();
  const interrupted = new AbortController();
  // They stay until the end, so a second Ctrl+C does not leave the servers behind.
  for (const name of /** @type {const} */ (['SIGINT', 'SIGTERM', 'SIGHUP'])) {
    process.on(name, () => interrupted.abort(new Error(`interrupted by ${name}`)));
  }
  // When whoever reads the output is gone, the cleanup still has to run.
  process.stdout.on('error', () => {});
  const passed = await checkDev({ ...options, signal: interrupted.signal });
  const seconds = ((Date.now() - startedAt) / 1000).toFixed(0);
  process.stdout.write(`A2.3 ${passed ? 'PASSED' : 'FAILED'} in ${seconds} s\n`);
  process.exit(passed ? 0 : 1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) await main();
