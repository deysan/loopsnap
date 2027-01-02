import { randomUUID } from 'node:crypto';

import { type INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
  vi,
} from 'vitest';

import { createBoss, LOOPS } from '../src/animations/queue/animation-queue.js';
import { createPool, type DatabaseAddress } from '../src/database/database.pool.js';
import { runMigrations } from '../src/database/migrate.js';
import * as schema from '../src/database/schema.js';
import { plain } from './support/plain.js';
import { PASSWORD, TlsPostgres } from './support/tls-postgres.js';

const logger = { log: vi.fn(), error: vi.fn() };

let server: TlsPostgres;
let good: DatabaseAddress;
/** The same server, or one without TLS, seen with something wrong. */
let wrong: Record<'CA' | 'host name' | 'server without TLS', DatabaseAddress>;

beforeAll(async () => {
  server = await TlsPostgres.start();
  good = { DATABASE_URL: server.url(), DATABASE_CA_FILE: server.caFile };
  const noTls = new URL(inject('databaseUrl'));
  // The connection ends before the password is asked for.
  noTls.password = PASSWORD;
  wrong = {
    CA: { ...good, DATABASE_CA_FILE: server.otherCaFile },
    'host name': { ...good, DATABASE_URL: server.url('127.0.0.1') },
    'server without TLS': { ...good, DATABASE_URL: noTls.href },
  };
  // Also the first proof: the migrations work over TLS. In production, as in the image.
  expect(await runMigrations({ NODE_ENV: 'production', ...good }, logger)).toBe(0);
});
afterAll(() => server.stop());

beforeEach(() => vi.clearAllMocks());
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function using<T>(address: DatabaseAddress, use: (pool: Pool) => Promise<T>): Promise<T> {
  const pool = createPool(address, logger);
  try {
    return await use(pool);
  } finally {
    await pool.end();
  }
}
const connect = (address: DatabaseAddress) => using(address, (pool) => pool.query('select 1'));

const PROBLEMS = [
  // The other CA has the same name, so the signature is what does not fit.
  ['CA', /certificate/],
  ['host name', /does not match certificate/],
  ['server without TLS', /does not support SSL/],
] as const;

describe('a database that accepts only TLS', () => {
  it('refuses a connection without it, so what works below uses TLS', async () => {
    await expect(connect(plain(server.url()))).rejects.toThrow(/no encryption/);
  });

  it('answers the pool, encrypted', async () => {
    const { rows } = await using(good, (pool) =>
      pool.query('select ssl, version from pg_stat_ssl where pid = pg_backend_pid()'),
    );
    expect(rows).toEqual([{ ssl: true, version: 'TLSv1.3' }]);
  });
});

describe.each(PROBLEMS)('with a wrong %s', (name, message) => {
  it('the pool does not connect', async () => {
    await expect(connect(wrong[name])).rejects.toThrow(message);
  });

  it('the pool does not connect either when the environment switches the check off', async () => {
    vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
    vi.stubEnv('NODE_TLS_REJECT_UNAUTHORIZED', '0');
    vi.stubEnv('PGSSLMODE', 'no-verify');
    await expect(connect(wrong[name])).rejects.toThrow(message);
  });

  it('the migrations fail, without the password in the log', async () => {
    expect(await runMigrations({ ...wrong[name] }, logger)).toBe(1);

    const logged = JSON.stringify([logger.log.mock.calls, logger.error.mock.calls]);
    expect(logged).toContain('The migrations failed');
    expect(logged).not.toContain(PASSWORD);
  });
});

/** The programs with their own wiring: from the environment to the pool. */
describe('the programs', () => {
  let app: INestApplication<App> | undefined;

  beforeEach(() => {
    // The settings are read when a module is loaded.
    vi.resetModules();
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  });
  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  function useSettings({ DATABASE_URL, DATABASE_CA_FILE }: DatabaseAddress) {
    vi.stubEnv('DATABASE_URL', DATABASE_URL);
    vi.stubEnv('DATABASE_CA_FILE', DATABASE_CA_FILE);
  }

  async function health(address: DatabaseAddress) {
    useSettings(address);
    const { createApp } = await import('./support/app.js');
    app = await createApp();
    return request(app.getHttpServer()).get('/api/health');
  }

  it('the API works', async () => {
    const response = await health(good);
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ database: 'up' });
  });

  it.each(PROBLEMS)(
    'the API has no database with a wrong %s, and says why',
    async (name, message) => {
      const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const response = await health(wrong[name]);
      expect(response.status).toBe(503);
      expect(String(warn.mock.calls.at(-1)?.[0])).toMatch(message);
      expect(JSON.stringify(warn.mock.calls) + response.text).not.toContain(PASSWORD);
    },
  );

  it('the worker takes a job of pg-boss and ends it', { timeout: 30_000 }, async () => {
    useSettings(good);
    const { WorkerModule } = await import('../src/worker.module.js');
    const worker = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    await worker.init();
    try {
      await using(good, async (pool) => {
        // The loop of a deleted user: the worker only looks it up and deletes its files.
        const animationId = randomUUID();
        const id = await createBoss(drizzle(pool, { schema })).send(LOOPS, { animationId });
        await vi.waitFor(
          async () => {
            const { rows } = await pool.query('select state from pgboss.job where id = $1', [id]);
            expect(rows).toEqual([{ state: 'completed' }]);
          },
          { timeout: 20_000, interval: 100 },
        );
      });
    } finally {
      await worker.close();
    }
  });

  it('the worker does not start with a wrong CA', async () => {
    useSettings(wrong.CA);
    const { WorkerModule } = await import('../src/worker.module.js');
    const worker = await Test.createTestingModule({ imports: [WorkerModule] }).compile();
    await expect(worker.init()).rejects.toThrow();
  });
});
