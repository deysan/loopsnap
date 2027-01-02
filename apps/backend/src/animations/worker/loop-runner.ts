import { setTimeout as delay } from 'node:timers/promises';

import { Logger } from '@nestjs/common';
import type { AnimationFailure } from '@repo/trpc/schemas';

import { describeError } from '../../database/describe-error.js';
import type { StorageProvider } from '../../storage/storage.provider.js';
import type { Animation } from '../animations.schema.js';
import { ClipRefusedError } from '../media/loop-media.js';
import {
  type AnimationJob,
  type AnimationProvider,
  AnimationProviderError,
  type AnimationProviderName,
  type AnimationResult,
} from '../providers/animation.provider.js';
import { isFalPreset } from '../providers/animation-presets.js';
import type { AnimationProviders } from '../providers/animation-providers.js';
import { CANCEL_TIMEOUT_MS } from '../providers/fal-animation.provider.js';
import { waitForResult, type WaitOptions } from '../providers/wait-for-result.js';
import type { SafetyCheck, SafetyVerdict } from '../safety/safety-check.js';
import type { LoopFiles } from './loop-files.js';
import type { LoopCost, LoopFileKeys, LoopStore, StoredCheck } from './loop-store.js';

/** Ends a run that the queue should repeat. Its message is only a short code: pg-boss stores it. */
export class LoopError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'LoopError';
  }
}

const ASK_EVERY_MS: Record<AnimationProviderName, number> = { fal: 3_000, ffmpeg: 500, mock: 500 };
const SAVE_AGAIN_MS = 1_000;
/** The user can make no other loop while the worker asks for the bill of a failed one. */
const BILL_WAIT_MS = 30_000;

/** Only for a job that perhaps no later run cancels. The pauses double: 1, 2, 4 and 8 seconds. */
const CANCEL_TRIES = 5;
const CANCEL_AGAIN_MS = 1_000;
const pauseAfter = (tries: number) => CANCEL_AGAIN_MS * 2 ** (tries - 1);

/** The longest time that all tries take together. A worker that stops waits for them. */
export const LATE_CANCEL_MS = Array.from({ length: CANCEL_TRIES - 1 }, (_, index) =>
  pauseAfter(index + 1),
).reduce((sum, pause) => sum + pause, CANCEL_TRIES * CANCEL_TIMEOUT_MS);

/** The stored reason of a refused loop. Its user reads the same one. */
const REFUSED = {
  prompt: 'prompt_refused',
  photo: 'photo_refused',
  both: 'photo_and_prompt_refused',
} as const satisfies Record<string, AnimationFailure>;
const NOT_CHECKED = 'check_unavailable' satisfies AnimationFailure;

/** Warn the human when this many of the last finished loops of one model have failed. */
const FAILS_OFTEN = { failures: 3, of: 5 };

export interface LoopRunnerParts {
  store: LoopStore;
  files: LoopFiles;
  storage: StorageProvider;
  providers: Pick<AnimationProviders, 'get'>;
  safetyCheck: SafetyCheck;
  /** From `started_at`, so a restart does not extend it. */
  timeLimitMs: number;
  now?: () => number;
  sleep?: WaitOptions['sleep'];
}

/**
 * Makes one loop. A queue hands out a job at least once, so `run` can be called for a loop in any state,
 * and by two workers at the same time. It always starts from the row in the database: that decides what
 * may happen, and above all whether a paid request may still be sent (ADR 0012).
 *
 * When a run rejects, the queue should call it again later.
 */
export class LoopRunner {
  private readonly logger = new Logger(LoopRunner.name);
  private readonly store: LoopStore;
  private readonly files: LoopFiles;
  private readonly storage: StorageProvider;
  private readonly providers: Pick<AnimationProviders, 'get'>;
  private readonly safetyCheck: SafetyCheck;
  private readonly timeLimitMs: number;
  private readonly now: () => number;
  private readonly sleep: WaitOptions['sleep'];

  constructor(parts: LoopRunnerParts) {
    this.store = parts.store;
    this.files = parts.files;
    this.storage = parts.storage;
    this.providers = parts.providers;
    this.safetyCheck = parts.safetyCheck;
    this.timeLimitMs = parts.timeLimitMs;
    this.now = parts.now ?? Date.now;
    this.sleep = parts.sleep ?? sleepUntilAborted;
  }

  /** The signal ends the waiting, never a request on its way: its answer has the id of a paid job. */
  async run(id: string, signal: AbortSignal): Promise<void> {
    const loop = await this.store.find(id);
    switch (loop?.status) {
      case 'queued':
        return this.start(loop, signal);
      case 'processing':
        return this.goOn(loop, signal);
      case 'canceled':
      case 'failed':
        return this.cleanUp(loop);
      case undefined: // deleted with its user
        return this.deleteFiles(id);
      default:
        return; // succeeded
    }
  }

  /** The retries of the queue ran out. The loop must not stay open, or its user can make no other. */
  async giveUp(id: string): Promise<void> {
    const loop = await this.store.find(id);
    if (!loop) return this.deleteFiles(id);
    if (!(await this.fail(loop, 'gave_up', { isUnused: true }, 'queued'))) {
      await this.fail(loop, 'gave_up');
    }
    const ended = await this.store.find(id);
    if (ended?.status === 'failed' || ended?.status === 'canceled') await this.cleanUp(ended);
  }

  /**
   * What a loop without a clip leaves behind: a job at the provider and files. The worker that had it may
   * have died before this, or it did not work, so a later run does it again. That does no harm.
   */
  private async cleanUp(
    loop: Animation,
    job = loop.providerJobId === null ? undefined : jobOf(loop, loop.providerJobId),
    isLastChance = false,
  ): Promise<void> {
    // Each one also when the other one fails.
    const results = await Promise.allSettled([
      job && this.cancel(loop, job, isLastChance),
      this.deleteFiles(loop.id),
    ]);
    for (const result of results) if (result.status === 'rejected') throw result.reason;
  }

  /**
   * By the id, because only the row of a loop that succeeded has the keys. Another worker can have the
   * same loop, so only when it has ended for good and without a clip: these can be its files, too.
   */
  private async deleteFiles(id: string): Promise<void> {
    const status = await this.store.statusOf(id);
    if (status === undefined || status === 'failed' || status === 'canceled') {
      await this.files.delete(id);
    }
  }

  private async start(loop: Animation, signal: AbortSignal): Promise<void> {
    // Everything that can fail for free comes before the claim.
    const provider = this.providers.get(loop.provider);
    const image = await this.photoOf(loop);
    await this.files.checkReady(signal);
    signal.throwIfAborted();
    if (!(await this.mayLeave(loop, image, signal))) return;
    signal.throwIfAborted();

    const startedAt = new Date(this.now());
    if (await this.store.claim(loop.id, startedAt)) {
      return this.make({ ...loop, startedAt }, provider, image, signal);
    }
    // Canceled, or another worker was faster. That one may die, so the job must stay in the queue.
    if ((await this.store.statusOf(loop.id)) === 'processing') {
      throw new LoopError('claimed_by_another');
    }
  }

  /**
   * Whether the photo and the prompt may go to the provider (ADR 0014). Without a lock, because it asks
   * another company. The answer is stored first, so a run after a crash does not ask again.
   */
  private async mayLeave(loop: Animation, image: Buffer, signal: AbortSignal): Promise<boolean> {
    if (loop.checkResult === 'allowed' || loop.checkResult === 'not_needed') return true;
    if (!isFalPreset(loop.preset)) {
      await this.store.saveCheck(loop.id, { checkResult: 'not_needed' });
      return true;
    }
    let verdict: SafetyVerdict;
    try {
      verdict = await this.safetyCheck.check({ image, prompt: loop.prompt }, signal);
    } catch (error) {
      // That says nothing about the check: the next run asks again.
      if (signal.aborted) throw new LoopError('check_stopped');
      this.logger.error(`Loop ${loop.id} is not checked: ${describeError(error)}`);
      const checkedAt = new Date(this.now());
      await this.refuse(loop, NOT_CHECKED, { checkResult: 'unreachable', checkedAt });
      return false;
    }
    const checkedAt = new Date(this.now());
    if (verdict.result === 'allowed') {
      await this.store.saveCheck(loop.id, { checkResult: 'allowed', checkedAt });
      return true;
    }
    const { blame, categories: checkCategories } = verdict;
    await this.refuse(loop, REFUSED[blame], { checkResult: 'refused', checkedAt, checkCategories });
    return false;
  }

  /**
   * The user can have canceled during the check. Then only its result is stored. Or another worker has
   * the loop, too, and its check let the loop through. That one may die, so the job must stay in the queue.
   */
  private async refuse(loop: Animation, reason: string, check: StoredCheck): Promise<void> {
    if (await this.store.refuse(loop.id, reason, check, new Date(this.now()))) {
      this.logger.log(`Loop ${loop.id} was not sent: ${reason}`);
      return;
    }
    await this.store.saveCheck(loop.id, check);
    const status = await this.store.statusOf(loop.id);
    if (status === 'queued' || status === 'processing') throw new LoopError('checked_by_another');
  }

  private async goOn(loop: Animation, signal: AbortSignal): Promise<void> {
    const provider = this.providers.get(loop.provider);
    if (loop.providerJobId !== null) {
      return this.follow(loop, provider, jobOf(loop, loop.providerJobId), signal);
    }
    // The worker that sent the request died before it had the answer. Nobody knows whether the
    // provider took it, so a paid one is never sent again, and its price stays reserved.
    if (!provider.canRestart) {
      await this.end(loop, 'submit_lost');
      return;
    }
    await this.make(loop, provider, await this.photoOf(loop), signal);
  }

  /** Sends the request and waits for its clip. Only after a claim, or for a free provider. */
  private async make(
    loop: Animation,
    provider: AnimationProvider,
    image: Buffer,
    signal: AbortSignal,
    isRestarted = false,
  ): Promise<void> {
    const { preset, prompt, model } = loop;
    let job: AnimationJob;
    try {
      job = await provider.submit({ image, preset, prompt, model });
    } catch (error) {
      return this.onNotSubmitted(loop, error, signal);
    }
    // First of all: if the database is gone, this is the only trace of a paid request.
    this.logger.log(`Loop ${loop.id} is at ${provider.name}: ${job.id}`);
    const status = await this.saveJob(loop, job);
    if (status === 'processing') return this.follow(loop, provider, job, signal, isRestarted);
    // Canceled, given up or deleted while the request was on its way. A worker that has given it up has
    // also completed the job of the queue, so perhaps no later run comes.
    await this.cleanUp(loop, job, true);
  }

  private async onNotSubmitted(
    loop: Animation,
    error: unknown,
    signal: AbortSignal,
  ): Promise<void> {
    if (!(error instanceof AnimationProviderError)) {
      this.logger.error(`Loop ${loop.id}: ${describeError(error)}`);
      await this.end(loop, 'submit_failed');
      return;
    }
    const { kind, reason, retryable } = error;
    if (kind !== 'refused') {
      await this.end(loop, reason);
      return;
    }
    // Surely not taken. ffmpeg also refuses when the worker is stopping. The loop may have ended during
    // the request, and then only `giveBack` changes it. It comes last, so it sees every such end.
    if (retryable || signal.aborted) {
      await this.store.release(loop.id);
      await this.store.giveBack(loop);
      throw new LoopError(reason);
    }
    await this.end(loop, reason, { isUnused: true });
    await this.store.giveBack(loop);
  }

  /** Tries until the time limit, because without the id the job is lost, and it may be a paid one. */
  private async saveJob(
    loop: Animation,
    job: AnimationJob,
  ): Promise<Animation['status'] | undefined> {
    for (;;) {
      try {
        return await this.store.saveJob(loop.id, job.id);
      } catch (error) {
        this.logger.error(`Loop ${loop.id}: job ${job.id} is not stored. ${describeError(error)}`);
        if (this.now() >= this.deadlineOf(loop)) {
          await this.cancel(loop, job, true).catch(() => undefined); // it is in the log
          throw new LoopError('job_not_stored');
        }
        await this.sleep(SAVE_AGAIN_MS);
      }
    }
  }

  private async follow(
    loop: Animation,
    provider: AnimationProvider,
    job: AnimationJob,
    signal: AbortSignal,
    isRestarted = false,
  ): Promise<void> {
    const outcome = await waitForResult(provider, job, {
      deadline: this.deadlineOf(loop),
      billWaitMs: BILL_WAIT_MS,
      askEveryMs: ASK_EVERY_MS[provider.name],
      now: this.now,
      sleep: this.sleep,
      isWanted: async () => (await this.store.statusOf(loop.id)) === 'processing',
      signal,
    });
    switch (outcome.state) {
      case 'succeeded':
        return this.finish(loop, provider, outcome.result, signal);
      case 'unwanted':
        return this.cleanUp(loop, job);
      case 'timed_out':
        // A job that has failed does not run any more.
        if (outcome.failure !== undefined) return this.end(loop, outcome.failure, outcome);
        await this.fail(loop, 'time_limit', outcome);
        return this.cleanUp(loop, job);
      case 'failed':
        if (outcome.reason !== 'job_lost' || !provider.canRestart) {
          return this.end(loop, outcome.reason, outcome);
        }
        // Once in each run, so the retries of the queue are the limit.
        if (isRestarted) throw new LoopError('job_lost');
        return this.make(loop, provider, await this.photoOf(loop), signal, true);
    }
  }

  private async finish(
    loop: Animation,
    { makesLoops: isLoop }: AnimationProvider,
    { video, billedCostUsd }: AnimationResult,
    signal: AbortSignal,
  ): Promise<void> {
    let keys: LoopFileKeys;
    try {
      keys = await this.files.save(loop, video, { isLoop }, signal);
    } catch (error) {
      // Any other error may not be the fault of the clip: the next run fetches it again, for free.
      if (!(error instanceof ClipRefusedError)) throw error;
      // The clip is paid for, and a new one would be, too. So it is not sent again.
      return this.end(loop, error.reason, { billedCostUsd });
    }
    if (await this.store.succeed(loop.id, keys, billedCostUsd, new Date(this.now()))) {
      this.logger.log(`Loop ${loop.id} is ready`);
      this.checkBill(loop, billedCostUsd);
      return;
    }
    // Canceled, failed or deleted meanwhile.
    await this.deleteFiles(loop.id);
  }

  /** Fails a loop with nothing to cancel at the provider. */
  private async end(loop: Animation, reason: string, cost?: LoopCost): Promise<void> {
    await this.fail(loop, reason, cost);
    await this.deleteFiles(loop.id);
  }

  private async fail(
    loop: Animation,
    reason: string,
    cost: LoopCost = {},
    from: 'queued' | 'processing' = 'processing',
  ): Promise<boolean> {
    if (!(await this.store.fail(loop.id, from, reason, new Date(this.now()), cost))) return false;
    this.logger.warn(`Loop ${loop.id} failed: ${reason}`);
    this.checkBill(loop, cost.billedCostUsd);
    await this.checkModel(loop.model);
    return true;
  }

  /** The highest prices are constants, so the budget is wrong when a bill is over them. */
  private checkBill({ id, model, reservedCostUsd }: Animation, billed?: number | null): void {
    if (!billed || billed <= reservedCostUsd) return;
    this.logger.warn(
      `Loop ${id} of ${model ?? 'no model'} was billed $${billed}, over its highest price of $${reservedCostUsd}: correct the prices in fal-models.ts`,
    );
  }

  /** Only a person switches to the other model (ADR 0011). Never fails: it is only a warning. */
  private async checkModel(model: string | null): Promise<void> {
    if (model === null) return;
    try {
      const failures = await this.store.countFailures(model, FAILS_OFTEN.of);
      if (failures < FAILS_OFTEN.failures) return;
      this.logger.warn(
        `${failures} of the last ${FAILS_OFTEN.of} loops of ${model} failed: ANIMATION_FAL_MODEL switches to another model`,
      );
    } catch (error) {
      this.logger.error(`The failures of ${model} are not counted: ${describeError(error)}`);
    }
  }

  /**
   * Fails when the provider does not answer. Then the queue calls `run` again, which finds the job in the
   * row. When this may be the last chance, it tries a few times: the caller knows that no run may follow,
   * or the row is gone.
   */
  private async cancel(loop: Animation, job: AnimationJob, isLastChance: boolean): Promise<void> {
    let provider: AnimationProvider;
    try {
      provider = this.providers.get(loop.provider);
    } catch (error) {
      // The setting was changed, so another try would not help.
      this.logCancelFailed(loop, error);
      return;
    }
    for (let tries = 1; ; tries += 1) {
      try {
        await provider.cancel(job);
        return;
      } catch (error) {
        this.logCancelFailed(loop, error);
        if (tries === CANCEL_TRIES || (!isLastChance && (await this.hasRow(loop.id)))) throw error;
      }
      await this.sleep(pauseAfter(tries));
    }
  }

  /** False also when the database does not answer: nobody knows whether a later run finds the row. */
  private hasRow(id: string): Promise<boolean> {
    return this.store.statusOf(id).then(
      (status) => status !== undefined,
      () => false,
    );
  }

  private logCancelFailed({ id, provider }: Animation, error: unknown): void {
    this.logger.warn(`Loop ${id} may still run at ${provider}: ${describeError(error)}`);
  }

  private photoOf({ sourceImage }: Animation): Promise<Buffer> {
    return this.storage.read(sourceImage);
  }

  private deadlineOf({ startedAt }: Animation): number {
    // The database refuses a loop in `processing` without it.
    return (startedAt?.getTime() ?? 0) + this.timeLimitMs;
  }
}

const jobOf = ({ model }: Animation, id: string): AnimationJob => ({ id, model });

/** Ends early without an error: whoever sleeps looks at the signal next. */
const sleepUntilAborted: WaitOptions['sleep'] = (ms, signal) =>
  delay(ms, undefined, { signal }).catch(() => undefined);
