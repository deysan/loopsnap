// `node dist/database/migrate.js`: applies the migrations in `drizzle/` from the image of the API, where
// drizzle-kit does not exist. It keeps the same list of applied migrations as `db:migrate`, so the two
// can take turns. A program of its own, not a part of the start of the API: several instances would
// migrate at once.
import { resolve } from 'node:path';

import { Logger } from '@nestjs/common';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';

import { databaseSettingsSchema } from '../config/database-settings.js';
import { createPool } from './database.pool.js';
import { describeError } from './describe-error.js';

/** The same from `src/database` and from `dist/database`. */
const MIGRATIONS_FOLDER = resolve(import.meta.dirname, '../../drizzle');

/** Returns the exit code. What it logs never contains the address, because that holds the password. */
export async function runMigrations(
  env: NodeJS.ProcessEnv,
  logger: Pick<Logger, 'log' | 'error'>,
): Promise<0 | 1> {
  const settings = databaseSettingsSchema.safeParse(env);
  if (!settings.success) {
    for (const { path, message } of settings.error.issues) {
      logger.error(`${path.join('.')} ${message}`);
    }
    return 1;
  }
  const { DATABASE_URL, DATABASE_CA_FILE } = settings.data;
  const pool = createPool({ DATABASE_URL, DATABASE_CA_FILE }, logger);
  try {
    await migrate(drizzle(pool), { migrationsFolder: MIGRATIONS_FOLDER });
    logger.log('The database has all migrations');
    return 0;
  } catch (error) {
    logger.error(`The migrations failed. ${describeError(error)}`);
    return 1;
  } finally {
    await pool.end();
  }
}

if (import.meta.main) {
  process.exitCode = await runMigrations(process.env, new Logger('Migrate'));
}
