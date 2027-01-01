import type { AnimationClosedReason, AnimationPreset, AnimationStatus } from '@repo/trpc/schemas';
import { sql, type SQL } from 'drizzle-orm';
import {
  type AnyPgColumn,
  check,
  index,
  integer,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

import { user } from '../auth/auth.schema.js';
import { createdAt, primaryId } from '../database/columns.js';
import { oneOf } from '../database/one-of.js';

// The same lists as in `@repo/trpc/schemas`. Only types may be imported from there: CI runs
// drizzle-kit, which loads this file, before it builds that package. A unit test compares them.
export const PRESETS = [
  'subtle_motion',
  'slow_zoom',
  'parallax',
  'water_and_sky',
  'custom_prompt',
] as const satisfies readonly AnimationPreset[];

export const STATUSES = [
  'queued',
  'processing',
  'succeeded',
  'failed',
  'canceled',
] as const satisfies readonly AnimationStatus[];

export const CLOSED_REASONS = [
  'shared',
  'discarded',
  'expired',
] as const satisfies readonly AnimationClosedReason[];

/**
 * What the safety check said about the photo and the prompt (ADR 0014). `not_needed`: the style is made
 * on our own machine. This list is not in the contract: no client ever gets it.
 */
export const CHECK_RESULTS = ['allowed', 'refused', 'unreachable', 'not_needed'] as const;

/**
 * An open loop is being made, or is ready and waits for its user. The condition of the unique index
 * below, so an `on conflict` on that index needs exactly this one, too. It cannot look at the clock:
 * a loop that waited for 24 hours stays open until somebody closes it as `expired`.
 */
export const isOpenAnimation = (table: { status: AnyPgColumn; closedAt: AnyPgColumn }): SQL =>
  sql`(${table.status} in ('queued', 'processing') or (${table.status} = 'succeeded' and ${table.closedAt} is null))`;

/** A price in US dollars. Exact in the database, so sums belong in SQL. */
const usd = (name: string) => numeric(name, { precision: 10, scale: 6, mode: 'number' });

const time = (name: string) => timestamp(name, { withTimezone: true });

/**
 * A photo that becomes a short loop. The row stays when its files are deleted, because the limits
 * and the budget of a day are counted from it.
 */
export const animation = pgTable(
  'animation',
  {
    id: primaryId(),
    // A user's loops go with the user.
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    // Storage key of the uploaded photo. No foreign key: the row outlives the photo.
    sourceImage: text('source_image').notNull(),
    preset: text('preset', { enum: PRESETS }).notNull(),
    // Only with `custom_prompt`. Private to the author.
    prompt: text('prompt'),
    provider: text('provider').notNull(),
    // Empty when the provider has no models.
    model: text('model'),
    // Empty until the provider has taken the job.
    providerJobId: text('provider_job_id'),
    status: text('status', { enum: STATUSES }).notNull().default('queued'),
    // Why it failed, for developers. Never sent to a client.
    error: text('error'),
    // Storage keys. Empty before the loop is ready and after its files are deleted.
    mp4Key: text('mp4_key'),
    gifKey: text('gif_key'),
    posterKey: text('poster_key'),
    // The highest price, set aside at the start. A loop costs `coalesce(billed, reserved)`: the
    // bill is empty while it is unknown, for good when the result was lost.
    reservedCostUsd: usd('reserved_cost_usd').notNull(),
    billedCostUsd: usd('billed_cost_usd'),
    // Empty until the safety check is over, and in rows from before T-B.8.
    checkResult: text('check_result', { enum: CHECK_RESULTS }),
    // When the safety check answered or was given up.
    checkedAt: time('checked_at'),
    // What a refusal was for, for developers. Only the names of the categories, never a text.
    checkCategories: text('check_categories').array(),
    createdAt: createdAt(),
    // When the job was handed to the provider: from then on a canceled loop counts for the user.
    startedAt: time('started_at'),
    // When the final status was reached. The 24 hours of a finished loop start here.
    finishedAt: time('finished_at'),
    // When and why a finished loop stopped waiting for its user.
    closedAt: time('closed_at'),
    closedReason: text('closed_reason', { enum: CLOSED_REASONS }),
  },
  (table) => [
    // One open loop per user, however many requests arrive at once.
    uniqueIndex('animation_user_id_open_unique').on(table.userId).where(isOpenAnimation(table)),
    // A user's loops, newest first (read backwards, as the indexes of `post`), and those of one
    // day. Its leading column also serves the foreign key.
    index('animation_user_id_created_at_idx').on(table.userId, table.createdAt),
    // What all loops of one day cost.
    index('animation_created_at_idx').on(table.createdAt),
    // The loops that are not finished.
    index('animation_status_idx').on(table.status),
    // Does a loop still need a photo? File cleanup asks before it deletes one.
    index('animation_source_image_idx').on(table.sourceImage),

    // A check lets a row through when its result is NULL, so every rule below that reads a column
    // which may be empty asks `is null` first. `oneOf` is the exception: an empty value is meant to
    // pass there.
    check('animation_preset_known', oneOf(table.preset, PRESETS)),
    check('animation_status_known', oneOf(table.status, STATUSES)),
    check('animation_closed_reason_known', oneOf(table.closedReason, CLOSED_REASONS)),
    check('animation_check_result_known', oneOf(table.checkResult, CHECK_RESULTS)),
    check(
      'animation_checked_at_matches',
      sql`(${table.checkResult} is not null and ${table.checkResult} <> 'not_needed') = (${table.checkedAt} is not null)`,
    ),
    check(
      'animation_prompt_matches_preset',
      sql`case when ${table.preset} = 'custom_prompt' then ${table.prompt} is not null and ${table.prompt} ~ '[^[:space:]]' else ${table.prompt} is null end`,
    ),
    check(
      'animation_error_matches_status',
      sql`(${table.status} = 'failed') = (${table.error} is not null)`,
    ),
    check(
      'animation_started',
      sql`${table.status} not in ('processing', 'succeeded') or ${table.startedAt} is not null`,
    ),
    check(
      'animation_finished_matches_status',
      sql`(${table.status} in ('succeeded', 'failed', 'canceled')) = (${table.finishedAt} is not null)`,
    ),
    check(
      'animation_closed_complete',
      sql`(${table.closedAt} is null) = (${table.closedReason} is null) and (${table.closedAt} is null or ${table.status} = 'succeeded')`,
    ),
    check(
      'animation_files_together',
      sql`num_nulls(${table.mp4Key}, ${table.gifKey}, ${table.posterKey}) in (0, 3)`,
    ),
    // One key stands for all three. The files of a discarded or expired loop may still be there.
    check(
      'animation_files_match_status',
      sql`case when ${table.status} <> 'succeeded' then ${table.mp4Key} is null when ${table.closedReason} is null or ${table.closedReason} = 'shared' then ${table.mp4Key} is not null else true end`,
    ),
    // `NaN` is greater than every number in PostgreSQL, and one would spoil the sum of a day.
    check(
      'animation_costs_not_negative',
      sql`${table.reservedCostUsd} >= 0 and ${table.reservedCostUsd} < 'NaN' and (${table.billedCostUsd} is null or (${table.billedCostUsd} >= 0 and ${table.billedCostUsd} < 'NaN'))`,
    ),
  ],
);

/**
 * That a user agreed to their photos leaving the app. One row for each version of the text: a
 * consent that is sent twice keeps its first date, and a new version gets a date of its own.
 */
export const motionConsent = pgTable(
  'motion_consent',
  {
    // A consent goes with its user.
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    agreedAt: time('agreed_at').notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: 'motion_consent_pk', columns: [table.userId, table.version] }),
    check('motion_consent_version_positive', sql`${table.version} > 0`),
  ],
);

export type Animation = typeof animation.$inferSelect;
export type NewAnimation = typeof animation.$inferInsert;
