import { describe, expect, it } from 'vitest';

import { NEEDED } from '../ci/install-ffmpeg.mjs';
import { API, checkImages, postgresOf, WORKER } from './check.mjs';

const LOOP = { mp4Bytes: 1, gifBytes: 1, posterBytes: 1 };
const FFMPEG = {
  '-version': 'ffmpeg version 7.1.1 Copyright',
  ...Object.fromEntries(
    Object.entries(NEEDED).map(([kind, names]) => [
      `-${kind}`,
      names.map((name) => ` V... ${name} text`).join('\n'),
    ]),
  ),
};

/**
 * What a healthy image answers.
 * @param {string[]} args
 * @returns {string}
 */
function healthy(args) {
  const has = (/** @type {string} */ text) => args.some((arg) => arg.includes(text));
  if (args[0] === 'image') {
    return JSON.stringify([{ Os: 'linux', Architecture: 'arm64', Config: { User: 'node' } }]);
  }
  if (has('/api/health')) return '200 {"status":"ok","database":"up"}';
  if (has('__drizzle_migrations')) return '1|a|1\n2|b|2';
  if (args[0] === 'logs') return 'Worker ready';
  if (args[0] === 'inspect') return '0\n';
  if (has('loop-check')) return `a warning\n${JSON.stringify({ style: args.at(-1), ...LOOP })}\n`;
  if (args.includes('du')) return '181\t/app\n';
  const question = /** @type {keyof typeof FFMPEG} */ (args.at(-1));
  return FFMPEG[question] ?? '';
}

/**
 * Runs the check against a Docker that does nothing.
 * @param {(args: string[]) => string | undefined} [answer] undefined: as a healthy image
 * @param {AbortSignal} [signal]
 */
async function run(answer = () => undefined, signal) {
  /** @type {string[][]} */
  const calls = [];
  /** @type {string[]} */
  const lines = [];
  const passed = await checkImages({
    docker: async (args, limit) => {
      calls.push(args);
      limit?.throwIfAborted();
      return { stdout: answer(args) ?? healthy(args), stderr: '' };
    },
    log: (line) => void lines.push(line),
    ...(signal && { signal }),
  });
  return { passed, calls, failed: lines.filter((line) => line.startsWith('FAILED')) };
}

/** Every container that was started must be in the command that removes them. @param {string[][]} calls */
function expectCleanUp(calls) {
  const named = calls
    .filter(([command]) => command === 'run')
    .map((args) => args[args.indexOf('--name') + 1]);
  const removed = calls.find(([command]) => command === 'rm') ?? [];
  expect(named.length).toBeGreaterThan(0);
  expect(removed).toEqual(expect.arrayContaining(named));
  const network = calls.find((args) => args[0] === 'network' && args[1] === 'create')?.[2];
  expect(calls.at(-1)).toEqual(['network', 'rm', '--force', network]);
}

/**
 * What is broken, what the check must say, and the answers that differ from a healthy image.
 * @typedef {[string, string, (args: string[]) => string | undefined]} Broken
 */
/** @type {Broken[]} */
const BROKEN = [
  [
    'an image for x86',
    'not linux/arm64',
    (args) =>
      args[0] === 'image'
        ? JSON.stringify([{ Os: 'linux', Architecture: 'amd64', Config: { User: 'node' } }])
        : undefined,
  ],
  ...['', 'root', '0', '0:0', 'root:node'].map(
    (User) =>
      /** @type {Broken} */ ([
        `the user "${User}"`,
        'runs as root',
        (args) =>
          args[0] === 'image'
            ? JSON.stringify([{ Os: 'linux', Architecture: 'arm64', Config: { User } }])
            : undefined,
      ]),
  ),
  [
    'a build tool in the image',
    'must not be in it: /app/node_modules/next',
    (args) => (args.includes('find') ? '/app/node_modules/next\n' : undefined),
  ],
  ['a large app', 'more than 220', (args) => (args.includes('du') ? '574\t/app\n' : undefined)],
  [
    'an old ffmpeg',
    'needs ffmpeg 7.1 or later',
    (args) => (args.at(-1) === '-version' ? 'ffmpeg version 6.1' : undefined),
  ],
  [
    'an API without its database',
    '/api/health answers 503',
    (args) =>
      args.some((arg) => arg.includes('/api/health')) ? '503 {"database":"down"}' : undefined,
  ],
  [
    'a program that had to be killed',
    'the exit code is 137',
    (args) => (args[0] === 'inspect' ? '137\n' : undefined),
  ],
  [
    'a loop without a GIF',
    'no complete loop',
    (args) =>
      args.some((arg) => arg.includes('loop-check'))
        ? JSON.stringify({ style: args.at(-1), ...LOOP, gifBytes: 0 })
        : undefined,
  ],
  [
    'no loop at all',
    'no complete loop',
    (args) => (args.some((arg) => arg.includes('loop-check')) ? '' : undefined),
  ],
];

describe('checkImages', () => {
  it('passes for healthy images and removes everything', async () => {
    const { passed, calls, failed } = await run();

    expect(failed).toEqual([]);
    expect(passed).toBe(true);
    expectCleanUp(calls);
  });

  it('makes both loops with half a processor, 1 GB and no network', async () => {
    const { calls } = await run();

    const loops = calls.filter((args) => args.some((arg) => arg.includes('loop-check')));
    expect(loops.map((args) => args.at(-1)).sort()).toEqual(['parallax', 'slow_zoom']);
    for (const args of loops) {
      const text = args.join(' ');
      expect(text).toContain('--cpus 0.5 --memory 1g --memory-swap 1g');
      expect(text).toContain('--network none');
      expect(text).toContain('--read-only');
    }
  });

  it.each(BROKEN)('names the point and still cleans up: %s', async (_, problem, answer) => {
    const { passed, calls, failed } = await run(answer);

    expect(passed).toBe(false);
    expect(failed.join('\n')).toContain(problem);
    expectCleanUp(calls);
  });

  it('stops waiting for a program that ended at the start, and shows its log', async () => {
    const { passed, calls, failed } = await run((args) => {
      if (args.some((arg) => arg.includes('/api/health'))) throw new Error('it is not running');
      if (args[0] === 'inspect') return 'exited 1\n';
      if (args[0] === 'logs') return "Cannot find module 'pg'\n";
      return undefined;
    });

    expect(passed).toBe(false);
    const end = `it ended by itself with exit code 1\nIts last lines:\nCannot find module 'pg'`;
    expect(failed.sort()).toEqual([
      `FAILED  ${API}, start and stop: no answer from /api/health: ${end}`,
      `FAILED  ${WORKER}, start and stop: the worker does not say "Worker ready": ${end}`,
    ]);
    expectCleanUp(calls);
  });

  it('keeps the reason when there is no log', async () => {
    const { failed } = await run((args) => {
      if (args.includes('--detach') && args.includes(API)) throw new Error('no space left');
      if (args[0] === 'logs' && args.includes('--tail')) throw new Error('No such container');
      return undefined;
    });

    expect(failed).toEqual([`FAILED  ${API}, start and stop: no space left`]);
  });

  it('fails when the second run of the migrations changes something', async () => {
    let runs = 0;
    const { passed, failed } = await run((args) =>
      args.some((arg) => arg.includes('__drizzle_migrations')) ? `${++runs}|a` : undefined,
    );

    expect(passed).toBe(false);
    expect(failed.join()).toContain('the second run of the migrations changed something');
  });

  it('fails for each image by its own name when Docker does not know them', async () => {
    const { passed, failed } = await run((args) => {
      if (args[0] === 'image') throw new Error('No such image');
      return undefined;
    });

    expect(passed).toBe(false);
    expect(failed).toEqual([
      `FAILED  ${API}, settings: No such image`,
      `FAILED  ${WORKER}, settings: No such image`,
    ]);
  });

  it('still cleans up after Ctrl+C', async () => {
    const interrupted = new AbortController();
    const { passed, calls } = await run((args) => {
      if (!args.some((arg) => arg.includes('/api/health'))) return undefined;
      // While it waits for the API: it must not go on asking.
      interrupted.abort(new Error('interrupted by SIGINT'));
      throw new Error('no answer yet');
    }, interrupted.signal);

    expect(passed).toBe(false);
    expectCleanUp(calls);
  });

  it('fails when the cleanup fails', async () => {
    const { passed, failed } = await run((args) => {
      if (args[0] === 'rm') throw new Error('the daemon is gone');
      return undefined;
    });

    expect(passed).toBe(false);
    expect(failed).toEqual(['FAILED  cleanup: the daemon is gone']);
  });
});

describe('postgresOf', () => {
  it('reads the image of the database', () => {
    expect(postgresOf('services:\n  db:\n    image: postgres:18.7-alpine3.25\n')).toBe(
      'postgres:18.7-alpine3.25',
    );
  });

  it('fails when there is none', () => {
    expect(() => postgresOf('services: {}')).toThrow('no PostgreSQL image');
  });
});
