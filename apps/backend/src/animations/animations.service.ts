import {
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
  PreconditionFailedException,
} from '@nestjs/common';
import type {
  Animation,
  AnimationPage,
  AnimationPreset,
  CreateAnimationInput,
  MotionConsentOutput,
  MotionLimits as MotionLimitsAnswer,
  WithdrawConsentOutput,
} from '@repo/trpc/schemas';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';

import { DATABASE, type Database, type Transaction } from '../database/database.tokens.js';
import { afterCursor, cursorOf, PAGE_ROWS, toPage, type Keyset } from '../database/keyset.js';
import { STORAGE_PROVIDER, type StorageProvider } from '../storage/storage.provider.js';
import { requireOwnUpload } from '../uploads/upload-ownership.js';
import { toAnimation } from './animation.mapper.js';
import {
  type Animation as AnimationRow,
  animation,
  isOpenAnimation,
  type NewAnimation,
} from './animations.schema.js';
import { canBeShared, closeExpired } from './loop-lifetime.js';
import { MotionConsents } from './motion-consent.js';
import { endOfDay, MotionLimits } from './motion-limits.js';
import { isFalPreset } from './providers/animation-presets.js';
import { AnimationProviders } from './providers/animation-providers.js';
import { failsOnce, MOCK_FAIL_MODEL } from './providers/mock-animation.provider.js';
import { AnimationQueue } from './queue/animation-queue.js';

export type NewLoop = Pick<NewAnimation, 'userId' | 'sourceImage' | 'preset'> & {
  prompt: string | null;
  /** Decides which day the loop and its price count for. */
  createdAt: Date;
};

export const UNKNOWN_LOOP = 'There is no such loop of yours';
export const MOTION_OFF = 'Motion is not available at the moment';
export const FAL_OFF = 'This style is not available at the moment';
export const NO_CONSENT = 'Agree first that your photo is sent to other companies';
export const ONE_AT_A_TIME =
  'You can have one loop at a time: share, discard or cancel the last one first';
export const NO_LOOPS_LEFT = 'You have used all your loops of today';
export const BUDGET_USED_UP =
  'The app has reached its limit for this style today. This is not your own limit';
export const tooManyAttempts = (minutes: number) =>
  `You have tried to make too many loops in a short time. Please wait ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
export const CANNOT_DISCARD = 'Only a finished loop that is not shared can be discarded';

const NEWEST: Keyset = { time: animation.createdAt, id: animation.id };

@Injectable()
export class AnimationsService {
  constructor(
    @Inject(DATABASE) private readonly db: Database,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
    @Inject(AnimationProviders) private readonly providers: AnimationProviders,
    @Inject(AnimationQueue) private readonly queue: AnimationQueue,
    @Inject(MotionLimits) private readonly motionLimits: MotionLimits,
    @Inject(MotionConsents) private readonly consents: MotionConsents,
  ) {}

  /**
   * Starts a loop for the user, if nothing speaks against it. A refused request stores nothing.
   *
   * The order of the reasons is fixed (`e2e/acceptance/epic-b.md`, "What counts as an attempt"): the user
   * is told the first one that is true.
   *
   * @throws HttpException with a 4xx status and a message for the user.
   */
  async request(userId: string, input: CreateAnimationInput): Promise<Animation> {
    const { preset, image, prompt = null } = input;
    // Everything on the connection of the transaction: a request that waits for a lock and needs a second
    // one could block the whole pool.
    return this.db.transaction(async (tx) => {
      await this.motionLimits.lockUser(tx, userId);
      // After the wait, so that the loop counts for the day in which it really starts.
      const now = new Date();
      await requireOwnUpload(tx, userId, image);
      await this.requireStyle(tx, userId, preset);
      await this.requireFreePlace(tx, userId, now);
      await this.requirePause(tx, userId, now);
      await this.requireBudget(tx, preset, now);

      const loop = { userId, sourceImage: image, preset, prompt, createdAt: now };
      const id = await this.create(tx, loop);
      // The lock and the check above make this impossible, as long as nobody else creates loops.
      if (id === undefined) throw new ConflictException(ONE_AT_A_TIME);
      return toAnimation(await findOwn(tx, userId, id), now, this.storage);
    });
  }

  /**
   * Stores a loop and its job, both or neither, in the caller's transaction. Returns its id, or
   * undefined when the user has an open loop.
   *
   * It checks nothing else. For a user, call `request`: that has the limits.
   */
  async create(tx: Transaction, loop: NewLoop): Promise<string | undefined> {
    const { provider, model, maxCostUsd } = this.providers.choose(loop.preset);
    const isToFail = provider === 'mock' && (await isFirstToFail(tx, loop));
    const [created] = await tx
      .insert(animation)
      .values({
        ...loop,
        provider,
        model: isToFail ? MOCK_FAIL_MODEL : model,
        reservedCostUsd: maxCostUsd,
        // The worker checks the others before it sends them (ADR 0015).
        checkResult: isFalPreset(loop.preset) ? null : 'not_needed',
      })
      .onConflictDoNothing({ target: animation.userId, where: isOpenAnimation(animation) })
      .returning({ id: animation.id, provider: animation.provider });
    if (!created) return undefined;

    await this.queue.add(tx, created);
    return created.id;
  }

  /** @throws NotFoundException (404) also when the loop belongs to somebody else. */
  async get(userId: string, id: string): Promise<Animation> {
    return toAnimation(await findOwn(this.db, userId, id), new Date(), this.storage);
  }

  /** A page of the user's loops, the newest first. The open one, if there is one, is always the newest. */
  async list(userId: string, cursor?: string): Promise<AnimationPage> {
    const rows = await this.db
      .select({ cursor: cursorOf(NEWEST), loop: animation })
      .from(animation)
      .where(and(eq(animation.userId, userId), afterCursor(NEWEST, cursor)))
      .orderBy(desc(NEWEST.time), desc(NEWEST.id))
      .limit(PAGE_ROWS);

    const now = new Date();
    return toPage(rows, ({ loop }) => toAnimation(loop, now, this.storage));
  }

  /**
   * Cancels a loop that is being made. A loop that has already ended stays as it is, without an error: the
   * user clicked too late.
   *
   * Only the row changes. The worker sees that and cancels the job at the provider.
   *
   * @throws NotFoundException (404) as `get`.
   */
  async cancel(userId: string, id: string): Promise<Animation> {
    await this.db
      .update(animation)
      .set({
        status: 'canceled',
        finishedAt: new Date(),
        // A loop in the queue was surely not sent. Any other may be billed. Decided in the same statement,
        // because the worker can take the loop at this moment.
        reservedCostUsd: sql`case when ${animation.status} = 'queued' then 0 else ${animation.reservedCostUsd} end`,
      })
      .where(and(isOwn(userId, id), inArray(animation.status, ['queued', 'processing'])));
    return this.get(userId, id);
  }

  /**
   * Throws away a finished loop. It still counts for the day. A second time changes nothing. The cleanup
   * deletes the files.
   *
   * @throws NotFoundException (404) as `get`.
   * @throws ConflictException (409) when the loop is being made or was shared.
   */
  async discard(userId: string, id: string): Promise<Animation> {
    const now = new Date();
    await this.db
      .update(animation)
      .set({ closedAt: now, closedReason: 'discarded' })
      .where(and(isOwn(userId, id), canBeShared(now)));
    const loop = await this.get(userId, id);
    // Nothing is left of a loop that failed, was canceled or has expired, so that is no error.
    const isOver = loop.status === 'failed' || loop.status === 'canceled';
    const isGone = loop.closedReason === 'discarded' || loop.closedReason === 'expired';
    if (!isOver && !isGone) throw new ConflictException(CANNOT_DISCARD);
    return loop;
  }

  /** @throws ConflictException (409) when the user has read another version than the current one. */
  consent(userId: string, version: number): Promise<MotionConsentOutput> {
    return this.consents.give(userId, version);
  }

  /**
   * The user takes the consent back. Loops that are being made, wait or are shared stay. It waits for a
   * request of the same user that has begun, so after the answer no request can go by the old consent.
   */
  async withdrawConsent(userId: string): Promise<WithdrawConsentOutput> {
    await this.db.transaction(async (tx) => {
      await this.motionLimits.lockUser(tx, userId);
      await this.consents.withdraw(tx, userId);
    });
    return { hasConsent: false };
  }

  /** What the user can do now. Only for showing it: `request` checks everything again. */
  async limits(userId: string): Promise<MotionLimitsAnswer> {
    const now = new Date();
    const [falStyles, hasConsent, loopsLeft, tryAgainAt] = await Promise.all([
      this.stateOfFal(now),
      this.consents.isGiven(this.db, userId),
      this.motionLimits.loopsLeft(this.db, userId, now),
      this.motionLimits.tryAgainAt(this.db, userId, now),
    ]);
    return {
      isAvailable: this.motionLimits.isAvailable,
      falStyles,
      hasConsent,
      loopsPerDay: this.motionLimits.loopsPerDay,
      loopsLeft,
      resetsAt: endOfDay(now).toISOString(),
      tryAgainAt: tryAgainAt?.toISOString() ?? null,
    };
  }

  private async stateOfFal(now: Date): Promise<MotionLimitsAnswer['falStyles']> {
    if (!this.motionLimits.isFalEnabled) return 'switched_off';
    // All styles of fal use the same model, so they have the same price.
    const { maxCostUsd } = this.providers.choose('subtle_motion');
    const hasBudget = await this.motionLimits.hasBudget(this.db, maxCostUsd, now);
    return hasBudget ? 'available' : 'budget_used_up';
  }

  /** Is the style switched on, and may the photo be sent to the companies behind it? */
  private async requireStyle(
    tx: Transaction,
    userId: string,
    preset: AnimationPreset,
  ): Promise<void> {
    if (!this.motionLimits.isAvailable) throw new PreconditionFailedException(MOTION_OFF);
    if (!isFalPreset(preset)) return;
    if (!this.motionLimits.isFalEnabled) throw new PreconditionFailedException(FAL_OFF);
    if (!(await this.consents.isGiven(tx, userId))) {
      throw new HttpException(NO_CONSENT, HttpStatus.PRECONDITION_REQUIRED);
    }
  }

  /** One loop at a time, and only so many in a day. Needs the lock of the user. */
  private async requireFreePlace(tx: Transaction, userId: string, now: Date): Promise<void> {
    await closeExpired(tx, now, userId);
    const open = await tx.$count(
      animation,
      and(eq(animation.userId, userId), isOpenAnimation(animation)),
    );
    if (open > 0) throw new ConflictException(ONE_AT_A_TIME);
    if ((await this.motionLimits.loopsLeft(tx, userId, now)) === 0) {
      throw new HttpException(NO_LOOPS_LEFT, HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  /** Not too many attempts in a short time. Needs the lock of the user. */
  private async requirePause(tx: Transaction, userId: string, now: Date): Promise<void> {
    const tryAgainAt = await this.motionLimits.tryAgainAt(tx, userId, now);
    if (tryAgainAt === null) return;
    const minutes = Math.max(1, Math.ceil((tryAgainAt.getTime() - now.getTime()) / 60_000));
    throw new HttpException(tooManyAttempts(minutes), HttpStatus.TOO_MANY_REQUESTS);
  }

  /** The lock of the budget is held until the loop with its price is stored. */
  private async requireBudget(tx: Transaction, preset: AnimationPreset, now: Date): Promise<void> {
    if (!isFalPreset(preset)) return;
    await this.motionLimits.lockBudget(tx);
    // A statement of its own: only one that starts after the wait sees the loop of the request before.
    const { maxCostUsd } = this.providers.choose(preset);
    if (!(await this.motionLimits.hasBudget(tx, maxCostUsd, now))) {
      throw new HttpException(BUDGET_USED_UP, HttpStatus.TOO_MANY_REQUESTS);
    }
  }
}

const isOwn = (userId: string, id: string) =>
  and(eq(animation.id, id), eq(animation.userId, userId));

async function findOwn(
  db: Database | Transaction,
  userId: string,
  id: string,
): Promise<AnimationRow> {
  const [loop] = await db.select().from(animation).where(isOwn(userId, id));
  if (!loop) throw new NotFoundException(UNKNOWN_LOOP);
  return loop;
}

/**
 * `test:fail-once` of the fake provider: whether this is the user's first request with this prompt. A
 * provider does not know the user, so the answer goes to the worker in the row, as the model.
 */
async function isFirstToFail(tx: Transaction, { userId, prompt }: NewLoop): Promise<boolean> {
  if (prompt === null || !failsOnce(prompt)) return false;
  const earlier = await tx.$count(
    animation,
    and(eq(animation.userId, userId), eq(animation.prompt, prompt)),
  );
  return earlier === 0;
}
