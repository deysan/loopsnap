import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { resolve } from 'node:path';

import { Client } from 'pg';
import { afterEach, beforeEach, describe, expect, inject, it, vi } from 'vitest';

import { runMigrations } from '../src/database/migrate.js';
import { RDS_CA_FILE } from '../src/database/testing/rds-ca-file.js';

async function query<Row extends object>(url: string, text: string): Promise<Row[]> {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    return (await client.query<Row>(text)).rows;
  } finally {
    await client.end();
  }
}

const logger = { log: vi.fn(), error: vi.fn() };
const logged = () => JSON.stringify([logger.log.mock.calls, logger.error.mock.calls]);

describe('runMigrations', () => {
  let name: string;
  let url: string;

  beforeEach(async () => {
    vi.clearAllMocks();
    name = `test_${randomUUID().replaceAll('-', '')}`;
    await query(inject('databaseUrl'), `create database ${name}`);
    const address = new URL(inject('databaseUrl'));
    address.pathname = `/${name}`;
    url = address.toString();
  });

  afterEach(async () => {
    await query(inject('databaseUrl'), `drop database ${name}`);
  });

  const applied = () =>
    query<{ hash: string }>(url, 'select * from drizzle.__drizzle_migrations order by id');

  it('applies every migration to an empty database, and a second run changes nothing', async () => {
    const files = await readdir(resolve(import.meta.dirname, '../drizzle'));

    expect(await runMigrations({ DATABASE_URL: url }, logger)).toBe(0);
    const first = await applied();
    expect(first).toHaveLength(files.filter((file) => file.endsWith('.sql')).length);

    expect(await runMigrations({ DATABASE_URL: url }, logger)).toBe(0);
    expect(await applied()).toEqual(first);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('fails without the password in the log when the database refuses it', async () => {
    const wrong = new URL(url);
    wrong.password = 'a-wrong-password';

    expect(await runMigrations({ DATABASE_URL: wrong.toString() }, logger)).toBe(1);

    // 28P01: the password is wrong.
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('28P01'));
    expect(logged()).not.toContain('a-wrong-password');
  });

  it('fails when nothing listens at the address', async () => {
    const address = 'postgresql://somebody:a-secret-password@127.0.0.1:1/nothing';

    expect(await runMigrations({ DATABASE_URL: address }, logger)).toBe(1);

    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining('ECONNREFUSED'));
    expect(logged()).not.toContain('a-secret-password');
  });

  it('refuses production without the CA of the database, before it connects', async () => {
    expect(await runMigrations({ NODE_ENV: 'production', DATABASE_URL: url }, logger)).toBe(1);

    expect(logger.error.mock.calls).toEqual([
      [expect.stringMatching(/^DATABASE_CA_FILE is required in production/)],
    ]);
    const { rowCount } = await query<{ rowCount: number }>(
      url,
      `select count(*)::int as "rowCount" from pg_namespace where nspname = 'drizzle'`,
    ).then(([row]) => row ?? { rowCount: -1 });
    expect(rowCount).toBe(0);
  });

  it(
    'drizzle-kit refuses to run with the CA file, which it would ignore',
    { timeout: 30_000 },
    () => {
      const { status, stderr } = spawnSync('pnpm', ['exec', 'drizzle-kit', 'migrate'], {
        cwd: resolve(import.meta.dirname, '..'),
        env: { ...process.env, DATABASE_URL: url, DATABASE_CA_FILE: RDS_CA_FILE },
        encoding: 'utf8',
        shell: process.platform === 'win32',
      });

      expect(status).toBe(1);
      expect(stderr).toContain('DATABASE_CA_FILE is set, and drizzle-kit does not use it');
    },
  );

  it.each([undefined, '', 'mysql://somebody:a-secret-password@localhost/db'])(
    'refuses the address %s and names the setting',
    async (address) => {
      expect(await runMigrations({ DATABASE_URL: address }, logger)).toBe(1);

      expect(logger.error).toHaveBeenCalledWith(expect.stringMatching(/^DATABASE_URL /));
      expect(logged()).not.toContain('a-secret-password');
    },
  );
});
