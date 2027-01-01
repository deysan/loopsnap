import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { ANIMATION_PRESETS } from '@repo/trpc/schemas';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { configModuleOptions } from '../../config/env.js';
import { isFalPreset } from './animation-presets.js';
import { AnimationProviders } from './animation-providers.js';
import { AnimationProvidersModule } from './animation-providers.module.js';
import { FfmpegAnimationProvider } from './ffmpeg-animation.provider.js';

const FAL_KEY = 'test-key-id:0123456789abcdef';
const OMNI = 'gemini-omni-flash-1.2';
const H3 = 'h3-max-turbo';

const noFetch = vi.fn<typeof fetch>();
const real = (model: typeof OMNI | typeof H3) =>
  new AnimationProviders(
    { ANIMATION_PROVIDER: 'real', ANIMATION_FAL_MODEL: model, FAL_KEY },
    noFetch,
  );
const mock = () =>
  new AnimationProviders({ ANIMATION_PROVIDER: 'mock', ANIMATION_FAL_MODEL: OMNI }, noFetch);

afterEach(() => {
  expect(noFetch).not.toHaveBeenCalled();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('isFalPreset', () => {
  it('is true for the styles that send the photo away', () => {
    expect(ANIMATION_PRESETS.filter(isFalPreset)).toEqual([
      'subtle_motion',
      'water_and_sky',
      'custom_prompt',
    ]);
  });
});

describe('AnimationProviders.choose', () => {
  it.each([
    [OMNI, 0.27],
    [H3, 0.16],
  ] as const)('lets the style decide, with %s at fal', (model, maxCostUsd) => {
    const fal = { provider: 'fal', model, maxCostUsd };
    const ffmpeg = { provider: 'ffmpeg', model: null, maxCostUsd: 0 };
    const providers = real(model);

    const choices = ANIMATION_PRESETS.map((preset) => [preset, providers.choose(preset)]);

    expect(Object.fromEntries(choices)).toEqual({
      subtle_motion: fal,
      slow_zoom: ffmpeg,
      parallax: ffmpeg,
      water_and_sky: fal,
      custom_prompt: fal,
    });
  });

  it.each(ANIMATION_PRESETS)('always takes the mock when it is on: %s', (preset) => {
    expect(mock().choose(preset)).toEqual({
      provider: 'mock',
      model: null,
      maxCostUsd: isFalPreset(preset) ? 0.27 : 0,
    });
  });
});

describe('AnimationProviders.get', () => {
  it('gives the provider of a stored loop', () => {
    expect(real(OMNI).get('fal').name).toBe('fal');
    expect(real(OMNI).get('ffmpeg').name).toBe('ffmpeg');
    expect(mock().get('mock').name).toBe('mock');
  });

  it('may start only the jobs of ffmpeg again', () => {
    const [omni, free] = [real(OMNI), mock()];

    expect(omni.get('ffmpeg').canRestart).toBe(true);
    expect(omni.get('fal').canRestart).toBe(false);
    expect(free.get('mock').canRestart).toBe(false);
  });

  it('knows that only the clips of ffmpeg are loops already', () => {
    const [omni, free] = [real(OMNI), mock()];

    expect(omni.get('ffmpeg').makesLoops).toBe(true);
    expect(omni.get('fal').makesLoops).toBe(false);
    expect(free.get('mock').makesLoops).toBe(false);
  });

  it.each([
    ['fal', mock, /"fal" with ANIMATION_PROVIDER=mock/],
    ['ffmpeg', mock, /"ffmpeg" with ANIMATION_PROVIDER=mock/],
    ['mock', () => real(OMNI), /"mock" with ANIMATION_PROVIDER=real/],
    ['toString', mock, /"toString"/],
  ])('says which setting is wrong for a loop of %s', (name, create, message) => {
    expect(() => create().get(name)).toThrow(message);
  });

  it('needs a key for fal', () => {
    const settings = { ANIMATION_PROVIDER: 'real', ANIMATION_FAL_MODEL: OMNI } as const;

    expect(() => new AnimationProviders(settings, noFetch)).toThrow(/FAL_KEY/);
  });
});

describe('AnimationProvidersModule', () => {
  const start = () =>
    Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ ...configModuleOptions, cache: false, ignoreEnvFile: true }),
        AnimationProvidersModule,
      ],
    }).compile();

  it('takes the mock without any setting', async () => {
    vi.stubEnv('ANIMATION_PROVIDER', undefined);
    const moduleRef = await start();

    expect(moduleRef.get(AnimationProviders).choose('custom_prompt').provider).toBe('mock');
    await moduleRef.close();
  });

  it('reads the settings, and stops ffmpeg with the app', async () => {
    vi.stubEnv('ANIMATION_PROVIDER', 'real');
    vi.stubEnv('ANIMATION_FAL_MODEL', H3);
    vi.stubEnv('FAL_KEY', FAL_KEY);
    vi.stubEnv('OPENAI_API_KEY', 'sk-test-0123456789_abcdef');
    const close = vi.spyOn(FfmpegAnimationProvider.prototype, 'close');

    const moduleRef = await start();
    expect(moduleRef.get(AnimationProviders).choose('custom_prompt')).toEqual({
      provider: 'fal',
      model: H3,
      maxCostUsd: 0.16,
    });
    expect(close).not.toHaveBeenCalled();

    await moduleRef.close();
    expect(close).toHaveBeenCalledOnce();
  });
});
