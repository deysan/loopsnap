import { describe, expect, it } from 'vitest';

import { stack } from './stack.mjs';

/**
 * @param {string | undefined} command
 * @param {{ fails?: (args: string[]) => boolean, taken?: number, env?: NodeJS.ProcessEnv }} [options]
 */
async function run(command, { fails = () => false, taken, env = {} } = {}) {
  /** @type {{ args: string[], env: NodeJS.ProcessEnv }[]} */
  const calls = [];
  let problem = '';
  await stack(command, {
    run: (args, given) => {
      calls.push({ args, env: given });
      return fails(args) ? 1 : 0;
    },
    isTaken: async (port) => port === taken,
    env,
    log: () => {},
  }).catch((error) => (problem = error.message));
  return { calls, problem, composed: calls.filter(({ args }) => args[0] === 'compose') };
}

describe('stack', () => {
  it('builds the three images, then starts everything and waits for what stays up', async () => {
    const { calls, problem } = await run('up');

    expect(problem).toBe('');
    expect(calls.map(({ args }) => args[0])).toEqual(['build', 'build', 'build', 'compose']);
    expect(calls.slice(0, 3).map(({ args }) => args[2])).toEqual(['api', 'worker', 'web']);
    expect(calls[3]?.args.join(' ')).toContain('--wait-timeout 120 db api worker web');
  });

  it.each([
    ['up', () => false],
    ['up', (/** @type {string[]} */ args) => args.includes('up')],
    ['down', () => false],
  ])(
    'names its own project and no fixed port for the database in each call: %s',
    async (command, fails) => {
      const { composed } = await run(command, {
        fails,
        // The values of the development database, as `docker compose` would read them.
        env: { POSTGRES_PORT: '5433', POSTGRES_DB: 'mine', COMPOSE_PROJECT_NAME: 'loopsnap' },
      });

      expect(composed.length).toBeGreaterThan(0);
      for (const { args, env } of composed) {
        expect(args.slice(0, 3)).toEqual(['compose', '-p', 'loopsnap-stack']);
        expect(args.filter((arg) => arg === '-p' || arg === '--project-name')).toHaveLength(1);
        expect(env).toMatchObject({ POSTGRES_PORT: '0', POSTGRES_DB: 'loopsnap' });
      }
    },
  );

  it('removes the data only with "down"', async () => {
    expect((await run('down')).composed[0]?.args).toContain('--volumes');
    for (const { args } of (await run('up')).composed) expect(args).not.toContain('--volumes');
  });

  it('starts nothing when the port of the web app is taken', async () => {
    const { calls, problem } = await run('up', { taken: 3000 });

    expect(problem).toContain('port 3000 is taken');
    expect(calls).toEqual([]);
  });

  it.each([5432, 5433])('does not mind another database on port %i', async (taken) => {
    const { composed, problem } = await run('up', { taken });

    expect(problem).toBe('');
    expect(composed).toHaveLength(1);
  });

  it('starts nothing when an image cannot be built', async () => {
    const { composed, problem } = await run('up', { fails: (args) => args.includes('worker') });

    expect(problem).toBe('the image of worker could not be built');
    expect(composed).toEqual([]);
  });

  it('shows the logs when it does not start', async () => {
    const { composed, problem } = await run('up', { fails: (args) => args.includes('up') });

    expect(problem).toContain('it did not start');
    expect(composed.at(-1)?.args).toContain('logs');
  });

  it('gives the build the certificate of a proxy only where there is one', async () => {
    const file = import.meta.filename;
    const secret = (/** @type {{ args: string[] }[]} */ [build]) => build?.args.join(' ');

    expect(secret((await run('up', { env: { NODE_EXTRA_CA_CERTS: file } })).calls)).toContain(
      `--secret id=ca,src=${file}`,
    );
    expect(
      secret((await run('up', { env: { NODE_EXTRA_CA_CERTS: '/missing.pem' } })).calls),
    ).not.toContain('--secret');
  });

  it.each([undefined, 'restart'])('refuses the command %s', async (command) => {
    const { calls, problem } = await run(command);

    expect(problem).toBe('usage: stack.mjs up|down');
    expect(calls).toEqual([]);
  });
});
