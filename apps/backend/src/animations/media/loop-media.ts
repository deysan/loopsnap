import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Logger } from '@nestjs/common';
import sharp from 'sharp';

import { clipSize, MAX_CLIP, type Size } from '../providers/ffmpeg-recipes.js';
import { FfmpegError, ffmpegRunner, type RunFfmpeg } from '../providers/run-ffmpeg.js';
import { drawMark, markPlace } from './ai-mark.js';
import { findHardCut, MEASURE } from './measure-loop.js';
import {
  framesRecipe,
  gifRecipe,
  gifSizes,
  MAX_GIF_BYTES,
  MAX_MP4_BYTES,
  mp4Recipe,
  MP4_STEPS,
  posterRecipe,
  stepSize,
  usableFrames,
} from './media-recipes.js';

/** For each call of ffmpeg. They take about a second, so this is a hanging process. */
export const MEDIA_TIMEOUT_MS = 60_000;

export type RefusedReason = 'hard_cut' | 'too_short' | 'too_large';

/** The clip itself is bad, so another try with the same clip would end in the same way. */
export class ClipRefusedError extends Error {
  constructor(readonly reason: RefusedReason) {
    super(reason);
    this.name = 'ClipRefusedError';
  }
}

export interface MediaFiles {
  mp4: Buffer;
  gif: Buffer;
  poster: Buffer;
}

export interface LoopMediaOptions {
  run?: RunFfmpeg;
  /** Where each clip gets a folder of its own. */
  root?: string;
  maxSize?: Size;
  timeoutMs?: number;
}

/**
 * Makes the three files of a loop from the clip of a provider. One clip at a time, because encoding takes
 * all cores and five loops of fal can finish together.
 *
 * Fails with a `ClipRefusedError` when the clip is bad, and with an `FfmpegError` when ffmpeg did not
 * work: then the same clip can be tried again.
 */
export class LoopMedia {
  private readonly logger = new Logger(LoopMedia.name);
  private readonly run: RunFfmpeg;
  private readonly root: string;
  private readonly maxSize: Size;
  private readonly timeoutMs: number;
  /** Settles when the clips so far are done. Never rejects. */
  private last: Promise<unknown> = Promise.resolve();

  constructor(options: LoopMediaOptions = {}) {
    this.run = options.run ?? ffmpegRunner();
    this.root = options.root ?? tmpdir();
    this.maxSize = options.maxSize ?? MAX_CLIP;
    this.timeoutMs = options.timeoutMs ?? MEDIA_TIMEOUT_MS;
  }

  /** Fails with an `FfmpegError` when ffmpeg does not start. Ask before you pay for a clip. */
  checkFfmpeg(signal: AbortSignal): Promise<void> {
    return this.ffmpeg(['-version'], signal);
  }

  /**
   * @param photo The size of the upright photo: it gives the files their shape.
   * @param options `isLoop`: the clip closes and has that shape already (`makesLoops`).
   */
  make(
    clip: Buffer,
    photo: Size,
    options: { isLoop: boolean },
    signal: AbortSignal,
  ): Promise<MediaFiles> {
    const made = this.last.then(() => this.makeInFolder(clip, photo, options, signal));
    this.last = made.catch(() => undefined);
    return made;
  }

  private async makeInFolder(
    clip: Buffer,
    photo: Size,
    { isLoop }: { isLoop: boolean },
    signal: AbortSignal,
  ): Promise<MediaFiles> {
    signal.throwIfAborted();
    const dir = await mkdtemp(join(this.root, 'loopsnap-media-'));
    try {
      const source = join(dir, 'clip.mp4');
      await writeFile(source, clip);
      const frames = isLoop ? undefined : await this.check(dir, source, photo, signal);
      const { mp4, size } = await this.makeMp4(dir, source, photo, frames, signal);
      return {
        mp4: await readFile(mp4),
        gif: await this.makeGif(dir, mp4, size, signal),
        poster: await this.makePoster(dir, mp4, signal),
      };
    } finally {
      await this.deleteFolder(dir);
    }
  }

  /** How many frames of the clip to use. Before the blend, which can hide a cut. */
  private async check(dir: string, clip: string, photo: Size, signal: AbortSignal) {
    const out = join(dir, 'frames.raw');
    await this.ffmpeg(framesRecipe({ clip, photo, out }), signal);
    const pixels = await readFile(out);
    const length = MEASURE.width * MEASURE.height;
    const count = usableFrames(pixels.length / length);
    if (count === undefined) throw new ClipRefusedError('too_short');
    const frames = Array.from({ length: count }, (_, index) =>
      pixels.subarray(index * length, (index + 1) * length),
    );
    const cut = findHardCut(frames);
    if (cut !== undefined) {
      this.logger.warn(`A clip has a hard cut after frame ${cut}`);
      throw new ClipRefusedError('hard_cut');
    }
    return count;
  }

  private async makeMp4(
    dir: string,
    clip: string,
    photo: Size,
    frames: number | undefined,
    signal: AbortSignal,
  ): Promise<{ mp4: string; size: Size }> {
    const mp4 = join(dir, 'loop.mp4');
    const full = clipSize(photo, this.maxSize);
    for (const step of MP4_STEPS) {
      const size = stepSize(full, step);
      await this.ffmpeg(mp4Recipe({ clip, photo, size, crf: step.crf, frames, out: mp4 }), signal);
      if ((await stat(mp4)).size < MAX_MP4_BYTES) return { mp4, size };
    }
    throw new ClipRefusedError('too_large');
  }

  private async makeGif(
    dir: string,
    mp4: string,
    clip: Size,
    signal: AbortSignal,
  ): Promise<Buffer> {
    const out = join(dir, 'loop.gif');
    const mark = join(dir, 'mark.png');
    for (const size of gifSizes(clip)) {
      const place = markPlace(size);
      await writeFile(mark, await drawMark(place));
      await this.ffmpeg(gifRecipe({ mp4, mark, place, size, out }), signal);
      if ((await stat(out)).size < MAX_GIF_BYTES) return readFile(out);
    }
    throw new ClipRefusedError('too_large');
  }

  /** The first picture of the MP4, so that the feed does not jump when the video starts. */
  private async makePoster(dir: string, mp4: string, signal: AbortSignal): Promise<Buffer> {
    const out = join(dir, 'poster.png');
    await this.ffmpeg(posterRecipe({ mp4, out }), signal);
    return sharp(out).jpeg({ quality: 85 }).toBuffer();
  }

  private async ffmpeg(args: string[], signal: AbortSignal): Promise<void> {
    const timeout = AbortSignal.timeout(this.timeoutMs);
    try {
      await this.run(args, AbortSignal.any([signal, timeout]));
    } catch (error) {
      // Stopped by the caller, who gets the reason they gave.
      signal.throwIfAborted();
      const known = error instanceof FfmpegError ? error : new FfmpegError('ffmpeg_failed');
      const reason = timeout.aborted ? 'ffmpeg_timeout' : known.reason;
      this.logger.error(`ffmpeg did not work (${reason}): ${known.output}`);
      throw new FfmpegError(reason);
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
