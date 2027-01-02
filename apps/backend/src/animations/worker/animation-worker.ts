import { Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import type { ConstructorOptions, Job, PgBoss } from 'pg-boss';

import type { Database } from '../../database/database.tokens.js';
import { describeError } from '../../database/describe-error.js';
import { AnimationProviderError } from '../providers/animation.provider.js';
import { REQUEST_TIMEOUT_MS } from '../providers/fal-animation.provider.js';
import { FfmpegError } from '../providers/run-ffmpeg.js';
import {
  createBoss,
  DEAD_LOOPS,
  FFMPEG_LOOPS,
  loopJobSchema,
  LOOPS,
  type QueueName,
  QUEUES,
} from '../queue/animation-queue.js';
import { LATE_CANCEL_MS, LoopError, type LoopRunner } from './loop-runner.js';

/** How many loops of a queue one worker makes at the same time. */
const AT_ONCE: Record<QueueName, number> = {
  [LOOPS]: 5,
  // It takes all cores.
  [FFMPEG_LOOPS]: 1,
  [DEAD_LOOPS]: 1,
};

/**
 * For a request on its way: its answer has the id of a paid job, which must be stored, or canceled when
 * the loop has ended meanwhile. 10 seconds more are for the photo before it and for the database.
 *
 * The host must wait 10 seconds longer than this before it kills the process: then unfinished jobs go
 * back into their queue. Fargate waits 120 seconds at most.
 */
export const STOP_TIMEOUT_MS = REQUEST_TIMEOUT_MS + LATE_CANCEL_MS + 10_000;

const OPTIONS: Partial<ConstructorOptions> = {
  // How often it looks for workers that are gone, in this and in all other processes.
  superviseIntervalSeconds: 15,
  monitorIntervalSeconds: 15,
};

/** Takes jobs out of the queues of pg-boss and gives them to the `LoopRunner`, which has the rules. */
export class AnimationWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(AnimationWorker.name);
  private readonly boss: PgBoss;
  private readonly stopping = new AbortController();

  constructor(
    db: Database,
    private readonly runner: Pick<LoopRunner, 'run' | 'giveUp'>,
    options: Partial<ConstructorOptions> = {},
  ) {
    this.boss = createBoss(db, { ...OPTIONS, ...options });
    // Without a listener the first error would end the process.
    this.boss.on('error', (error) => this.logger.error(describeError(error)));
    this.boss.on('warning', ({ message }) => this.logger.warn(message));
  }

  async onApplicationBootstrap(): Promise<void> {
    try {
      await this.start();
    } catch (error) {
      // Its timers would keep a process alive that does no work.
      await this.boss.stop({ graceful: false });
      throw error;
    }
  }

  /** Jobs that are not done go back into their queue. */
  async onModuleDestroy(): Promise<void> {
    // In this order, so that a worker does not take the next job when its waiting ends.
    const stopped = this.boss.stop({ timeout: STOP_TIMEOUT_MS });
    this.stopping.abort(new LoopError('stopped'));
    await stopped;
  }

  private async start(): Promise<void> {
    await this.boss.start();
    for (const [name, options] of Object.entries(QUEUES)) {
      await this.boss.updateQueue(name, options);
    }
    await this.work(LOOPS, (id, signal) => this.runner.run(id, signal));
    await this.work(FFMPEG_LOOPS, (id, signal) => this.runner.run(id, signal));
    await this.work(DEAD_LOOPS, (id) => this.runner.giveUp(id));
  }

  private async work(
    name: QueueName,
    handle: (id: string, signal: AbortSignal) => Promise<void>,
  ): Promise<void> {
    await this.boss.work<unknown>(name, { localConcurrency: AT_ONCE[name] }, async (jobs) => {
      // One at a time: the default batch size.
      for (const job of jobs) await this.handle(name, job, handle);
    });
  }

  private async handle(
    name: QueueName,
    { id, data, signal }: Job<unknown>,
    handle: (id: string, signal: AbortSignal) => Promise<void>,
  ): Promise<void> {
    try {
      const { animationId } = loopJobSchema.parse(data);
      // The signal of the job ends when another worker has got it.
      await handle(animationId, AbortSignal.any([signal, this.stopping.signal]));
    } catch (error) {
      const code = codeOf(error);
      const isExpected = error instanceof LoopError;
      if (isExpected) this.logger.log(`Job ${id} of ${name} is not done: ${code}`);
      else this.logger.error(`Job ${id} of ${name} failed: ${describeError(error)}`);
      // pg-boss stores the error with all its properties, and a failed query has the user's prompt.
      // So only a code, and no cause.
      throw new LoopError(code);
    }
  }
}

function codeOf(error: unknown): string {
  if (error instanceof LoopError) return error.code;
  if (error instanceof AnimationProviderError || error instanceof FfmpegError) return error.reason;
  return 'internal_error';
}
