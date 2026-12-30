import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { APPS, checkDev, cleanUp, devEnvironment } from './check-dev.mjs';
import { answers } from './e2e-stack.mjs';

const FAKE = fileURLToPath(new URL('./testing/fake-dev.mjs', import.meta.url));
const SCRIPT = new URL('./check-dev.mjs', import.meta.url).href;
const LIMITS = { start: 20_000, stop: 1_500, cleanup: 1_000 };
/**
 * For tests that start apps several times or wait for the limits above. On a busy CI runner they took
 * 3.9 to 5.0 seconds, and Vitest stops a test after 5.
 */
const SLOW = { timeout: 20_000 };

/** @type {string} */
let root;
/** @type {string[]} */
let lines;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'check-dev-test-'));
  writeFileSync(join(root, '.env.example'), 'DATABASE_URL=example\n');
  lines = [];
});

afterEach(() => rmSync(root, { recursive: true }));

async function freePort() {
  const server = createServer().listen(0);
  await once(server, 'listening');
  const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
  server.close();
  await once(server, 'close');
  return port;
}

/**
 * The same apps twice: for the fake `pnpm dev`, and as the check describes them.
 * @param {{ name: string, port?: number, mode?: string, text?: string }[]} fakes
 */
function setup(...fakes) {
  return {
    command: [process.execPath, FAKE, JSON.stringify(fakes)],
    root,
    env: testEnv(),
    limits: LIMITS,
    log: (/** @type {string} */ line) => void lines.push(line),
    apps: fakes.map(({ name, port }) => ({
      name,
      ready: new RegExp(`^${name}:dev: Ready`),
      ...(port && { port, page: { url: `http://localhost:${port}/`, text: 'hello' } }),
    })),
  };
}

/** Every process of a test inherits this, so the tests find what is left without the check's mark. */
const testEnv = () => ({ ...process.env, TEST_ROOT: root });
const leftovers = () =>
  readdirSync('/proc')
    .filter((name) => /^\d+$/.test(name))
    .filter((name) => {
      try {
        return readFileSync(`/proc/${name}/environ`, 'utf8').includes(`TEST_ROOT=${root}`);
      } catch {
        return false;
      }
    });

/**
 * The command line, with one app. Without `ready` it never gets ready.
 * @param {{ command: string[], limits: object, env: NodeJS.ProcessEnv, ready?: string }} options
 */
function spawnMain({ command, limits, env, ready = 'never' }) {
  const code = `import { main } from ${JSON.stringify(SCRIPT)};
    await main({ command: ${JSON.stringify(command)}, root: ${JSON.stringify(root)},
      limits: ${JSON.stringify(limits)}, apps: [{ name: 'web', ready: /${ready}/ }] });`;
  return spawn(process.execPath, ['--input-type=module', '-e', code], { env });
}

describe('devEnvironment', () => {
  it('leaves out the provider, the key and other ports, and the example wins', () => {
    const shell = {
      HOME: '/h',
      DATABASE_URL: 'mine',
      ANIMATION_PROVIDER: 'real',
      ANIMATION_FAL_MODEL: 'x',
      FAL_KEY: 'k',
      PORT: '5000',
      API_URL: 'http://elsewhere',
    };
    expect(devEnvironment(shell, 'DATABASE_URL=example\n# FAL_KEY=\n')).toEqual({
      HOME: '/h',
      DATABASE_URL: 'example',
    });
  });
});

describe('APPS', () => {
  it('knows the lines that the real apps print', () => {
    const printed = [
      'web:dev: ✓ Ready in 278ms',
      'backend:dev: Backend ready on http://localhost',
      'backend:dev: [Nest] 7 LOG [Worker] Worker ready',
    ];
    // Each line stands for one app, and for no other.
    expect(
      printed.map((line) => APPS.filter(({ ready }) => ready.test(line)).map(({ name }) => name)),
    ).toEqual([['web'], ['backend'], ['worker']]);
  });
});

describe.runIf(process.platform === 'linux')('checkDev', () => {
  it('passes when every app starts, answers and stops, also one without a port', async () => {
    const [one, two] = [await freePort(), await freePort()];
    const options = setup(
      { name: 'web', port: one },
      { name: 'backend', port: two },
      { name: 'worker' },
    );
    expect(await checkDev(options)).toBe(true);
    expect(lines).toEqual([
      'ok      the ports are free',
      'ok      ready: web, backend, worker',
      `ok      http://localhost:${one}/ answers 200 with hello`,
      `ok      http://localhost:${two}/ answers 200 with hello`,
      expect.stringMatching(/^ok {6}Ctrl\+C: no process and no listener left after/),
    ]);
    expect(leftovers()).toEqual([]);
  });

  // Three runs of the apps, one after the other.
  it('gives the apps the example values and no provider or key', SLOW, async () => {
    const port = await freePort();
    const options = setup({ name: 'web', port });
    const env = { ...options.env, DATABASE_URL: 'mine', ANIMATION_PROVIDER: 'real', FAL_KEY: 'k' };
    /** @param {string} text */
    const showsEnv = (text) => {
      const page = { url: `http://localhost:${port}/env`, text };
      return checkDev({ ...options, env, apps: options.apps.map((app) => ({ ...app, page })) });
    };
    expect(await showsEnv('"DATABASE_URL":"example"')).toBe(true);
    expect(await showsEnv('FAL_KEY')).toBe(false);
    expect(await showsEnv('ANIMATION_')).toBe(false);
  });

  it('fails when an app never gets ready, and leaves nothing', async () => {
    const port = await freePort();
    const options = setup({ name: 'web', port }, { name: 'backend', mode: 'silent' });
    expect(await checkDev({ ...options, limits: { ...LIMITS, start: 1_500 } })).toBe(false);
    expect(lines).toContain('FAILED  not ready after 1.5 s: backend');
    expect(lines).toContain('  | web:dev: Ready');
    expect(leftovers()).toEqual([]);
    expect(await answers(port)).toBe(false);
  });

  it.each(['deaf', 'stubborn'])(
    'fails when an app is %s to Ctrl+C, then stops it',
    SLOW,
    async (mode) => {
      const port = await freePort();
      expect(await checkDev(setup({ name: 'web' }, { name: 'backend', port, mode }))).toBe(false);
      expect(lines.join('\n')).toMatch(
        new RegExp(`FAILED {2}.*after Ctrl\\+C: still running: .*still listening on port ${port}`),
      );
      expect(lines.at(-1)).toMatch(/^cleanup: stopped .*, \d in number$/);
      expect(leftovers()).toEqual([]);
    },
  );

  it('finds a process that detached itself while its parent ended', async () => {
    expect(await checkDev(setup({ name: 'web', mode: 'detach' }))).toBe(false);
    expect(lines.join('\n')).toMatch(/still running: \d+ .*left-behind/);
    expect(leftovers()).toEqual([]);
  });

  it('fails when a process shows up only after the last look', async () => {
    const options = setup({ name: 'web' });
    let path = '';
    const log = (/** @type {string} */ line) => {
      lines.push(line);
      if (line.startsWith('ok      ready')) {
        const variables = readFileSync(`/proc/${leftovers()[0]}/environ`, 'utf8').split('\0');
        path = variables.find((one) => one.startsWith('PATH='))?.slice('PATH='.length) ?? '';
      }
      if (line.startsWith('ok      Ctrl+C')) {
        const env = { ...options.env, PATH: path };
        spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', 'late'], { env });
      }
    };
    expect(await checkDev({ ...options, log })).toBe(false);
    expect(lines.join('\n')).toMatch(/FAILED {2}still running after all: \d+ .*late/);
    expect(leftovers()).toEqual([]);
  });

  it('reports a process that only a later look of the cleanup finds', async () => {
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
      env: testEnv(),
    });
    const late = { pid: child.pid ?? 0, command: 'late' };
    let looks = 0;
    const ours = () => (looks++ === 0 || leftovers().length === 0 ? [] : [late]);
    expect(await cleanUp(ours, 1_000)).toEqual([late]);
    expect(leftovers()).toEqual([]);
  });

  it('leaves a server alone that took the port during the run', SLOW, async () => {
    const port = await freePort();
    const options = setup({ name: 'web' });
    const foreign = createServer((_, response) => response.end('mine'));
    const log = (/** @type {string} */ line) => {
      lines.push(line);
      if (line.startsWith('ok      the ports')) foreign.listen(port);
    };
    const apps = options.apps.map((app) => ({ ...app, port }));
    expect(await checkDev({ ...options, apps, log })).toBe(false);
    expect(lines.at(-1)).toContain(`port ${port} is taken by a process that this check did not`);
    expect(await (await fetch(`http://localhost:${port}`)).text()).toBe('mine');
    foreign.close();
  });

  it('names the page that never answers, at the limit', async () => {
    const port = await freePort();
    const options = setup({ name: 'web', port, mode: 'hang' });
    expect(await checkDev({ ...options, limits: { ...LIMITS, start: 1_500 } })).toBe(false);
    expect(lines.join('\n')).toContain(`FAILED  no answer from http://localhost:${port}/: `);
    expect(leftovers()).toEqual([]);
  });

  it('exits with 0 after a pass', async () => {
    const check = spawnMain({ ...setup({ name: 'web' }), ready: '^web:dev: Ready' });
    let output = '';
    check.stdout.on('data', (chunk) => (output += chunk));
    const [exitCode] = await once(check, 'close');
    expect(output).toMatch(/A2\.3 PASSED in \d+ s\n$/);
    expect(exitCode).toBe(0);
  });

  it('refuses a taken port, starts nothing and leaves its owner alone', async () => {
    const owner = createServer((_, response) => response.end('mine')).listen(0);
    await once(owner, 'listening');
    const { port } = /** @type {import('node:net').AddressInfo} */ (owner.address());
    expect(await checkDev(setup({ name: 'web', port }))).toBe(false);
    expect(lines).toEqual([`FAILED  port ${port} is taken; nothing was started`]);
    expect(await (await fetch(`http://localhost:${port}`)).text()).toBe('mine');
    owner.close();
  });

  it('refuses a root env file, which could bring back a provider that costs money', async () => {
    writeFileSync(join(root, '.env'), '');
    expect(await checkDev(setup({ name: 'web' }))).toBe(false);
    expect(lines).toEqual([expect.stringContaining('root .env file')]);
  });

  it('fails when the command ends early or cannot start', async () => {
    const crash = setup({ name: 'web', mode: 'crash' });
    expect(await checkDev(crash)).toBe(false);
    expect(lines.join('\n')).toContain('ended before ready: exit code 3');
    expect(await checkDev({ ...crash, command: ['no-such-program'] })).toBe(false);
    expect(lines.at(-1)).toContain('did not start');
  });

  it('fails when a page has the wrong text', async () => {
    const port = await freePort();
    expect(await checkDev(setup({ name: 'web', port, text: 'an error page' }))).toBe(false);
    expect(lines.join('\n')).toContain('answered 200, expected 200 with hello');
    expect(leftovers()).toEqual([]);
  });

  it.each(/** @type {const} */ (['SIGTERM', 'SIGINT']))(
    'stops everything and exits with 1 when it gets %s itself',
    async (signal) => {
      const { command, limits, env } = setup({ name: 'web', mode: 'silent' });
      const check = spawnMain({ command, limits, env });
      let output = '';
      check.stdout.on('data', (chunk) => (output += chunk));
      // The check itself, the fake `pnpm dev` and its app.
      await expect.poll(() => leftovers().length, { timeout: 10_000 }).toBe(3);
      check.kill(signal);
      const [exitCode] = await once(check, 'close');
      expect(exitCode).toBe(1);
      expect(output).toContain(`FAILED  interrupted by ${signal}`);
      expect(output).toMatch(/A2\.3 FAILED in \d+ s\n$/);
      expect(leftovers()).toEqual([]);
    },
  );

  it('also cleans up when nobody reads its output any more', async () => {
    // Stubborn: a crash after the first signal would leave it running.
    const { command, limits, env } = setup({ name: 'web', mode: 'stubborn' });
    const check = spawnMain({ command, limits, env });
    await expect.poll(() => leftovers().length, { timeout: 10_000 }).toBe(3);
    check.stdout.destroy();
    check.kill('SIGTERM');
    const [exitCode] = await once(check, 'close');
    expect(leftovers()).toEqual([]);
    expect(exitCode).toBe(1);
  });
});
