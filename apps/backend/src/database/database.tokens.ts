import type { NodePgDatabase } from 'drizzle-orm/node-postgres';

import type * as schema from './schema.js';

/**
 * Injection token for the `pg` connection pool. Private to `DatabaseModule`: feature code
 * uses `DATABASE` instead.
 */
export const DATABASE_POOL = Symbol('DATABASE_POOL');

/**
 * Injection token for the Drizzle instance. A provider made by a factory has no class that Nest
 * could match by type, so consumers ask for it explicitly:
 * `constructor(@Inject(DATABASE) private readonly db: Database) {}`.
 */
export const DATABASE = Symbol('DATABASE');

/** The Drizzle instance, typed with every table from `schema.ts`. */
export type Database = NodePgDatabase<typeof schema>;

/** The same, inside `db.transaction(…)`. */
export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];
