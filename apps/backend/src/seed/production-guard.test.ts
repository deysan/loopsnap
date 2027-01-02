import { afterEach, describe, expect, it, vi } from 'vitest';

import { assertLocalTarget, SeedRefusedError } from './production-guard.js';

const LOCAL = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://a:b@localhost:5432/app',
  UI_URL: 'http://localhost:3000',
  BETTER_AUTH_URL: 'http://localhost:4000',
  STORAGE_TYPE: 'local',
} as const;

const target =
  (DATABASE_URL: string, NODE_ENV: 'development' | 'production' = 'development') =>
  () =>
    assertLocalTarget({ ...LOCAL, DATABASE_URL, NODE_ENV });

afterEach(() => vi.unstubAllEnvs());

describe('assertLocalTarget', () => {
  it.each([
    'postgresql://loopsnap:loopsnap@localhost:5432/loopsnap',
    'postgres://loopsnap:loopsnap@127.0.0.1:5434/loopsnap',
    'postgresql://loopsnap:loopsnap@[::1]:5432/loopsnap',
  ])('lets a database on this machine through: %s', (url) => {
    expect(target(url)).not.toThrow();
  });

  it('refuses production, even on this machine', () => {
    expect(target('postgresql://a:b@localhost:5432/loopsnap', 'production')).toThrow(
      SeedRefusedError,
    );
  });

  it.each([
    ['a cloud host', 'postgresql://a:b@loopsnap.abc123.eu-central-1.rds.amazonaws.com:5432/app'],
    ['a private address', 'postgresql://a:b@10.0.1.12:5432/app'],
    ['a name that starts like a local one', 'postgresql://a:b@localhost.example.com:5432/app'],
    ['an address that starts like a local one', 'postgresql://a:b@127.0.0.1.example.com/app'],
    ['another host in the parameters', 'postgresql://a:b@localhost/app?host=db.example.com'],
  ])('refuses %s', (_name, url) => {
    expect(target(url)).toThrow(SeedRefusedError);
  });

  it('refuses a host from the environment when the address has none', () => {
    vi.stubEnv('PGHOST', 'db.example.com');
    expect(target('postgresql:///app')).toThrow('db.example.com');
  });

  it.each(['UI_URL', 'BETTER_AUTH_URL'])('refuses a public %s without NODE_ENV', (name) => {
    expect(() => assertLocalTarget({ ...LOCAL, [name]: 'https://loopsnap.example.com' })).toThrow(
      `${name} is on "loopsnap.example.com"`,
    );
  });

  it('refuses an S3 bucket', () => {
    expect(() => assertLocalTarget({ ...LOCAL, STORAGE_TYPE: 's3' })).toThrow(SeedRefusedError);
  });

  it('never repeats the password', () => {
    expect(target('postgresql://admin:top-secret@db.example.com/app')).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('top-secret') as string }),
    );
  });
});
