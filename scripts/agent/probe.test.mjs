import { execFileSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  APP_PERMISSIONS,
  foreignHelpers,
  hostMounts,
  isBlockedByPolicy,
  loginAttempts,
  permissionDifferences,
  GUARD_REASON,
  postgresAnswers,
  runChecks,
  runEditHooks,
} from './probe.mjs';

describe('hostMounts', () => {
  it('accepts the sandbox’s own disks and its resolv.conf', () => {
    const mounts = [
      'overlay / overlay rw,relatime 0 0',
      '/dev/vde /var/lib/docker ext4 rw,relatime 0 0',
      'bind-10 /etc/resolv.conf virtiofs ro,relatime 0 0',
      '',
    ].join('\n');
    expect(hostMounts(mounts)).toEqual([]);
  });

  it.each(['virtiofs', '9p', 'fuse', 'fuse.sshfs', 'nfs4', 'cifs'])(
    'reports a folder shared over %s',
    (type) => {
      expect(hostMounts(`share /Users/someone ${type} rw 0 0`)).toEqual(['/Users/someone']);
    },
  );
});

// Windows has no /bin/sh.
describe.skipIf(process.platform === 'win32')('runEditHooks', () => {
  const repo = join(import.meta.dirname, '../..');
  let root = '';
  let bin = '';

  // The real settings and the real hook in a project of its own, so that the branch of this checkout
  // does not matter.
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'probe-hook-'));
    bin = join(root, 'bin');
    mkdirSync(bin);
    cpSync(join(repo, '.claude/settings.json'), join(root, '.claude/settings.json'));
    cpSync(join(repo, 'scripts/hooks'), join(root, 'scripts/hooks'), { recursive: true });
    execFileSync('git', ['init', '--quiet', '--initial-branch', 'feat/x', root]);
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('blocks the edit when node is on the PATH', () => {
    symlinkSync(process.execPath, join(bin, 'node'));
    const results = runEditHooks({ root, path: bin, home: root });
    expect(results).toHaveLength(1);
    expect(results[0]?.status).toBe(2);
    expect(results[0]?.stderr).toContain(GUARD_REASON);
  });

  it('blocks without the reason of the guard when node is missing', () => {
    const results = runEditHooks({ root, path: bin, home: root });
    expect(results.map(({ status }) => status)).toEqual([2]);
    expect(results[0]?.stderr).not.toContain(GUARD_REASON);
  });

  it('stops a hook that hangs at the limit from the settings, and gets no answer', () => {
    symlinkSync(process.execPath, join(bin, 'node'));
    // It ends by itself later, so that nothing is left if only the shell around it is stopped.
    writeFileSync(join(root, 'scripts/hooks/guard.mjs'), 'setTimeout(() => {}, 4000);\n');
    const path = join(root, '.claude/settings.json');
    const settings = JSON.parse(readFileSync(path, 'utf8'));
    settings.hooks.PreToolUse[0].hooks[0].timeout = 1;
    writeFileSync(path, JSON.stringify(settings));
    expect(runEditHooks({ root, path: bin, home: root })).toEqual([{ status: null, stderr: '' }]);
  });
});

describe('loginAttempts', () => {
  it('tries no token and every different token variable', () => {
    expect(loginAttempts({ GH_TOKEN: 'placeholder', GITHUB_TOKEN: 'personal' })).toEqual([
      {},
      { Authorization: 'Bearer placeholder' },
      { Authorization: 'Bearer personal' },
    ]);
  });

  it('tries without a token when no variable is set', () => {
    expect(loginAttempts({ GH_TOKEN: '' })).toEqual([{}]);
  });
});

describe('foreignHelpers', () => {
  const app = 'credential.https://github.com.helper';

  it("accepts the App's helper and the empty reset", () => {
    const config = `${app} \n${app} !node /x/github-app.mjs credential\n${app} !node '/x y/github-app.mjs' credential\n`;
    expect(foreignHelpers(config)).toEqual([]);
  });

  it('reports any other helper', () => {
    expect(foreignHelpers(`credential.helper store\n${app} !gh auth git-credential\n`)).toEqual([
      'store',
      '!gh auth git-credential',
    ]);
  });
});

describe('postgresAnswers', () => {
  /** @param {(socket: import('node:net').Socket) => void} onConnection */
  async function listen(onConnection) {
    const server = createServer(onConnection);
    await new Promise((ready) => server.listen(0, '127.0.0.1', () => ready(undefined)));
    const { port } = /** @type {import('node:net').AddressInfo} */ (server.address());
    return { port, server };
  }

  it('is true when the server answers the handshake', async () => {
    const { port, server } = await listen((socket) => socket.once('data', () => socket.end('N')));
    await expect(postgresAnswers('127.0.0.1', port)).resolves.toBe(true);
    server.close();
  });

  it('is false when the connection is accepted and closed without data', async () => {
    const { port, server } = await listen((socket) => socket.destroy());
    await expect(postgresAnswers('127.0.0.1', port)).resolves.toBe(false);
    server.close();
  });
});

describe('postgresAnswers without a clear answer', () => {
  it('rejects for an unknown host', async () => {
    await expect(postgresAnswers('no-such-host.invalid', 5432)).rejects.toThrow();
  });
});

describe('permissionDifferences', () => {
  it('accepts exactly the expected permissions', () => {
    expect(permissionDifferences({ ...APP_PERMISSIONS })).toEqual([]);
  });

  it('reports an extra, a wider and a missing permission', () => {
    const granted = {
      ...APP_PERMISSIONS,
      actions: 'write',
      administration: 'write',
      checks: undefined,
    };
    expect(permissionDifferences(granted).sort()).toEqual([
      'actions: write, expected read',
      'administration: write, expected none',
      'checks: none, expected read',
    ]);
  });

  it('reports everything when GitHub sends no permissions', () => {
    expect(permissionDifferences(undefined)).toHaveLength(Object.keys(APP_PERMISSIONS).length);
  });
});

describe('isBlockedByPolicy', () => {
  it.each(['Approval required for example.com:443.', 'Blocked by network policy: domain x'])(
    'recognises the proxy: %s',
    (body) => expect(isBlockedByPolicy(403, body)).toBe(true),
  );

  it('does not take the site’s own answer for a block', () => {
    expect(isBlockedByPolicy(403, '<h1>Forbidden</h1>')).toBe(false);
    expect(isBlockedByPolicy(200, 'Blocked by nobody')).toBe(false);
  });
});

describe('runChecks', () => {
  it('runs every check and fails when one of them throws', async () => {
    const log = vi.fn();
    const last = vi.fn();
    const failing = () => Promise.reject(new Error('reachable'));
    await expect(
      runChecks(
        [
          ['first', failing],
          ['last', last],
        ],
        log,
      ),
    ).resolves.toBe(false);
    expect(last).toHaveBeenCalled();
    expect(log.mock.calls.flat()).toEqual(['FAIL  first: reachable', 'ok    last']);
  });

  it('passes when all checks pass', async () => {
    await expect(runChecks([['only', () => undefined]], vi.fn())).resolves.toBe(true);
  });
});
