import { ANIMATION_PRESETS } from '@repo/trpc/schemas';
import { describe, expect, it } from 'vitest';

import type { AnimationRequest } from './animation.provider.js';
import { MOCK_CLIP } from './mock-clip.js';
import {
  failsOnce,
  MOCK_FAIL_MODEL,
  MOCK_SLOW_MS,
  MockAnimationProvider,
} from './mock-animation.provider.js';
import {
  type ContractScenario,
  describeAnimationProvider,
} from './testing/animation-provider.contract.js';

const request = (prompt: string) =>
  ({
    image: Buffer.from('photo'),
    preset: 'custom_prompt',
    prompt,
    model: null,
  }) satisfies AnimationRequest;

const WORDS: Record<ContractScenario, string> = {
  works: 'my secret garden',
  fails: 'my secret garden test:fail',
  'no-result': 'my secret garden test:lost',
  runs: 'my secret garden test:hang',
};

describeAnimationProvider('MockAnimationProvider', {
  setup: (scenario) => ({
    provider: new MockAnimationProvider(),
    request: request(WORDS[scenario]),
  }),
});

describe('MockAnimationProvider', () => {
  it('is ready at once and always gives the same clip', async () => {
    const provider = new MockAnimationProvider();
    const jobs = [
      await provider.submit(request('Wind')),
      await provider.submit({ ...request('Rain'), image: Buffer.from('another photo') }),
    ];

    for (const job of jobs) {
      expect(await provider.getStatus(job)).toEqual({ state: 'completed' });
      expect((await provider.fetchResult(job)).video).toEqual(MOCK_CLIP);
    }
  });

  it('takes 10 seconds with test:slow, also after a restart', async () => {
    let time = 1_000;
    const now = () => time;
    const job = await new MockAnimationProvider(now).submit(request('Wind test:slow please'));
    const restarted = new MockAnimationProvider(now);

    time += MOCK_SLOW_MS - 1;
    expect(await restarted.getStatus(job)).toEqual({ state: 'processing' });
    await expect(restarted.fetchResult(job)).rejects.toMatchObject({ kind: 'unavailable' });
    time += 1;
    expect(await restarted.getStatus(job)).toEqual({ state: 'completed' });
  });

  it('fails with test:fail, also after a restart', async () => {
    const job = await new MockAnimationProvider().submit(request('test:fail'));

    expect(await new MockAnimationProvider().getStatus(job)).toEqual({
      state: 'failed',
      reason: 'test_fail',
    });
  });

  it('fails every job with the model for that, also after a restart', async () => {
    const job = await new MockAnimationProvider().submit({
      ...request('test:fail-once'),
      model: MOCK_FAIL_MODEL,
    });

    expect(await new MockAnimationProvider().getStatus(job)).toEqual({
      state: 'failed',
      reason: 'test_fail',
    });
  });

  it.each([
    ['test:fail-once', true],
    ['Wind test:fail-once, please', true],
    ['test:fail', false],
    ['test:fail-once-more', false],
    ['latest:fail-once', false],
  ])('knows whether %s fails once', (prompt, isTrue) => {
    expect(failsOnce(prompt)).toBe(isTrue);
  });

  it('has one short fault with test:hiccup', async () => {
    const provider = new MockAnimationProvider();
    const job = await provider.submit(request('test:hiccup'));

    await expect(provider.getStatus(job)).rejects.toMatchObject({ kind: 'unavailable' });
    expect(await provider.getStatus(job)).toEqual({ state: 'completed' });
    expect((await provider.fetchResult(job)).video).toEqual(MOCK_CLIP);
  });

  it('never ends with test:hang, also after a restart', async () => {
    let time = 0;
    const now = () => time;
    const job = await new MockAnimationProvider(now).submit(request('test:hang'));

    time += 24 * 60 * 60_000;
    expect(await new MockAnimationProvider(now).getStatus(job)).toEqual({ state: 'processing' });
  });

  it.each(['test:fail-once', 'test:failure', 'latest:fail', 'test:refuse'])(
    'does not take %s for one of its words',
    async (prompt) => {
      const provider = new MockAnimationProvider();

      const job = await provider.submit(request(prompt));

      expect(await provider.getStatus(job)).toEqual({ state: 'completed' });
    },
  );

  it.each(ANIMATION_PRESETS.filter((preset) => preset !== 'custom_prompt'))(
    'does not look for words with the style %s',
    async (preset) => {
      const provider = new MockAnimationProvider();

      const job = await provider.submit({ ...request('test:fail'), preset });

      expect(await provider.getStatus(job)).toEqual({ state: 'completed' });
    },
  );

  it.each([
    ['subtle_motion', 0.25],
    ['water_and_sky', 0.25],
    ['custom_prompt', 0.25],
    ['slow_zoom', 0],
    ['parallax', 0],
  ] as const)('bills %s with $%d', async (preset, billedCostUsd) => {
    const provider = new MockAnimationProvider();

    const job = await provider.submit({ ...request('Wind'), preset });

    expect(await provider.fetchResult(job)).toMatchObject({ billedCostUsd });
  });

  it('fails for the job of another provider', async () => {
    const job = { id: 'b1946ac9-2fa1-4c3e-9a55-0a3d9a4c7f10', model: null };

    expect(await new MockAnimationProvider().getStatus(job)).toEqual({
      state: 'failed',
      reason: 'unknown_job',
    });
  });
});

describe('the clip of the mock', () => {
  it('is small and lasts 2 to 4 seconds', () => {
    // `mvhd`, version 0: the type, 4 bytes of version and flags, two dates, the time scale, the length.
    const box = MOCK_CLIP.indexOf('mvhd');
    const seconds = MOCK_CLIP.readUInt32BE(box + 20) / MOCK_CLIP.readUInt32BE(box + 16);

    expect(MOCK_CLIP.length).toBeLessThanOrEqual(5_000);
    expect(seconds).toBeGreaterThanOrEqual(2);
    expect(seconds).toBeLessThanOrEqual(4);
  });
});
