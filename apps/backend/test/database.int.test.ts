import { Logger } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import { sql } from 'drizzle-orm';
import { Client, type Pool } from 'pg';
import { afterEach, beforeEach, describe, expect, inject, it, vi } from 'vitest';

import { configModuleOptions } from '../src/config/env.js';
import { DatabaseModule } from '../src/database/database.module.js';
import { DATABASE, DATABASE_POOL, type Database } from '../src/database/database.tokens.js';

/** Tags this file's connections so a test can cut exactly them, not other files' ones. */
const APP_NAME = 'loopsnap-database-int-test';

/** What a database restart does to the backend: the server ends every open connection. */
async function cutConnections(): Promise<void> {
  const admin = new Client({ connectionString: inject('databaseUrl') });
  await admin.connect();
  try {
    await admin.query(
      'select pg_terminate_backend(pid) from pg_stat_activity where application_name = $1',
      [APP_NAME],
    );
  } finally {
    await admin.end();
  }
}

describe('DatabaseModule', () => {
  let moduleRef: TestingModule;
  let closed: boolean;

  beforeEach(async () => {
    process.env.DATABASE_URL = `${inject('databaseUrl')}?application_name=${APP_NAME}`;
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    closed = false;
    moduleRef = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ ...configModuleOptions, cache: false }), DatabaseModule],
    }).compile();
  });

  afterEach(async () => {
    if (!closed) await moduleRef.close();
    vi.restoreAllMocks();
  });

  it('provides a Drizzle instance connected to the configured database', async () => {
    const db = moduleRef.get<Database>(DATABASE);

    const result = await db.execute<{ answer: number }>(sql`select 1 as answer`);

    expect(result.rows).toEqual([{ answer: 1 }]);
  });

  it('survives losing the connection inside a transaction, which fails', async () => {
    const db = moduleRef.get<Database>(DATABASE);

    // Vitest fails the run on an uncaught error, which in production would end the process.
    const failing = db.transaction(async (tx) => {
      await tx.execute(sql`select 1`);
      await cutConnections();
      // Idle inside the transaction, as while a file is being deleted.
      await new Promise((resolve) => setTimeout(resolve, 200));
      await tx.execute(sql`select 1`);
    });

    await expect(failing).rejects.toThrow();
    await expect(db.execute(sql`select 1`)).resolves.toBeDefined();
  });

  it('survives losing its idle connections and reconnects on the next query', async () => {
    const db = moduleRef.get<Database>(DATABASE);
    // The pool is private to the module; `strict: false` reaches it for this check only.
    const pool = moduleRef.get<Pool>(DATABASE_POOL, { strict: false });
    await db.execute(sql`select 1`);
    expect(pool.idleCount).toBe(1);

    await cutConnections();

    // The pool notices, drops the broken client and (with our error listener) the process lives.
    await vi.waitFor(() => {
      expect(pool.totalCount).toBe(0);
    });
    const result = await db.execute<{ answer: number }>(sql`select 2 as answer`);
    expect(result.rows).toEqual([{ answer: 2 }]);
  });

  it('closes the pool when the application shuts down', async () => {
    const pool = moduleRef.get<Pool>(DATABASE_POOL, { strict: false });
    await moduleRef.get<Database>(DATABASE).execute(sql`select 1`);

    await moduleRef.close();
    closed = true;

    expect(pool.ended).toBe(true);
  });
});
