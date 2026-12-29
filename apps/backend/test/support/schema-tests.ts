import { sql } from 'drizzle-orm';
import { DatabaseError } from 'pg';

import type { Database } from '../../src/database/database.tokens.js';

/** The PostgreSQL error behind a failed Drizzle query. */
export async function databaseError(query: Promise<unknown>): Promise<DatabaseError> {
  const error: unknown = await query.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  const cause = error instanceof Error ? error.cause : undefined;
  if (!(cause instanceof DatabaseError)) throw new Error('expected a database error', { cause });
  return cause;
}

/**
 * The planner's plan with every alternative to an ordered index scan discouraged. The test
 * table is tiny, so costs alone would pick a sequential scan; a `Sort` left in the plan means no
 * index can deliver the order.
 */
export async function queryPlan(db: Database, query: ReturnType<typeof sql>): Promise<string> {
  return db.transaction(async (tx) => {
    for (const setting of ['enable_seqscan', 'enable_bitmapscan', 'enable_sort']) {
      await tx.execute(sql`select set_config(${setting}, 'off', true)`);
    }
    const result = await tx.execute<{ 'QUERY PLAN': string }>(sql`explain ${query}`);
    return result.rows.map((row) => row['QUERY PLAN']).join('\n');
  });
}
