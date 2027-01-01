import { setTimeout as sleep } from 'node:timers/promises';

import sharp from 'sharp';
import { z } from 'zod';

import type { LoopMedia } from '../media/loop-media.js';
import type { FfmpegPreset } from '../providers/animation-presets.js';
import type { FfmpegAnimationProvider } from '../providers/ffmpeg-animation.provider.js';
import type { Size } from '../providers/ffmpeg-recipes.js';

const STYLES = ['slow_zoom', 'parallax'] as const satisfies readonly FfmpegPreset[];
const styleSchema = z.enum(STYLES);

/** A photo of a phone: the largest clip that the recipes make. */
const PHOTO: Size = { width: 1080, height: 1920 };
const LOOK_EVERY_MS = 100;
const MIB = 1024 ** 2;

export interface LoopCheckOptions {
  provider: Pick<FfmpegAnimationProvider, 'submit' | 'getStatus' | 'fetchResult' | 'close'>;
  media: Pick<LoopMedia, 'make'>;
  /** The most memory that the container has used so far, in bytes, or null when nobody counts it. */
  readPeakMemory: () => Promise<number | null>;
  /** In milliseconds. */
  now: () => number;
  log: (line: string) => void;
}

/**
 * Makes one real loop with the ffmpeg of this machine, as the worker does, and prints one line of JSON
 * with the time and the memory it took. Needs no database, no network and no secret, so it runs in the
 * finished image, here and in the cloud.
 */
export async function runLoopCheck(args: string[], options: LoopCheckOptions): Promise<void> {
  const { provider, media, readPeakMemory, now, log } = options;
  const style = styleSchema.safeParse(args[0]);
  if (!style.success || args.length !== 1) {
    throw new Error(`usage: main.js <${STYLES.join('|')}>`);
  }
  const image = await drawPhoto(PHOTO);
  try {
    const startedAt = now();
    const job = await provider.submit({ image, preset: style.data, prompt: null, model: null });
    let status = await provider.getStatus(job);
    // The provider ends a hanging ffmpeg by itself.
    while (status.state === 'queued' || status.state === 'processing') {
      await sleep(LOOK_EVERY_MS);
      status = await provider.getStatus(job);
    }
    if (status.state === 'failed') throw new Error(`no clip: ${status.reason}`);
    const { video } = await provider.fetchResult(job);
    const clipAt = now();
    const files = await media.make(video, PHOTO, { isLoop: true }, new AbortController().signal);
    const filesAt = now();
    const peak = await readPeakMemory();
    log(
      JSON.stringify({
        style: style.data,
        clipSeconds: seconds(clipAt - startedAt),
        filesSeconds: seconds(filesAt - clipAt),
        mp4Bytes: files.mp4.length,
        gifBytes: files.gif.length,
        posterBytes: files.poster.length,
        peakMemoryMiB: peak === null ? null : Math.round(peak / MIB),
      }),
    );
  } finally {
    await provider.close();
  }
}

const seconds = (ms: number) => Math.round(ms / 100) / 10;

/** Details everywhere, because a plain picture would be less work for the encoder. Always the same. */
function drawPhoto({ width, height }: Size): Promise<Buffer> {
  const dots = Array.from({ length: 900 }, (_, i) => {
    const [x, y] = [(i * 7919) % width, (i * 6007) % height];
    return `<circle cx="${x}" cy="${y}" r="${6 + ((i * 13) % 40)}" fill="hsl(${(i * 47) % 360},70%,${20 + ((i * 29) % 60)}%)"/>`;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#456"/>${dots.join('')}</svg>`;
  return sharp(Buffer.from(svg)).webp().toBuffer();
}
