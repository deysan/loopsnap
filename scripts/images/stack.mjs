// Runs all of Loopsnap in containers on this machine: web, API, worker and a database of their own.
//
//   pnpm stack:up      builds the images and starts everything; then open http://localhost:3000
//   pnpm stack:down    removes the containers and their data
//
// It has its own compose project, and Docker chooses a free port for its database, so the development
// database of `docker compose up` is never touched. Loops come from the free mock provider.
// Needs Docker. Only Node built-ins.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

import { answers } from '../e2e-stack.mjs';
import { messageOf } from './docker.mjs';

const ROOT = resolve(import.meta.dirname, '../..');
/** `down -v` deletes the data of this project, so it must never be the one of the development data. */
const PROJECT = 'loopsnap-stack';
const WEB_PORT = 3000;
/** Docker chooses a free one: nobody needs this database from outside, and any fixed port may be taken. */
const ANY_FREE_PORT = '0';
const TARGETS = ['api', 'worker', 'web'];

/**
 * @typedef {(args: string[], env: NodeJS.ProcessEnv) => number | null} Run runs Docker, returns its exit code
 *
 * @typedef {object} System
 * @property {Run} run
 * @property {(port: number) => Promise<boolean>} isTaken
 * @property {NodeJS.ProcessEnv} env
 * @property {(line: string) => void} log
 */

/** @type {System} */
const REAL = {
  run: (args, env) => spawnSync('docker', args, { cwd: ROOT, env, stdio: 'inherit' }).status,
  isTaken: answers,
  env: process.env,
  log: (line) => process.stdout.write(`${line}\n`),
};

/** @param {System} system @param {string[]} args */
function compose({ run, env }, ...args) {
  const example = parseEnv(readFileSync(join(ROOT, '.env.example'), 'utf8'));
  return run(
    [
      ...['compose', '-p', PROJECT, '-f', 'docker-compose.yml', '--env-file', '.env.example'],
      ...['--profile', 'stack', ...args],
    ],
    // The shell wins over --env-file, and may hold the values of the development database.
    { ...env, ...example, POSTGRES_PORT: ANY_FREE_PORT },
  );
}

/** @param {System} system */
async function up(system) {
  const { run, isTaken, env, log } = system;
  if (await isTaken(WEB_PORT)) {
    throw new Error(
      `port ${WEB_PORT} is taken, and nothing was started. Stop what uses it: \`pnpm dev\`, an earlier stack (\`pnpm stack:down\`) or another program.`,
    );
  }
  // Behind a proxy with a certificate of its own, as in the agent's sandbox.
  const ca = env.NODE_EXTRA_CA_CERTS;
  const secret = ca && existsSync(ca) ? ['--secret', `id=ca,src=${ca}`] : [];
  for (const target of TARGETS) {
    const args = ['build', '--target', target, '--tag', `loopsnap-${target}`, ...secret, '.'];
    if (run(args, env) !== 0) throw new Error(`the image of ${target} could not be built`);
  }
  // Named, because `--wait` takes the end of a container for a failure, and the migrations do end.
  // Compose still runs them first: the API and the worker depend on them.
  const wait = ['--wait', '--wait-timeout', '120'];
  if (compose(system, 'up', '--detach', ...wait, 'db', ...TARGETS) !== 0) {
    compose(system, 'logs', '--tail', '30');
    throw new Error('it did not start. `pnpm stack:down` removes what is left.');
  }
  log(
    `Loopsnap runs on http://localhost:${WEB_PORT}. \`pnpm stack:down\` removes it and its data.`,
  );
}

/** @param {System} system */
function down(system) {
  if (compose(system, 'down', '--volumes', '--remove-orphans') !== 0) {
    throw new Error('not everything could be removed');
  }
}

/** @param {string | undefined} command @param {Partial<System>} [system] */
export async function stack(command, system) {
  const all = { ...REAL, ...system };
  if (command === 'up') await up(all);
  else if (command === 'down') down(all);
  else throw new Error('usage: stack.mjs up|down');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    await stack(process.argv[2]);
  } catch (error) {
    process.stderr.write(`stack: ${messageOf(error)}\n`);
    process.exitCode = 1;
  }
}
