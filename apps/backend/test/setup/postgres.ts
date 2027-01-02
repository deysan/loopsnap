import { resolve } from 'node:path';

import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import type { TestProject } from 'vitest/node';

/** Keep in step with the `db` image in docker-compose.yml. */
export const POSTGRES_IMAGE = 'postgres:18.7-alpine3.25';

declare module 'vitest' {
  export interface ProvidedContext {
    /** Connection string of the integration tests' PostgreSQL, with migrations applied. */
    databaseUrl: string;
  }
}

/**
 * Starts one PostgreSQL container for the whole integration run and applies the committed
 * migrations to it, so the tests also prove that `drizzle/` is valid.
 */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const container = await new PostgreSqlContainer(POSTGRES_IMAGE).start();
  const databaseUrl = container.getConnectionUri();

  const pool = new Pool({ connectionString: databaseUrl });
  try {
    await migrate(drizzle(pool), {
      migrationsFolder: resolve(import.meta.dirname, '../../drizzle'),
    });
  } finally {
    await pool.end();
  }

  project.provide('databaseUrl', databaseUrl);

  return async () => {
    await container.stop();
  };
}
