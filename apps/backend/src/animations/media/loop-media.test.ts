import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { Logger } from '@nestjs/common';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';

import { FfmpegError, type RunFfmpeg } from '../providers/run-ffmpeg.js';
import { LoopMedia, type LoopMediaOptions } from './loop-media.js';
import { MEASURE } from './measure-loop.js';
import { MAX_GIF_BYTES, MAX_MP4_BYTES } from './media-recipes.js';

const PHOTO = { width: 1080, height: 1920 };
const CLIP = Buffer.from('a clip');
const PIXELS = MEASURE.width * MEASURE.height;
const png = await sharp({ create: { width: 9, height: 16, channels: 3, background: '#369' } })
  .png()
  .toBuffer();
const never = new AbortController().signal;

let root: string;
/** Every call of "ffmpeg": the name of the file that it writes. */
let calls: string[];
let args: string[][];
let logged: MockInstance<Logger['error']>;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'loopsnap-media-test-'));
  calls = [];
  args = [];
  logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
});

afterEach(async () => {
  expect(await readdir(root)).toEqual([]);
  await rm(root, { recursive: true, force: true });
  vi.restoreAllMocks();
});

interface Sizes {
  /** Of the file in each try. The last one stays. */
  mp4?: number[];
  gif?: number[];
  frames?: number;
}

/** Writes files of a given size instead of real ones. */
function fake({ mp4 = [10], gif = [10], frames = 72 }: Sizes = {}): RunFfmpeg {
  const next = (sizes: number[]) => (sizes.length > 1 ? sizes.shift() : sizes[0]) ?? 0;
  return async (given) => {
    const out = given.at(-1) ?? '';
    const name = basename(out);
    calls.push(name);
    args.push(given);
    const file: Record<string, () => Buffer> = {
      'frames.raw': () => Buffer.alloc(frames * PIXELS),
      'loop.mp4': () => Buffer.alloc(next(mp4)),
      'loop.gif': () => Buffer.alloc(next(gif)),
      'poster.png': () => png,
    };
    await writeFile(out, file[name]?.() ?? '');
  };
}

const create = (run: RunFfmpeg, options: LoopMediaOptions = {}) =>
  new LoopMedia({ root, run, ...options });
const make = (media: LoopMedia, signal = never, isLoop = false) =>
  media.make(CLIP, PHOTO, { isLoop }, signal);
const widthOf = (given: string[] = []) => /scale=(\d+):/.exec(given.join(' '))?.[1];

describe('LoopMedia', () => {
  it('makes three files', async () => {
    const { mp4, gif, poster } = await make(create(fake({ mp4: [11], gif: [12] })));

    expect([mp4.length, gif.length]).toEqual([11, 12]);
    expect((await sharp(poster).metadata()).format).toBe('jpeg');
    expect(calls).toEqual(['frames.raw', 'loop.mp4', 'loop.gif', 'poster.png']);
  });

  it('does not measure a clip that is a loop already', async () => {
    await make(create(fake()), never, true);

    expect(calls).toEqual(['loop.mp4', 'loop.gif', 'poster.png']);
  });

  it('makes the MP4 smaller until it is under its limit', async () => {
    const { mp4 } = await make(create(fake({ mp4: [MAX_MP4_BYTES, MAX_MP4_BYTES, 7] })));

    expect(mp4).toHaveLength(7);
    const tries = args.filter((given) => given.at(-1)?.endsWith('loop.mp4'));
    expect(tries.map((given) => given[given.indexOf('-crf') + 1])).toEqual(['18', '26', '32']);
    // The GIF is made from the small one.
    expect(widthOf(args.find((given) => given.at(-1)?.endsWith('.gif')))).toBe('360');
  });

  it('makes the GIF smaller until it is under its limit', async () => {
    const { gif } = await make(create(fake({ gif: [MAX_GIF_BYTES, MAX_GIF_BYTES, 7] })));

    expect(gif).toHaveLength(7);
    const tries = args.filter((given) => given.at(-1)?.endsWith('.gif'));
    expect(tries.map(widthOf)).toEqual(['480', '360', '240']);
  });

  it.each([
    ['an MP4 that stays too big', { mp4: [MAX_MP4_BYTES] }, 'too_large'],
    ['a GIF that stays too big', { gif: [MAX_GIF_BYTES] }, 'too_large'],
    ['a short clip', { frames: 59 }, 'too_short'],
    ['a clip without a picture', { frames: 0 }, 'too_short'],
  ])('refuses %s', async (_name, sizes, reason) => {
    await expect(make(create(fake(sizes)))).rejects.toMatchObject({
      name: 'ClipRefusedError',
      reason,
    });
  });

  it('works on one clip at a time, also when the first one fails', async () => {
    const work = fake();
    const events: string[] = [];
    const run: RunFfmpeg = async (given, signal) => {
      const dir = given.at(-1)?.split(/[\\/]/).at(-2) ?? '';
      events.push(dir);
      await new Promise((resolve) => setTimeout(resolve, 5));
      if (dir === events[0] && events.length === 2) throw new FfmpegError('ffmpeg_failed');
      await work(given, signal);
    };
    const media = create(run);

    const results = await Promise.allSettled([make(media), make(media), make(media)]);

    expect(results.map(({ status }) => status)).toEqual(['rejected', 'fulfilled', 'fulfilled']);
    const [first, second, third] = [...new Set(events)];
    expect(events).toEqual([
      ...[first, first],
      ...[second, second, second, second],
      ...[third, third, third, third],
    ]);
  });

  it('gives a short code when ffmpeg fails, and its output only to the log', async () => {
    const run = () => Promise.reject(new FfmpegError('ffmpeg_missing', 'some output'));

    const error: unknown = await make(create(run)).catch((reason: unknown) => reason);

    expect(error).toMatchObject({ name: 'FfmpegError', reason: 'ffmpeg_missing', output: '' });
    expect(logged.mock.calls[0]?.[0]).toContain('some output');
  });

  it('says whether ffmpeg starts', async () => {
    const run = vi.fn<RunFfmpeg>().mockResolvedValueOnce();
    const media = create(run);

    await expect(media.checkFfmpeg(never)).resolves.toBeUndefined();
    run.mockRejectedValueOnce(new FfmpegError('ffmpeg_missing'));
    await expect(media.checkFfmpeg(never)).rejects.toMatchObject({ reason: 'ffmpeg_missing' });

    expect(run.mock.calls.map(([given]) => given)).toEqual([['-version'], ['-version']]);
  });

  /** An ffmpeg that only ends when it is stopped. */
  const hang: RunFfmpeg = (_args, signal) =>
    new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new FfmpegError('ffmpeg_failed')));
    });

  it('ends an ffmpeg that hangs', async () => {
    await expect(make(create(hang, { timeoutMs: 20 }))).rejects.toMatchObject({
      reason: 'ffmpeg_timeout',
    });
  });

  it('ends ffmpeg with the signal, and does not start the clips that wait', async () => {
    const stopping = new AbortController();
    const run = vi.fn(hang);
    const media = create(run);
    const made = Promise.allSettled([make(media, stopping.signal), make(media, stopping.signal)]);
    await vi.waitFor(() => expect(run).toHaveBeenCalled());

    stopping.abort(new Error('stopped'));

    const stopped = { status: 'rejected', reason: new Error('stopped') };
    expect(await made).toEqual([stopped, stopped]);
    expect(run).toHaveBeenCalledTimes(1);
    expect(logged).not.toHaveBeenCalled();
  });
});
