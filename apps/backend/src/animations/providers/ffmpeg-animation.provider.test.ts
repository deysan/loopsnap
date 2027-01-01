import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Logger } from '@nestjs/common';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { envSchema } from '../../config/env.js';
import type { AnimationJob } from './animation.provider.js';
import {
  FFMPEG_TIMEOUT_MS,
  FfmpegAnimationProvider,
  type FfmpegProviderOptions,
  KEEP_MS,
} from './ffmpeg-animation.provider.js';
import { MOCK_CLIP } from './mock-clip.js';
import { FfmpegError, type RunFfmpeg } from './run-ffmpeg.js';
import {
  type ContractScenario,
  describeAnimationProvider,
} from './testing/animation-provider.contract.js';

const photo = await sharp({
  create: { width: 40, height: 50, channels: 4, background: '#00000000' },
})
  .webp()
  .toBuffer();

const request = {
  image: photo,
  preset: 'slow_zoom' as const,
  prompt: 'my secret garden',
  model: null,
};

/** Runs until it is stopped, like the real one. */
const hang: RunFfmpeg = (_args, signal) =>
  new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new FfmpegError('ffmpeg_failed', 'killed')));
  });
/** The path of the clip is always the last argument. */
const succeed: RunFfmpeg = (args) => writeFile(args.at(-1) ?? '', MOCK_CLIP);
const fail: RunFfmpeg = () => Promise.reject(new FfmpegError('ffmpeg_failed', 'no such filter'));

const RUNS: Record<ContractScenario, RunFfmpeg> = {
  works: succeed,
  fails: fail,
  'no-result': () => Promise.resolve(),
  runs: hang,
};

let root: string;
let provider: FfmpegAnimationProvider;

function create(options: FfmpegProviderOptions): FfmpegAnimationProvider {
  provider = new FfmpegAnimationProvider({ root, ...options });
  return provider;
}

const ended = (job: AnimationJob) =>
  vi.waitFor(async () => {
    const status = await provider.getStatus(job);
    expect(status.state).not.toBe('processing');
    return status;
  });

const logError = vi.fn<(message: unknown) => void>();

beforeEach(async () => {
  logError.mockClear();
  root = await mkdtemp(join(tmpdir(), 'loopsnap-ffmpeg-test-'));
  vi.spyOn(Logger.prototype, 'error').mockImplementation(logError);
});

afterEach(async () => {
  await provider.close();
  await rm(root, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describeAnimationProvider('FfmpegAnimationProvider with a fake ffmpeg', {
  setup: (scenario) => ({ provider: create({ run: RUNS[scenario] }), request }),
});

describe('FfmpegAnimationProvider', () => {
  it('gives up on a hanging ffmpeg before the whole loop runs out of time', () => {
    const { ANIMATION_TIME_LIMIT_SECONDS } = envSchema.parse({
      DATABASE_URL: 'postgresql://localhost/loopsnap',
      BETTER_AUTH_SECRET: 'test-only-secret-0123456789abcdef',
      UI_URL: 'http://localhost:3000',
    });

    expect(FFMPEG_TIMEOUT_MS).toBeLessThan(ANIMATION_TIME_LIMIT_SECONDS * 1000);
  });

  it('gives ffmpeg an opaque picture in the size of the clip', async () => {
    let picture = Buffer.alloc(0);
    const run = vi.fn<RunFfmpeg>(async (args) => {
      picture = await readFile(args[args.indexOf('-i') + 1] ?? '');
    });

    await ended(await create({ run }).submit(request));

    const { data, info } = await sharp(picture).raw().toBuffer({ resolveWithObject: true });
    expect(info).toMatchObject({ width: 720, height: 900, channels: 3 });
    expect([...data.subarray(0, 3)]).toEqual([255, 255, 255]);
    expect(run.mock.calls[0]?.[0].join(' ')).toContain(':s=720x900:');
  });

  it('turns a photo upright that is only marked as turned', async () => {
    const run = vi.fn<RunFfmpeg>(succeed);
    const image = await sharp(photo).withMetadata({ orientation: 6 }).jpeg().toBuffer();

    await ended(await create({ run }).submit({ ...request, image }));

    expect(run.mock.calls[0]?.[0].join(' ')).toContain(':s=720x576:');
  });

  it('is free', async () => {
    const job = await create({ run: succeed }).submit(request);
    await ended(job);

    expect(await provider.fetchResult(job)).toEqual({ video: MOCK_CLIP, billedCostUsd: 0 });
  });

  it.each([
    ['a style of fal', { preset: 'water_and_sky' as const }, 'unsupported_preset'],
    ['bytes that are no picture', { image: Buffer.from('text') }, 'bad_image'],
  ])('refuses %s and leaves no folder', async (_name, change, reason) => {
    const run = vi.fn<RunFfmpeg>(succeed);

    const submitted = create({ run }).submit({ ...request, ...change });

    await expect(submitted).rejects.toMatchObject({ kind: 'refused', reason, retryable: false });
    expect(run).not.toHaveBeenCalled();
    expect(await readdir(root)).toEqual([]);
  });

  it('logs why ffmpeg failed, and deletes the folder', async () => {
    const job = await create({ run: fail }).submit(request);

    expect(await ended(job)).toEqual({ state: 'failed', reason: 'ffmpeg_failed' });
    expect(logError).toHaveBeenCalledWith(expect.stringContaining('no such filter'));
    expect(await readdir(root)).toEqual([]);
  });

  it('says when ffmpeg is not installed', async () => {
    const run = () => Promise.reject(new FfmpegError('ffmpeg_missing'));

    const job = await create({ run }).submit(request);

    expect(await ended(job)).toEqual({ state: 'failed', reason: 'ffmpeg_missing' });
  });

  it('stops a process that takes too long, and deletes its folder', async () => {
    const job = await create({ run: hang, timeoutMs: 20 }).submit(request);

    expect(await ended(job)).toEqual({ state: 'failed', reason: 'timeout' });
    expect(await readdir(root)).toEqual([]);
  });

  it('has stopped the process and deleted the folder when a cancel returns', async () => {
    let isStopped = false;
    const run: RunFfmpeg = (args, signal) =>
      hang(args, signal).finally(() => {
        isStopped = true;
      });
    const job = await create({ run }).submit(request);
    expect(await readdir(root)).toHaveLength(1);

    expect(await provider.cancel(job)).toBe('canceled');

    expect(isStopped).toBe(true);
    expect(await readdir(root)).toEqual([]);
    expect(logError).not.toHaveBeenCalled();
    expect(await provider.cancel(job)).toBe('canceled');
  });

  it('does not know the jobs of an earlier process', async () => {
    const job = await create({ run: succeed }).submit(request);
    await ended(job);
    await provider.close();

    create({ run: succeed });

    expect(await provider.getStatus(job)).toEqual({ state: 'failed', reason: 'job_lost' });
    await expect(provider.fetchResult(job)).rejects.toMatchObject({
      kind: 'failed',
      reason: 'job_lost',
      billedCostUsd: 0,
    });
    expect(await provider.cancel(job)).toBe('canceled');
  });

  it('keeps a finished clip for an hour', async () => {
    let time = 0;
    const old = await create({ run: succeed, now: () => time }).submit(request);
    await ended(old);

    time = KEEP_MS - 1;
    await ended(await provider.submit(request));
    expect((await provider.fetchResult(old)).video).toEqual(MOCK_CLIP);

    time = KEEP_MS;
    await ended(await provider.submit(request));
    expect(await provider.getStatus(old)).toEqual({ state: 'failed', reason: 'job_lost' });
    expect(await readdir(root)).toHaveLength(2);
  });

  it('stops everything and deletes every folder at the end of the app', async () => {
    const run = vi.fn<RunFfmpeg>().mockImplementationOnce(succeed).mockImplementation(hang);
    await ended(await create({ run }).submit(request));
    await provider.submit(request);
    expect(await readdir(root)).toHaveLength(2);
    // Still reads the photo when the app stops.
    const late = provider.submit(request);

    await Promise.all([
      provider.close(),
      expect(late).rejects.toMatchObject({ kind: 'refused', reason: 'stopped' }),
    ]);

    expect(run).toHaveBeenCalledTimes(2);
    expect(run.mock.calls[1]?.[1].aborted).toBe(true);
    expect(await readdir(root)).toEqual([]);
  });
});
