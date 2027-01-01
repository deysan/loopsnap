import { and, desc, eq, inArray, isNull, notInArray, or } from 'drizzle-orm';

import type { Database } from '../../database/database.tokens.js';
import { type Animation, animation } from '../animations.schema.js';

export type LoopFileKeys = Record<'mp4Key' | 'gifKey' | 'posterKey', string>;

/** What the safety check said: the columns of `animation`. */
export type StoredCheck =
  | { checkResult: 'not_needed' }
  | { checkResult: 'allowed' | 'unreachable'; checkedAt: Date }
  | { checkResult: 'refused'; checkedAt: Date; checkCategories: string[] };

/** What a loop cost, as far as that is known when it ends. */
export interface LoopCost {
  billedCostUsd?: number | null;
  /** Nothing was sent, so the reserved price goes back. */
  isUnused?: boolean;
}

/**
 * Every change of a loop by the worker. Each one is a single update with a condition on the old status,
 * because the user can cancel at any moment, and a second worker can have the same loop.
 */
export class LoopStore {
  constructor(private readonly db: Database) {}

  async find(id: string): Promise<Animation | undefined> {
    const [loop] = await this.db.select().from(animation).where(eq(animation.id, id));
    return loop;
  }

  /** Undefined when the loop does not exist any more: its user was deleted. */
  async statusOf(id: string): Promise<Animation['status'] | undefined> {
    const [loop] = await this.db
      .select({ status: animation.status })
      .from(animation)
      .where(eq(animation.id, id));
    return loop?.status;
  }

  /**
   * The first answer stays, whatever the status is by now: a check of a loop that was canceled meanwhile
   * belongs on record, too.
   */
  async saveCheck(id: string, check: StoredCheck): Promise<void> {
    await this.db
      .update(animation)
      .set(check)
      .where(and(eq(animation.id, id), isNull(animation.checkResult)));
  }

  /**
   * Ends a loop that the safety check stopped. Nothing was sent. False when it is not queued any more, or
   * when another check has already stored its result.
   */
  async refuse(id: string, reason: string, check: StoredCheck, finishedAt: Date): Promise<boolean> {
    const refused = await this.db
      .update(animation)
      .set({ status: 'failed', error: reason, finishedAt, reservedCostUsd: 0, ...check })
      .where(
        and(eq(animation.id, id), eq(animation.status, 'queued'), isNull(animation.checkResult)),
      )
      .returning({ id: animation.id });
    return refused.length > 0;
  }

  /**
   * Before the request is sent. Only one caller ever gets `true`, and nobody for a loop that the safety
   * check has not let through: this is the one place that every paid request passes.
   */
  async claim(id: string, startedAt: Date): Promise<boolean> {
    const claimed = await this.db
      .update(animation)
      .set({ status: 'processing', startedAt })
      .where(
        and(
          eq(animation.id, id),
          eq(animation.status, 'queued'),
          inArray(animation.checkResult, ['allowed', 'not_needed']),
        ),
      )
      .returning({ id: animation.id });
    return claimed.length > 0;
  }

  /** Back into the queue, after a request that the provider surely did not take. */
  async release(id: string): Promise<void> {
    await this.db
      .update(animation)
      .set({ status: 'queued', startedAt: null })
      .where(
        and(
          eq(animation.id, id),
          eq(animation.status, 'processing'),
          isNull(animation.providerJobId),
        ),
      );
  }

  /**
   * For a loop that ended while its request was on its way, after the provider surely refused that
   * request. Only for the claim that sent it: a later one has a request of its own, which may be paid.
   */
  async giveBack({ id, startedAt }: Pick<Animation, 'id' | 'startedAt'>): Promise<void> {
    if (startedAt === null) return; // never sent
    await this.db
      .update(animation)
      .set({ reservedCostUsd: 0 })
      .where(
        and(
          eq(animation.id, id),
          inArray(animation.status, ['canceled', 'failed']),
          eq(animation.startedAt, startedAt),
          isNull(animation.providerJobId),
          isNull(animation.billedCostUsd),
        ),
      );
  }

  /**
   * Whatever the status is by now: this is the only trace of a paid request. Returns the status, or
   * undefined when the loop does not exist any more.
   */
  async saveJob(id: string, providerJobId: string): Promise<Animation['status'] | undefined> {
    const [loop] = await this.db
      .update(animation)
      .set({ providerJobId })
      .where(eq(animation.id, id))
      .returning({ status: animation.status });
    return loop?.status;
  }

  /** False when the loop is not being made any more. */
  async succeed(
    id: string,
    files: LoopFileKeys,
    billedCostUsd: number | null,
    finishedAt: Date,
  ): Promise<boolean> {
    const finished = await this.db
      .update(animation)
      .set({ status: 'succeeded', ...files, billedCostUsd, finishedAt })
      .where(and(eq(animation.id, id), eq(animation.status, 'processing')))
      .returning({ id: animation.id });
    return finished.length > 0;
  }

  /** `reason` is a short code. False when the loop has another status than `from`. */
  async fail(
    id: string,
    from: 'queued' | 'processing',
    reason: string,
    finishedAt: Date,
    { billedCostUsd, isUnused = false }: LoopCost = {},
  ): Promise<boolean> {
    const finished = await this.db
      .update(animation)
      .set({
        status: 'failed',
        error: reason,
        finishedAt,
        billedCostUsd: billedCostUsd ?? null,
        ...(isUnused && { reservedCostUsd: 0 }),
      })
      .where(and(eq(animation.id, id), eq(animation.status, from)))
      .returning({ id: animation.id });
    return finished.length > 0;
  }

  /**
   * How many of the last `count` finished loops of a model failed. Canceled ones say nothing, nor do
   * those that the safety check stopped. One given up because the model took no request does count.
   */
  async countFailures(model: string, count: number): Promise<number> {
    const last = await this.db
      .select({ status: animation.status })
      .from(animation)
      .where(
        and(
          eq(animation.model, model),
          inArray(animation.status, ['succeeded', 'failed']),
          // Null for a loop from before the check.
          or(
            isNull(animation.checkResult),
            notInArray(animation.checkResult, ['refused', 'unreachable']),
          ),
        ),
      )
      .orderBy(desc(animation.finishedAt))
      .limit(count);
    return last.filter(({ status }) => status === 'failed').length;
  }
}
