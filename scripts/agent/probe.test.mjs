import { describe, expect, it, vi } from 'vitest';

import {
  APP_PERMISSIONS,
  hostMounts,
  isBlockedByPolicy,
  permissionDifferences,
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

  it.each(['virtiofs', '9p', 'fuse.sshfs'])('reports a folder shared over %s', (type) => {
    expect(hostMounts(`share /Users/someone ${type} rw 0 0`)).toEqual(['/Users/someone']);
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
