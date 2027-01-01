import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Logger } from '@nestjs/common';

import { isFalPreset } from './animation-presets.js';
import {
  type AnimationJob,
  type AnimationJobStatus,
  type AnimationProvider,
  AnimationProviderError,
  type AnimationRequest,
  type AnimationResult,
  type CancelOutcome,
  isMp4,
} from './animation.provider.js';
import { clipSize, MAX_CLIP, RECIPES, type Size } from './ffmpeg-recipes.js';
import { openPhoto } from './photo.js';
import { FfmpegError, ffmpegRunner, type RunFfmpeg } from './run-ffmpeg.js';

/**
 * Longer than this is a hanging process, not a slow one. "Parallax" takes about 7 seconds on a whole
 * machine, but 55 to 119 with half a processor, the size of the worker on Fargate (T-15.5). It stays
 * below the default of `ANIMATION_TIME_LIMIT_SECONDS`, which ends the loop as a whole.
 */
export const FFMPEG_TIMEOUT_MS = 4 * 60_000;
/** How long a finished clip can be fetched. */
export const KEEP_MS = 60 * 60_000;

interface LocalJob {
  dir: string;
  controller: AbortController;
  status: AnimationJobStatus;
  isCanceled: boolean;
  /** Settles when the process is gone and the status is final. Never rejects. */
  done: Promise<void>;
  endedAt?: number;
}

export interface FfmpegProviderOptions {
  run?: RunFfmpeg;
  /** Where each job gets a folder of its own. */
  root?: string;
  maxSize?: Size;
  now?: () => number;
  timeoutMs?: number;
}

/**
 * Makes "Slow zoom" and "Parallax" on this machine: free, and the photo stays with us.
 *
 * Its jobs live in the memory of this process. After a restart they are `failed` (`job_lost`), and
 * because they cost nothing, the caller may start them again. How many run at once is up to the caller.
 *
 * So status, result and cancel of a job must go through the process that submitted it. Any other one
 * does not know the job and answers falsely: `job_lost`, or `canceled` while ffmpeg goes on.
 */
export class FfmpegAnimationProvider implements AnimationProvider {
  readonly name = 'ffmpeg';
  readonly canRestart = true;
  readonly makesLoops = true;
  private readonly logger = new Logger(FfmpegAnimationProvider.name);
  private readonly jobs = new Map<string, LocalJob>();
  private readonly run: RunFfmpeg;
  private readonly root: string;
  private readonly maxSize: Size;
  private readonly now: () => number;
  private readonly timeoutMs: number;
  private isClosed = false;

  constructor(options: FfmpegProviderOptions = {}) {
    this.run = options.run ?? ffmpegRunner();
    this.root = options.root ?? tmpdir();
    this.maxSize = options.maxSize ?? MAX_CLIP;
    this.now = options.now ?? Date.now;
    this.timeoutMs = options.timeoutMs ?? FFMPEG_TIMEOUT_MS;
  }

  async submit({ image, preset, model }: AnimationRequest): Promise<AnimationJob> {
    if (isFalPreset(preset)) throw new AnimationProviderError('refused', 'unsupported_preset');
    await this.deleteOldJobs();

    const dir = await mkdtemp(join(this.root, 'loopsnap-ffmpeg-')).catch(() => {
      throw new AnimationProviderError('refused', 'no_folder');
    });
    const photo = join(dir, 'photo.png');
    let size: Size;
    try {
      const { picture, width, height } = await openPhoto(image);
      size = clipSize({ width, height }, this.maxSize);
      await picture
        .resize({ ...size, fit: 'cover' })
        .png()
        .toFile(photo);
    } catch {
      await this.deleteFolder(dir);
      throw new AnimationProviderError('refused', 'bad_image');
    }
    // The app may have stopped meanwhile: nobody would end this process or delete its folder.
    if (this.isClosed) {
      await this.deleteFolder(dir);
      throw new AnimationProviderError('refused', 'stopped');
    }

    const id = randomUUID();
    const job: LocalJob = {
      dir,
      controller: new AbortController(),
      status: { state: 'processing' },
      isCanceled: false,
      done: Promise.resolve(),
    };
    this.jobs.set(id, job);
    job.done = this.work(job, RECIPES[preset]({ photo, clip: clipOf(job), ...size }));
    return { id, model };
  }

  getStatus({ id }: AnimationJob): Promise<AnimationJobStatus> {
    return Promise.resolve(this.jobs.get(id)?.status ?? { state: 'failed', reason: 'job_lost' });
  }

  async fetchResult(job: AnimationJob): Promise<AnimationResult> {
    const status = await this.getStatus(job);
    if (status.state === 'failed') throw free('failed', status.reason);
    if (status.state === 'canceled') throw free('failed', 'canceled');
    const local = this.jobs.get(job.id);
    if (status.state !== 'completed' || !local) throw free('unavailable', 'not_ready');

    const video = await readFile(clipOf(local)).catch(() => undefined);
    if (!video) throw free('failed', 'no_file');
    if (!isMp4(video)) throw free('failed', 'not_a_video');
    return { video, billedCostUsd: 0 };
  }

  async cancel({ id }: AnimationJob): Promise<CancelOutcome> {
    const job = this.jobs.get(id);
    // Lost with an earlier process, so it does not run. True only in the process that submitted it.
    if (!job) return 'canceled';
    if (job.endedAt === undefined) {
      job.isCanceled = true;
      job.controller.abort();
      await job.done;
    }
    return job.status.state === 'canceled' ? 'canceled' : 'finished';
  }

  /** Stops every process and deletes every folder. For the end of the app. */
  async close(): Promise<void> {
    this.isClosed = true;
    const jobs = [...this.jobs.values()];
    this.jobs.clear();
    for (const job of jobs) job.controller.abort();
    await Promise.all(
      jobs.map(async (job) => {
        await job.done;
        await this.deleteFolder(job.dir);
      }),
    );
  }

  private async work(job: LocalJob, args: string[]): Promise<void> {
    let isTimedOut = false;
    const timer = setTimeout(() => {
      isTimedOut = true;
      job.controller.abort();
    }, this.timeoutMs);

    let status: AnimationJobStatus = { state: 'completed' };
    try {
      await this.run(args, job.controller.signal);
    } catch (error) {
      const known = error instanceof FfmpegError ? error : new FfmpegError('ffmpeg_failed');
      const reason = isTimedOut ? 'timeout' : known.reason;
      status = { state: 'failed', reason };
      if (isTimedOut || !job.controller.signal.aborted) {
        this.logger.error(`ffmpeg made no clip (${reason}): ${known.output}`);
      }
    } finally {
      clearTimeout(timer);
    }

    if (job.isCanceled) status = { state: 'canceled' };
    // Before the status is final: who sees the end must not find the folder.
    if (status.state !== 'completed') await this.deleteFolder(job.dir);
    job.status = status;
    job.endedAt = this.now();
  }

  private async deleteOldJobs(): Promise<void> {
    const limit = this.now() - KEEP_MS;
    for (const [id, job] of this.jobs) {
      if (job.endedAt === undefined || job.endedAt > limit) continue;
      this.jobs.delete(id);
      await this.deleteFolder(job.dir);
    }
  }

  private async deleteFolder(dir: string): Promise<void> {
    try {
      await rm(dir, { recursive: true, force: true });
    } catch (error) {
      this.logger.warn(
        `Cannot delete ${dir}: ${error instanceof Error ? error.message : 'unknown'}`,
      );
    }
  }
}

const clipOf = ({ dir }: Pick<LocalJob, 'dir'>) => join(dir, 'clip.mp4');

const free = (kind: 'failed' | 'unavailable', reason: string) =>
  new AnimationProviderError(kind, reason, { billedCostUsd: 0 });
