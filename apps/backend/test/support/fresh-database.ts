import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';

import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { inject } from 'vitest';

export interface FreshDatabase {
  /** Connection string of the new database. */
  url: string;
  /** Drops the database; close every pool that uses it first. */
  drop: () => Promise<void>;
}

/**
 * A new, empty database in the integration container with the committed migrations applied.
 * Test files run in parallel against one container; a file that checks what a whole table holds
 * (the feed: newest first, at most N rows) takes its own database so no other file's rows get in.
 */
export async function createFreshDatabase(): Promise<FreshDatabase> {
  const adminUrl = inject('databaseUrl');
  // Only letters, digits and underscores: the name goes into SQL unquoted.
  const name = `test_${randomUUID().replaceAll('-', '')}`;
  const admin = new Pool({ connectionString: adminUrl });
  try {
    await admin.query(`create database ${name}`);
  } finally {
    await admin.end();
  }

  const url = new URL(adminUrl);
  url.pathname = `/${name}`;
  const pool = new Pool({ connectionString: url.toString() });
  try {
    await migrate(drizzle(pool), {
      migrationsFolder: resolve(import.meta.dirname, '../../drizzle'),
    });
  } finally {
    await pool.end();
  }

  return {
    url: url.toString(),
    drop: async () => {
      const dropper = new Pool({ connectionString: adminUrl });
      try {
        // Not `with (force)`: a pool reports its end before its connections are closed, and killing
        // one of them then is an error nobody handles. PostgreSQL waits up to 5 s for them.
        await dropper.query(`drop database if exists ${name}`);
      } finally {
        await dropper.end();
      }
    },
  };
}
