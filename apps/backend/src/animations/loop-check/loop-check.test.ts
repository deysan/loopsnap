import sharp from 'sharp';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AnimationJobStatus, AnimationRequest } from '../providers/animation.provider.js';
import { type LoopCheckOptions, runLoopCheck } from './loop-check.js';

const JOB = { id: 'job', model: null };
const VIDEO = Buffer.from('clip');

const provider = {
  submit: vi.fn<LoopCheckOptions['provider']['submit']>(),
  getStatus: vi.fn<LoopCheckOptions['provider']['getStatus']>(),
  fetchResult: vi.fn<LoopCheckOptions['provider']['fetchResult']>(),
  close: vi.fn<LoopCheckOptions['provider']['close']>(),
};
const make = vi.fn<LoopCheckOptions['media']['make']>();
const readPeakMemory = vi.fn<LoopCheckOptions['readPeakMemory']>();
let lines: string[];

function run(...args: string[]): Promise<void> {
  // At the start, after the clip, after the files.
  const times = [1_000, 12_640, 28_700];
  return runLoopCheck(args, {
    provider,
    media: { make },
    readPeakMemory,
    now: () => times.shift() ?? NaN,
    log: (line) => lines.push(line),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  lines = [];
  provider.submit.mockResolvedValue(JOB);
  provider.getStatus
    .mockResolvedValueOnce({ state: 'processing' })
    .mockResolvedValue({ state: 'completed' });
  provider.fetchResult.mockResolvedValue({ video: VIDEO, billedCostUsd: 0 });
  make.mockResolvedValue({ mp4: Buffer.alloc(3), gif: Buffer.alloc(4), poster: Buffer.alloc(5) });
  readPeakMemory.mockResolvedValue(389 * 1024 ** 2);
});

describe('runLoopCheck', () => {
  it('makes a loop from a large photo and prints one line with time and memory', async () => {
    await run('slow_zoom');

    const [request] = provider.submit.mock.calls[0] as [AnimationRequest];
    expect(request.preset).toBe('slow_zoom');
    expect(await sharp(request.image).metadata()).toMatchObject({ width: 1080, height: 1920 });
    expect(make.mock.calls[0]?.slice(0, 3)).toEqual([
      VIDEO,
      { width: 1080, height: 1920 },
      { isLoop: true },
    ]);
    expect(lines.map((line) => JSON.parse(line) as unknown)).toEqual([
      {
        style: 'slow_zoom',
        clipSeconds: 11.6,
        filesSeconds: 16.1,
        mp4Bytes: 3,
        gifBytes: 4,
        posterBytes: 5,
        peakMemoryMiB: 389,
      },
    ]);
    expect(provider.close).toHaveBeenCalledOnce();
  });

  it('says null where nobody counts the memory', async () => {
    readPeakMemory.mockResolvedValue(null);

    await run('parallax');

    expect(JSON.parse(lines[0] ?? '')).toMatchObject({ style: 'parallax', peakMemoryMiB: null });
  });

  it.each([[], ['subtle_motion'], ['slow_zoom', 'parallax']])(
    'refuses the arguments %j',
    async (...args) => {
      await expect(run(...args)).rejects.toThrow('usage: main.js <slow_zoom|parallax>');
      expect(provider.submit).not.toHaveBeenCalled();
    },
  );

  it('fails with the reason, prints nothing and cleans up when there is no clip', async () => {
    const failed: AnimationJobStatus = { state: 'failed', reason: 'timeout' };
    provider.getStatus.mockReset().mockResolvedValue(failed);

    await expect(run('parallax')).rejects.toThrow('no clip: timeout');

    expect(lines).toEqual([]);
    expect(provider.close).toHaveBeenCalledOnce();
  });
});
