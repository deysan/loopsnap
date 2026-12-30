import { setTimeout as delay } from 'node:timers/promises';

import { Logger } from '@nestjs/common';

import { describeError } from '../../database/describe-error.js';
import type { StorageProvider } from '../../storage/storage.provider.js';
import type { Animation } from '../animations.schema.js';
import {
  type AnimationJob,
  type AnimationProvider,
  AnimationProviderError,
  type AnimationProviderName,
  type AnimationResult,
} from '../providers/animation.provider.js';
import type { AnimationProviders } from '../providers/animation-providers.js';
import { waitForResult, type WaitOptions } from '../providers/wait-for-result.js';
import type { LoopFiles } from './loop-files.js';
import type { LoopCost, LoopStore } from './loop-store.js';

/** Ends a run that the queue should repeat. Its message is only a short code: pg-boss stores it. */
export class LoopError extends Error {
  constructor(readonly code: string) {
    super(code);
    this.name = 'LoopError';
  }
}

const ASK_EVERY_MS: Record<AnimationProviderName, number> = { fal: 3_000, ffmpeg: 500, mock: 500 };
const SAVE_AGAIN_MS = 1_000;

/** Only for a job that no later run could find. The pauses double: 1, 2, 4 and 8 seconds. */
const CANCEL_TRIES = 5;
const CANCEL_AGAIN_MS = 1_000;

/** Warn the human when this many of the last finished loops of one model have failed. */
const FAILS_OFTEN = { failures: 3, of: 5 };

export interface LoopRunnerParts {
  store: LoopStore;
  files: LoopFiles;
  storage: StorageProvider;
  providers: Pick<AnimationProviders, 'get'>;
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
  private readonly timeLimitMs: number;
  private readonly now: () => number;
  private readonly sleep: WaitOptions['sleep'];

  constructor(parts: LoopRunnerParts) {
    this.store = parts.store;
    this.files = parts.files;
    this.storage = parts.storage;
    this.providers = parts.providers;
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
      default:
        return; // succeeded, or deleted with its user
    }
  }

  /** The retries of the queue ran out. The loop must not stay open, or its user can make no other. */
  async giveUp(id: string): Promise<void> {
    const loop = await this.store.find(id);
    if (!loop) return;
    if (!(await this.fail(loop, 'gave_up', { isUnused: true }, 'queued'))) {
      await this.fail(loop, 'gave_up');
    }
    const ended = await this.store.find(id);
    if (ended?.status === 'failed' || ended?.status === 'canceled') await this.cleanUp(ended);
  }

  /**
   * For a loop that ended without a clip. The worker that had it may have died before it could tell the
   * provider, or got no answer. A cancel too many does no harm.
   */
  private async cleanUp(loop: Animation): Promise<void> {
    if (loop.providerJobId !== null) await this.cancel(loop, jobOf(loop, loop.providerJobId));
  }

  private async start(loop: Animation, signal: AbortSignal): Promise<void> {
    // Everything that can fail for free comes before the claim.
    const provider = this.providers.get(loop.provider);
    const image = await this.photoOf(loop);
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

  private async goOn(loop: Animation, signal: AbortSignal): Promise<void> {
    const provider = this.providers.get(loop.provider);
    if (loop.providerJobId !== null) {
      return this.follow(loop, provider, jobOf(loop, loop.providerJobId), signal);
    }
    // The worker that sent the request died before it had the answer. Nobody knows whether the
    // provider took it, so a paid one is never sent again, and its price stays reserved.
    if (!provider.canRestart) {
      await this.fail(loop, 'submit_lost');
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
    // Canceled, given up or deleted while the request was on its way.
    await this.cancel(loop, job);
  }

  private async onNotSubmitted(
    loop: Animation,
    error: unknown,
    signal: AbortSignal,
  ): Promise<void> {
    if (!(error instanceof AnimationProviderError)) {
      this.logger.error(`Loop ${loop.id}: ${describeError(error)}`);
      await this.fail(loop, 'submit_failed');
      return;
    }
    const { kind, reason, retryable } = error;
    if (kind !== 'refused') {
      await this.fail(loop, reason);
      return;
    }
    // Surely not taken. ffmpeg also refuses when the worker is stopping.
    if (retryable || signal.aborted) {
      await this.store.release(loop.id);
      throw new LoopError(reason);
    }
    await this.fail(loop, reason, { isUnused: true });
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
          await this.cancel(loop, job, false).catch(() => undefined); // it is in the log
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
      askEveryMs: ASK_EVERY_MS[provider.name],
      now: this.now,
      sleep: this.sleep,
      isWanted: async () => (await this.store.statusOf(loop.id)) === 'processing',
      signal,
    });
    switch (outcome.state) {
      case 'succeeded':
        return this.finish(loop, outcome.result);
      case 'unwanted':
        return this.cancel(loop, job);
      case 'timed_out':
        await this.fail(loop, outcome.failure ?? 'time_limit', outcome);
        if (outcome.failure === undefined) await this.cancel(loop, job);
        return;
      case 'failed':
        if (outcome.reason !== 'job_lost' || !provider.canRestart) {
          await this.fail(loop, outcome.reason, outcome);
          return;
        }
        // Once in each run, so the retries of the queue are the limit.
        if (isRestarted) throw new LoopError('job_lost');
        return this.make(loop, provider, await this.photoOf(loop), signal, true);
    }
  }

  private async finish(loop: Animation, { video, billedCostUsd }: AnimationResult): Promise<void> {
    const keys = await this.files.save(loop, video);
    if (await this.store.succeed(loop.id, keys, billedCostUsd, new Date(this.now()))) {
      this.logger.log(`Loop ${loop.id} is ready`);
      this.checkBill(loop, billedCostUsd);
      return;
    }
    // Canceled meanwhile. But when another worker has finished the same loop, these are its files, too.
    if ((await this.store.statusOf(loop.id)) !== 'succeeded') await this.files.delete(loop.id);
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
   * row. Without a row, or without the job in it, this is the last chance, so it tries a few times.
   */
  private async cancel(loop: Animation, job: AnimationJob, isJobStored = true): Promise<void> {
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
        if (tries === CANCEL_TRIES || (isJobStored && (await this.hasRow(loop.id)))) throw error;
      }
      await this.sleep(CANCEL_AGAIN_MS * 2 ** (tries - 1));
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
