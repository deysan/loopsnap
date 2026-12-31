import { randomUUID } from 'node:crypto';

import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { isOpenAnimation, type NewAnimation } from '../src/animations/animations.schema.js';
import type { Database } from '../src/database/database.tokens.js';
import * as schema from '../src/database/schema.js';
import { animation, motionConsent, user } from '../src/database/schema.js';
import { databaseError, queryPlan } from './support/schema-tests.js';

// The tables of Motion as the committed migrations create them (the global setup applies them).

let pool: Pool;
let db: Database;

beforeAll(() => {
  pool = new Pool({ connectionString: inject('databaseUrl') });
  db = drizzle(pool, { schema });
});

afterAll(async () => {
  await pool.end();
});

/** A user row of its own, so tests never see each other's data. */
async function createUser(): Promise<string> {
  const id = randomUUID();
  await db.insert(user).values({ id, name: 'Ada', email: `ada+${id}@example.com` });
  return id;
}

type Loop = Omit<NewAnimation, 'userId'>;

const TIME = new Date('2026-12-29T10:00:00.000Z');
const FILES = { mp4Key: 'a.mp4', gifKey: 'a.gif', posterKey: 'a.webp' };
const NO_FILES = { mp4Key: null, gifKey: null, posterKey: null };

const queued: Loop = {
  sourceImage: 'photo.webp',
  preset: 'slow_zoom',
  provider: 'ffmpeg',
  reservedCostUsd: 0,
};
const processing: Loop = { ...queued, status: 'processing', startedAt: TIME };
const waiting: Loop = { ...processing, ...FILES, status: 'succeeded', finishedAt: TIME };
const shared: Loop = { ...waiting, closedAt: TIME, closedReason: 'shared' };
const discarded: Loop = { ...waiting, closedAt: TIME, closedReason: 'discarded' };
const expired: Loop = { ...waiting, closedAt: TIME, closedReason: 'expired' };
const failed: Loop = { ...processing, status: 'failed', error: 'Timeout', finishedAt: TIME };
const canceled: Loop = { ...queued, status: 'canceled', finishedAt: TIME };

const OPEN: [string, Loop][] = [
  ['queued', queued],
  ['processing', processing],
  ['waiting', waiting],
];
const NOT_OPEN: [string, Loop][] = [
  ['failed', failed],
  ['canceled', canceled],
  ['shared', shared],
  ['discarded', discarded],
  ['expired', expired],
];

async function createLoop(userId: string, loop: Loop) {
  const [row] = await db
    .insert(animation)
    .values({ ...loop, userId })
    .returning();
  if (!row) throw new Error('insert returned no row');
  return row;
}

describe('animation table', () => {
  it('starts as a queued loop without files, bill and times', async () => {
    const row = await createLoop(await createUser(), queued);

    expect(row).toMatchObject({
      status: 'queued',
      ...NO_FILES,
      billedCostUsd: null,
      startedAt: null,
      finishedAt: null,
      closedAt: null,
      closedReason: null,
      checkResult: null,
      checkedAt: null,
      checkCategories: null,
    });
    expect(row.createdAt).toBeInstanceOf(Date);
  });

  it.each<[string, Loop]>([
    ...OPEN,
    ...NOT_OPEN,
    ['custom prompt', { ...queued, preset: 'custom_prompt', prompt: 'Wind' }],
    ['failed before the provider started', { ...failed, startedAt: null }],
    ['canceled after the provider started', { ...canceled, startedAt: TIME }],
    ['discarded, files deleted', { ...discarded, ...NO_FILES }],
    ['expired, files deleted', { ...expired, ...NO_FILES }],
    ['allowed by the check', { ...queued, checkResult: 'allowed', checkedAt: TIME }],
    ['not checked for a free style', { ...waiting, checkResult: 'not_needed' }],
    ['without an answer of the check', { ...failed, checkResult: 'unreachable', checkedAt: TIME }],
    [
      'refused by the check',
      { ...failed, checkResult: 'refused', checkedAt: TIME, checkCategories: ['violence'] },
    ],
  ])('stores a loop: %s', async (_name, loop) => {
    expect(await createLoop(await createUser(), loop)).toMatchObject(loop);
  });

  it.each<[string, string, Loop]>([
    ['animation_prompt_matches_preset', 'a style with a prompt', { ...queued, prompt: 'Wind' }],
    [
      'animation_prompt_matches_preset',
      'a custom prompt without a text',
      { ...queued, preset: 'custom_prompt' },
    ],
    [
      'animation_prompt_matches_preset',
      'a blank prompt',
      { ...queued, preset: 'custom_prompt', prompt: ' \t\n' },
    ],
    ['animation_error_matches_status', 'failed without an error', { ...failed, error: null }],
    ['animation_error_matches_status', 'an error while queued', { ...queued, error: 'Timeout' }],
    ['animation_started', 'processing without a start', { ...processing, startedAt: null }],
    ['animation_started', 'succeeded without a start', { ...waiting, startedAt: null }],
    [
      'animation_finished_matches_status',
      'succeeded without an end',
      { ...waiting, finishedAt: null },
    ],
    ['animation_finished_matches_status', 'failed without an end', { ...failed, finishedAt: null }],
    [
      'animation_finished_matches_status',
      'canceled without an end',
      { ...canceled, finishedAt: null },
    ],
    [
      'animation_finished_matches_status',
      'an end while processing',
      { ...processing, finishedAt: TIME },
    ],
    ['animation_closed_complete', 'closed without a reason', { ...waiting, closedAt: TIME }],
    [
      'animation_closed_complete',
      'a reason without a time',
      { ...waiting, closedReason: 'discarded' },
    ],
    [
      'animation_closed_complete',
      'a failed loop that is closed',
      { ...failed, closedAt: TIME, closedReason: 'discarded' },
    ],
    [
      'animation_checked_at_matches',
      'a checked loop without a time',
      { ...queued, checkResult: 'allowed' },
    ],
    [
      'animation_checked_at_matches',
      'a time for a loop that needs no check',
      { ...queued, checkResult: 'not_needed', checkedAt: TIME },
    ],
    ['animation_checked_at_matches', 'a time without a result', { ...queued, checkedAt: TIME }],
    ['animation_files_together', 'no GIF', { ...waiting, gifKey: null }],
    ['animation_files_together', 'only a poster', { ...discarded, mp4Key: null, gifKey: null }],
    ['animation_files_match_status', 'files while processing', { ...processing, ...FILES }],
    ['animation_files_match_status', 'files of a failed loop', { ...failed, ...FILES }],
    ['animation_files_match_status', 'waiting without files', { ...waiting, ...NO_FILES }],
    ['animation_files_match_status', 'shared without files', { ...shared, ...NO_FILES }],
    [
      'animation_costs_not_negative',
      'a reserved price below 0',
      { ...queued, reservedCostUsd: -1 },
    ],
    ['animation_costs_not_negative', 'a bill below 0', { ...queued, billedCostUsd: -0.01 }],
    [
      'animation_costs_not_negative',
      'a reserved price that is no number',
      { ...queued, reservedCostUsd: Number.NaN },
    ],
    [
      'animation_costs_not_negative',
      'a bill that is no number',
      { ...queued, billedCostUsd: Number.NaN },
    ],
  ])('%s refuses %s', async (constraint, _name, loop) => {
    const error = await databaseError(createLoop(await createUser(), loop));

    expect(error.code).toBe('23514'); // check_violation
    expect(error.constraint).toBe(constraint);
  });

  // Plain SQL, because the types of the query builder do not allow these values. Each row breaks no
  // other check.
  it.each<[string, string, Loop]>([
    ['animation_preset_known', 'preset', queued],
    ['animation_status_known', 'status', queued],
    ['animation_closed_reason_known', 'closed_reason', discarded],
    [
      'animation_check_result_known',
      'check_result',
      { ...queued, checkResult: 'allowed', checkedAt: TIME },
    ],
  ])('%s refuses a value that is not in the list', async (constraint, column, loop) => {
    const { id } = await createLoop(await createUser(), loop);

    const error = await databaseError(
      db.execute(sql`update animation set ${sql.identifier(column)} = 'other' where id = ${id}`),
    );

    expect(error.constraint).toBe(constraint);
  });

  it('refuses a user that does not exist', async () => {
    const error = await databaseError(createLoop(randomUUID(), queued));

    expect(error.constraint).toBe('animation_user_id_user_id_fk');
  });
});

describe('one open loop per user', () => {
  it.each(OPEN)('refuses a second loop while one is %s', async (_name, loop) => {
    const userId = await createUser();
    await createLoop(userId, loop);

    const error = await databaseError(createLoop(userId, queued));

    expect(error.constraint).toBe('animation_user_id_open_unique');
    // Another user is not affected.
    await createLoop(await createUser(), queued);
  });

  it.each(NOT_OPEN)('allows the next loop when the last one is %s', async (_name, loop) => {
    const userId = await createUser();
    await createLoop(userId, loop);
    await createLoop(userId, loop);

    await createLoop(userId, queued);

    expect(await db.$count(animation, eq(animation.userId, userId))).toBe(3);
    const open = and(eq(animation.userId, userId), isOpenAnimation(animation));
    expect(await db.$count(animation, open)).toBe(1);
  });

  it('lets one of ten inserts at the same moment through', async () => {
    const userId = await createUser();
    const start = () =>
      db
        .insert(animation)
        .values({ ...queued, userId })
        .onConflictDoNothing({ target: animation.userId, where: isOpenAnimation(animation) })
        .returning({ id: animation.id });

    const answers = await Promise.all(Array.from({ length: 10 }, start));

    expect(answers.flat()).toHaveLength(1);
    expect(await db.$count(animation, eq(animation.userId, userId))).toBe(1);
  });
});

describe('the costs of loops', () => {
  it('are exact in a sum, and use the reserved price while there is no bill', async () => {
    const userId = await createUser();
    await createLoop(userId, { ...shared, reservedCostUsd: 0.5, billedCostUsd: 0.1 });
    await createLoop(userId, { ...failed, reservedCostUsd: 0.2 });
    await createLoop(userId, { ...shared, reservedCostUsd: 0.5, billedCostUsd: 0 });

    const [total] = await db
      .select({
        usd: sql<string>`sum(coalesce(${animation.billedCostUsd}, ${animation.reservedCostUsd}))`,
      })
      .from(animation)
      .where(eq(animation.userId, userId));

    expect(total?.usd).toBe('0.300000');
  });

  it('come back as numbers', async () => {
    const row = await createLoop(await createUser(), {
      ...queued,
      reservedCostUsd: 0.263125,
      billedCostUsd: 0.25,
    });

    expect(row).toMatchObject({ reservedCostUsd: 0.263125, billedCostUsd: 0.25 });
  });
});

describe('animation indexes', () => {
  const plan = (query: ReturnType<typeof sql>) => queryPlan(db, query);

  it("serve a user's loops, newest first, without sorting", async () => {
    const list = await plan(
      sql`select * from animation where user_id = ${'someone'} order by created_at desc limit 10`,
    );

    expect(list).toMatch(/Scan Backward using animation_user_id_created_at_idx/);
    expect(list).not.toMatch(/\bSort\b/);
  });

  it('serve the costs of a day, the unfinished loops and the use of a photo', async () => {
    const day = await plan(
      sql`select sum(reserved_cost_usd) from animation where created_at >= ${TIME}`,
    );
    const unfinished = await plan(sql`select * from animation where status = ${'processing'}`);
    const photo = await plan(sql`select * from animation where source_image = ${'photo.webp'}`);

    expect(day).toMatch(/using animation_created_at_idx/);
    expect(unfinished).toMatch(/using animation_status_idx/);
    expect(photo).toMatch(/using animation_source_image_idx/);
  });
});

describe('motion_consent table', () => {
  const later = new Date(TIME.getTime() + 60_000);
  const consentsOf = (userId: string) =>
    db
      .select()
      .from(motionConsent)
      .where(eq(motionConsent.userId, userId))
      .orderBy(motionConsent.version);

  it('keeps the first date of a version, and gives a new version its own', async () => {
    const userId = await createUser();
    const agree = (version: number, agreedAt: Date) =>
      db.insert(motionConsent).values({ userId, version, agreedAt }).onConflictDoNothing();

    await agree(1, TIME);
    await agree(1, later);
    await agree(2, later);

    expect(await consentsOf(userId)).toEqual([
      { userId, version: 1, agreedAt: TIME },
      { userId, version: 2, agreedAt: later },
    ]);
  });

  it('refuses the same version twice, a version below 1 and an unknown user', async () => {
    const userId = await createUser();
    await db.insert(motionConsent).values({ userId, version: 1 });

    const twice = await databaseError(db.insert(motionConsent).values({ userId, version: 1 }));
    const zero = await databaseError(db.insert(motionConsent).values({ userId, version: 0 }));
    const nobody = await databaseError(
      db.insert(motionConsent).values({ userId: randomUUID(), version: 1 }),
    );

    expect(twice.constraint).toBe('motion_consent_pk');
    expect(zero.constraint).toBe('motion_consent_version_positive');
    expect(nobody.constraint).toBe('motion_consent_user_id_user_id_fk');
  });

  it('goes with its user, and leaves other users alone', async () => {
    const [leaving, staying] = [await createUser(), await createUser()];
    for (const userId of [leaving, staying]) {
      await db.insert(motionConsent).values({ userId, version: 1 });
    }

    await db.delete(user).where(eq(user.id, leaving));

    expect(await consentsOf(leaving)).toEqual([]);
    expect(await consentsOf(staying)).toHaveLength(1);
  });
});
