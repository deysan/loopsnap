import { createServer } from 'node:net';
import { describe, expect, it, vi } from 'vitest';

import {
  APP_PERMISSIONS,
  foreignHelpers,
  hostMounts,
  isBlockedByPolicy,
  loginAttempts,
  permissionDifferences,
  postgresAnswers,
  runChecks,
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
