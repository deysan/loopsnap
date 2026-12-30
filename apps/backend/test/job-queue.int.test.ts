import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { getConstructionPlans } from 'pg-boss';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createBoss,
  DEAD_LOOPS,
  FFMPEG_LOOPS,
  LOOPS,
} from '../src/animations/queue/animation-queue.js';
import type { Database } from '../src/database/database.tokens.js';
import * as schema from '../src/database/schema.js';
import { createFreshDatabase, type FreshDatabase } from './support/fresh-database.js';

// The tables of pg-boss as our migrations make them (ADR 0012), before any worker has run.

let database: FreshDatabase;
let pool: Pool;
let db: Database;

beforeAll(async () => {
  database = await createFreshDatabase();
  pool = new Pool({ connectionString: database.url });
  db = drizzle(pool, { schema });
});

afterAll(async () => {
  await pool.end();
  await database.drop();
});

describe('the migrated tables of pg-boss', () => {
  // Fails after an update of pg-boss that changes its tables: it needs one more custom migration.
  it('are those of the installed package', async () => {
    const boss = createBoss(db);
    const [, expected] =
      /INSERT INTO pgboss\.version\(version\) VALUES \('(\d+)'\)/.exec(
        getConstructionPlans('pgboss'),
      ) ?? [];

    expect(await boss.schemaVersion()).toBe(Number(expected));
    expect(await boss.detectSchemaDrift()).toMatchObject({ ok: true, extraIndexes: [] });
  });

  it('have the queues, and those of the loops have one for dead letters', async () => {
    const { rows } = await db.execute(
      sql`select name, policy, dead_letter from pgboss.queue where name not like '\\_\\_%' order by name`,
    );

    expect(rows).toEqual([
      { name: LOOPS, policy: 'standard', dead_letter: DEAD_LOOPS },
      { name: DEAD_LOOPS, policy: 'standard', dead_letter: null },
      { name: FFMPEG_LOOPS, policy: 'standard', dead_letter: DEAD_LOOPS },
    ]);
  });
});
