import { and, desc, eq, gt, gte, inArray, isNotNull, lt, or, sql, type SQL } from 'drizzle-orm';

import { user } from '../auth/auth.schema.js';
import type { Env } from '../config/env.js';
import type { Database, Transaction } from '../database/database.tokens.js';
import { animation } from './animations.schema.js';

type Settings = Pick<
  Env,
  | 'ANIMATION_DAILY_BUDGET_USD'
  | 'ANIMATION_FAL_ENABLED'
  | 'ANIMATION_DAILY_LOOPS_PER_USER'
  | 'ANIMATION_ATTEMPTS_PER_10_MINUTES'
>;

/** An attempt counts for this long. */
const ATTEMPTS_WINDOW_MS = 10 * 60 * 1000;

/**
 * The key of the lock for the budget. Two numbers, because PostgreSQL keeps those apart from the locks
 * with one number, which pg-boss uses.
 */
const BUDGET_LOCK = sql`pg_advisory_xact_lock(20260106, 1)`;

/**
 * The limits of Motion, counted from the rows of `animation` (ADR 0013). A day is a UTC day, and a
 * loop belongs to the day of its `created_at`.
 *
 * A count is only safe under its lock, taken by an earlier statement of the same transaction. Always
 * in this order: the user, the uploaded photo, the budget.
 */
export class MotionLimits {
  constructor(private readonly settings: Settings) {}

  /** A budget of 0 switches all of Motion off, also the styles that cost nothing. */
  get isAvailable(): boolean {
    return this.settings.ANIMATION_DAILY_BUDGET_USD > 0;
  }

  get isFalEnabled(): boolean {
    return this.settings.ANIMATION_FAL_ENABLED;
  }

  get loopsPerDay(): number {
    return this.settings.ANIMATION_DAILY_LOOPS_PER_USER;
  }

  /** Requests of one user go one after the other until the transaction ends. */
  async lockUser(tx: Transaction, userId: string): Promise<void> {
    // Not `update`: that would also stop everybody who follows this user or likes their posts.
    await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for('no key update');
  }

  /**
   * Requests that spend money go one after the other, in the whole app, until the transaction ends.
   * Take it last. The free styles must not wait for it.
   */
  async lockBudget(tx: Transaction): Promise<void> {
    await tx.execute(sql`select ${BUDGET_LOCK}`);
  }

  /** How many loops the user can still make today. */
  async loopsLeft(db: Database | Transaction, userId: string, now: Date): Promise<number> {
    const used = await db.$count(
      animation,
      and(eq(animation.userId, userId), isOfDay(now), countsForUser()),
    );
    return Math.max(0, this.loopsPerDay - used);
  }

  /**
   * When the user can ask for the next loop after too many attempts, or null when they can now. Every row
   * is an attempt, whatever became of it (ADR 0015).
   */
  async tryAgainAt(db: Database | Transaction, userId: string, now: Date): Promise<Date | null> {
    const windowStart = new Date(now.getTime() - ATTEMPTS_WINDOW_MS);
    // The oldest of the attempts that use the limit up. There is a place again when it is over.
    const [blocking] = await db
      .select({ createdAt: animation.createdAt })
      .from(animation)
      .where(and(eq(animation.userId, userId), gt(animation.createdAt, windowStart)))
      .orderBy(desc(animation.createdAt))
      .offset(this.settings.ANIMATION_ATTEMPTS_PER_10_MINUTES - 1)
      .limit(1);
    return blocking ? new Date(blocking.createdAt.getTime() + ATTEMPTS_WINDOW_MS) : null;
  }

  /**
   * Whether a loop with this highest price still fits into the budget of today. Counts everything that
   * was paid for, whatever became of it, and the highest price where the bill is not known.
   */
  async hasBudget(db: Database | Transaction, maxCostUsd: number, now: Date): Promise<boolean> {
    // Added up by PostgreSQL, whose numbers are exact: in JavaScript 0.27 + 0.27 may miss 0.54.
    const cost = sql`coalesce(${animation.billedCostUsd}, ${animation.reservedCostUsd})`;
    const [day] = await db
      .select({
        fits: sql<boolean>`coalesce(sum(${cost}), 0) + ${maxCostUsd}::numeric <= ${this.settings.ANIMATION_DAILY_BUDGET_USD}::numeric`,
      })
      .from(animation)
      .where(isOfDay(now));
    return day?.fits ?? false;
  }
}

const DAY_MS = 24 * 60 * 60 * 1000;

function startOfDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/** When the next day starts: a UTC day always has 24 hours. */
export function endOfDay(now: Date): Date {
  return new Date(startOfDay(now).getTime() + DAY_MS);
}

const isOfDay = (now: Date): SQL | undefined =>
  and(gte(animation.createdAt, startOfDay(now)), lt(animation.createdAt, endOfDay(now)));

/** A failed loop does not count, and a canceled one only when it had been started. */
const countsForUser = (): SQL | undefined =>
  or(
    inArray(animation.status, ['queued', 'processing', 'succeeded']),
    and(eq(animation.status, 'canceled'), isNotNull(animation.startedAt)),
  );
