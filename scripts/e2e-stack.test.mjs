import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  assertPortsAreFree,
  assertServersAreOurs,
  isExtraWorktree,
  listenerFoldersLsof,
  loadStack,
  MOTION,
} from './e2e-stack.mjs';

const EXAMPLE = `POSTGRES_USER=u
POSTGRES_PASSWORD=p
POSTGRES_DB=d
POSTGRES_PORT=5432
DATABASE_URL=postgresql://u:p@localhost:5432/d
BETTER_AUTH_SECRET=dev-only-secret
UI_URL=http://localhost:3000
`;

/** @type {string} */
let base;
/** @type {import('node:child_process').ChildProcess[]} */
let servers;

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'e2e-stack-')));
  servers = [];
});

afterEach(async () => {
  for (const server of servers) {
    server.kill();
    await once(server, 'exit');
  }
  rmSync(base, { recursive: true });
});

/** @param {string} path */
function mainCheckout(path) {
  const root = join(base, path);
  mkdirSync(join(root, '.git'), { recursive: true });
  writeFileSync(join(root, '.env.example'), EXAMPLE);
  return root;
}

/** @param {string} path */
function worktree(path) {
  const root = join(base, path);
  mkdirSync(root, { recursive: true });
  writeFileSync(join(root, '.git'), `gitdir: ${base}/main/.git/worktrees/${path}\n`);
  writeFileSync(join(root, '.env.example'), EXAMPLE);
  return root;
}

/**
 * A process that listens on a free port, started in the given folder.
 * @param {string} folder
 */
async function serverIn(folder) {
  mkdirSync(folder, { recursive: true });
  const code =
    "const s = require('net').createServer(); s.listen(0, () => console.log(s.address().port))";
  const server = spawn(process.execPath, ['-e', code], {
    cwd: folder,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  servers.push(server);
  const [line] = await once(/** @type {import('node:stream').Readable} */ (server.stdout), 'data');
  return Number(String(line));
}

describe('loadStack', () => {
  it('keeps the usual ports in the main checkout, and sets only Motion and the storage', () => {
    expect(loadStack(mainCheckout('main'))).toMatchObject({
      isExtraWorktree: false,
      webUrl: 'http://localhost:3000',
      apiUrl: 'http://localhost:4000',
      project: null,
      env: { ...MOTION, STORAGE_TYPE: 'local' },
    });
  });

  it('keeps files in the folder, whatever STORAGE_TYPE says', () => {
    const shell = { STORAGE_TYPE: 's3', AWS_S3_BUCKET: 'real', AWS_S3_REGION: 'eu-central-1' };
    for (const root of [mainCheckout('main'), worktree('a')]) {
      expect(loadStack(root, shell).env.STORAGE_TYPE).toBe('local');
    }
  });

  it.each(['http://localhost:7070', 'http://127.0.0.1:7070', 'http://127.1', 'https://[::1]:7070'])(
    'takes S3 on request, from a server on this machine: %s',
    (endpoint) => {
      const shell = { E2E_STORAGE: 's3', AWS_ENDPOINT_URL_S3: endpoint };
      for (const root of [mainCheckout('main'), worktree('a')]) {
        expect(loadStack(root, shell).env).toMatchObject({
          STORAGE_TYPE: 's3',
          AWS_ENDPOINT_URL_S3: endpoint,
          AWS_IGNORE_CONFIGURED_ENDPOINT_URLS: 'false',
        });
      }
    },
  );

  it.each([
    undefined,
    '',
    'localhost:7070',
    'https://s3.eu-central-1.amazonaws.com',
    'http://localhost.example.com',
    'http://127.0.0.1.example.com',
    'http://localhost@example.com',
    'http://192.168.1.5:7070',
  ])('stops when S3 is not on this machine: %s', (endpoint) => {
    const shell = { E2E_STORAGE: 's3', AWS_ENDPOINT_URL_S3: endpoint };
    expect(() => loadStack(mainCheckout('main'), shell)).toThrow('never use a real bucket');
  });

  it('stops at a storage that it does not know', () => {
    expect(() => loadStack(mainCheckout('main'), { E2E_STORAGE: 'S3' })).toThrow('local or s3');
  });

  it('never lets a run pay for a loop, and gives it a short time limit', () => {
    for (const root of [mainCheckout('main'), worktree('a')]) {
      const { env } = loadStack(root);
      expect(env.ANIMATION_PROVIDER).toBe('mock');
      expect(env.FAL_KEY).toBe(MOTION.FAL_KEY);
      // Longer than the 10 seconds of `test:slow`, and shorter than a test waits for `test:hang`.
      expect(Number(env.ANIMATION_TIME_LIMIT_SECONDS)).toBeGreaterThan(15);
      expect(Number(env.ANIMATION_TIME_LIMIT_SECONDS)).toBeLessThan(40);
    }
  });

  it('treats a copy without git, and a submodule, as a main checkout', () => {
    mkdirSync(join(base, 'copy'));
    expect(isExtraWorktree(join(base, 'copy'))).toBe(false);
    mkdirSync(join(base, 'sub'));
    writeFileSync(join(base, 'sub/.git'), 'gitdir: ../.git/modules/sub\n');
    expect(isExtraWorktree(join(base, 'sub'))).toBe(false);
  });

  it('gives an extra worktree its own address for everything', () => {
    const root = worktree('Fix_T-1.2');
    const { webPort, apiPort, webUrl, apiUrl, project, env } = loadStack(root);
    expect(webPort).toBeGreaterThanOrEqual(21_000);
    expect(webPort).toBeLessThan(22_000);
    expect(apiPort).toBe(webPort + 1_000);
    expect(project).toMatch(/^loopsnap-e2e-fix-t-1-2-[0-9a-f]{8}$/);
    expect(env).toEqual({
      ...MOTION,
      STORAGE_TYPE: 'local',
      POSTGRES_USER: 'u',
      POSTGRES_PASSWORD: 'p',
      POSTGRES_DB: 'd',
      POSTGRES_PORT: String(webPort + 2_000),
      DATABASE_URL: `postgresql://u:p@localhost:${webPort + 2_000}/d`,
      PORT: String(apiPort),
      BETTER_AUTH_SECRET: 'dev-only-secret',
      BETTER_AUTH_URL: apiUrl,
      UI_URL: webUrl,
      API_URL: apiUrl,
      UPLOAD_DIR: join(root, 'uploads'),
    });
  });

  it('gives the same values every time, and others to another worktree', () => {
    const first = worktree('a');
    expect(loadStack(first)).toEqual(loadStack(first));
    expect(loadStack(worktree('b')).project).not.toBe(loadStack(first).project);
  });
});

describe('assertPortsAreFree', () => {
  const NOBODY = 1;
  /** @param {string} root @param {number} webPort @param {number} [apiPort] */
  const check = (root, webPort, apiPort = NOBODY) =>
    assertPortsAreFree({ ...loadStack(root), webPort, apiPort });

  it('accepts free ports', async () => {
    await expect(check(mainCheckout('main'), NOBODY)).resolves.toBeUndefined();
    await expect(check(worktree('a'), NOBODY)).resolves.toBeUndefined();
  });

  it('stops the main checkout at its own `pnpm dev`, which may use the real provider', async () => {
    const root = mainCheckout('main');
    const port = await serverIn(join(root, 'apps/backend'));
    await expect(check(root, NOBODY, port)).rejects.toThrow(
      'Stop that process (for example `pnpm dev`)',
    );
  });

  it('stops the main checkout at a server of another worktree, also of one inside it', async () => {
    const root = mainCheckout('main');
    for (const other of [worktree('a'), worktree('main/worktrees/b')]) {
      const port = await serverIn(join(other, 'apps/web'));
      await expect(check(root, port)).rejects.toThrow(`Port ${port} is taken by a process`);
      await expect(check(root, port)).rejects.toThrow(join(other, 'apps/web'));
    }
  });

  it('stops the main checkout at a server whose worktree was deleted', async () => {
    const root = mainCheckout('main');
    const other = worktree('main/worktrees/b');
    const port = await serverIn(join(other, 'apps/web'));
    rmSync(other, { recursive: true });
    await expect(check(root, port)).rejects.toThrow(`Port ${port} is taken`);
  });

  it('checks the port of the backend too', async () => {
    const root = mainCheckout('main');
    const port = await serverIn(join(worktree('a'), 'apps/backend'));
    await expect(check(root, NOBODY, port)).rejects.toThrow(`Port ${port} is taken`);
  });

  it('stops an extra worktree at any server, even its own', async () => {
    const root = worktree('a');
    const port = await serverIn(join(root, 'apps/web'));
    await expect(check(root, port)).rejects.toThrow(`Port ${port} is taken`);
  });
});

describe('assertServersAreOurs', () => {
  it.each([mainCheckout, worktree])('accepts only servers of the same checkout', async (create) => {
    const root = create('main');
    const webPort = await serverIn(join(root, 'apps/web'));
    const own = await serverIn(join(root, 'apps/backend'));
    const foreign = await serverIn(join(worktree('other'), 'apps/backend'));
    const stack = { ...loadStack(root), webPort };
    expect(() => assertServersAreOurs({ ...stack, apiPort: own })).not.toThrow();
    expect(() => assertServersAreOurs({ ...stack, apiPort: foreign })).toThrow(
      'other/apps/backend',
    );
  });
});

describe('assertServersAreOurs, when the owner cannot be read', () => {
  /** @param {string} platform */
  const check = (platform) => {
    /** @type {string[]} */
    const warnings = [];
    assertServersAreOurs(loadStack(mainCheckout('main')), {
      platform,
      foldersOf: () => [],
      warn: (text) => warnings.push(text),
    });
    return warnings;
  };

  it.each(['win32', 'darwin'])('warns on %s, where it can be the own server', (platform) => {
    expect(check(platform)).toHaveLength(2);
  });

  it('stops on Linux, where it is a server of another user', () => {
    expect(() => check('linux')).toThrow('a process whose folder cannot be read');
  });
});

describe('listenerFoldersLsof', () => {
  /** @param {Record<string, string>} folders */
  const lsof = (folders) => (/** @type {string[]} */ args) => {
    if (args.includes('-iTCP:3000')) return 'p10\nf22\np11\nf22\n';
    return folders[args[args.indexOf('-p') + 1] ?? ''] ?? '';
  };

  it('reads the folder of every process that listens', () => {
    const run = lsof({ 10: 'p10\nfcwd\nn/repo/apps/web\n', 11: 'p11\nfcwd\nn/my repo/apps\n' });
    expect(listenerFoldersLsof(3000, run)).toEqual(['/repo/apps/web', '/my repo/apps']);
  });

  it('knows nothing when one folder cannot be read', () => {
    expect(listenerFoldersLsof(3000, lsof({ 10: 'p10\nfcwd\nn/repo\n' }))).toEqual([]);
  });
});

describe('the command line', () => {
  it.each(['up', 'down'])(
    'refuses "%s" in the main checkout, before it calls Docker',
    (command) => {
      const root = mainCheckout('main');
      mkdirSync(join(root, 'scripts'));
      const script = join(root, 'scripts/e2e-stack.mjs');
      copyFileSync(new URL('./e2e-stack.mjs', import.meta.url), script);
      // Without a PATH there is no Docker to call.
      const { status, stderr } = spawnSync(process.execPath, [script, command], {
        env: { PATH: '' },
        encoding: 'utf8',
      });
      expect(status).toBe(1);
      expect(stderr).toContain('This is the main checkout');
    },
  );
});
