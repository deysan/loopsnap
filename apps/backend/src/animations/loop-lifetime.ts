import { and, eq, gt, isNull, lte, type SQL } from 'drizzle-orm';

import type { Database, Transaction } from '../database/database.tokens.js';
import { type Animation, animation } from './animations.schema.js';

/** How long a finished loop waits for its user to share it. */
export const LOOP_KEPT_MS = 24 * 60 * 60 * 1000;

/** A loop that is ready, and neither shared, discarded nor expired. Its columns do not know the time. */
const isWaiting = () => and(eq(animation.status, 'succeeded'), isNull(animation.closedAt));

/** Loops that finished at this moment or before have waited long enough. */
const lastExpired = (now: Date) => new Date(now.getTime() - LOOP_KEPT_MS);

/** Loops that can be shared now. */
export const canBeShared = (now: Date): SQL | undefined =>
  and(isWaiting(), gt(animation.finishedAt, lastExpired(now)));

/** Until when this loop can be shared, or null when it does not wait. May be in the past. */
export function waitsUntil({
  status,
  closedAt,
  finishedAt,
}: Pick<Animation, 'status' | 'closedAt' | 'finishedAt'>): Date | null {
  if (status !== 'succeeded' || closedAt !== null || finishedAt === null) return null;
  return new Date(finishedAt.getTime() + LOOP_KEPT_MS);
}

/**
 * Closes loops that have waited too long, of one user or of all. Until then they still count as open
 * in the database, so a user with such a loop could not make another one.
 */
export async function closeExpired(
  db: Database | Transaction,
  now: Date,
  userId?: string,
): Promise<void> {
  await db
    .update(animation)
    .set({ closedAt: now, closedReason: 'expired' })
    .where(
      and(
        isWaiting(),
        lte(animation.finishedAt, lastExpired(now)),
        userId === undefined ? undefined : eq(animation.userId, userId),
      ),
    );
}
