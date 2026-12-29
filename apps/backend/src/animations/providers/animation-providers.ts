import type { AnimationPreset } from '@repo/trpc/schemas';
import type { OnModuleDestroy } from '@nestjs/common';

import type { Env } from '../../config/env.js';
import { isFalPreset, PRESET_PROVIDERS } from './animation-presets.js';
import type { AnimationProvider, AnimationProviderName } from './animation.provider.js';
import { FalAnimationProvider, type Fetch } from './fal-animation.provider.js';
import { FAL_MODELS } from './fal-models.js';
import { FfmpegAnimationProvider } from './ffmpeg-animation.provider.js';
import { MockAnimationProvider } from './mock-animation.provider.js';

/** What the mock reserves for a style of fal, so that tests can use up the budget (AB.17, AB.18). */
const MOCK_MAX_COST_USD = 0.27;

/** Who makes a new loop: the columns `provider`, `model` and `reserved_cost_usd`. */
export interface AnimationChoice {
  provider: AnimationProviderName;
  model: string | null;
  /** The highest price, to be set aside before the request. */
  maxCostUsd: number;
}

type Settings = Pick<Env, 'ANIMATION_PROVIDER' | 'ANIMATION_FAL_MODEL' | 'FAL_KEY'>;

/** The providers that this process has, and the choice between them. */
export class AnimationProviders implements OnModuleDestroy {
  private readonly providers: Partial<Record<AnimationProviderName, AnimationProvider>>;
  private readonly ffmpeg?: FfmpegAnimationProvider;

  constructor(
    private readonly settings: Settings,
    fetch: Fetch,
  ) {
    if (settings.ANIMATION_PROVIDER === 'mock') {
      this.providers = { mock: new MockAnimationProvider() };
      return;
    }
    // The env schema checks this, too. Without a key the first loop would fail, not the start.
    if (settings.FAL_KEY === undefined) throw new Error('FAL_KEY is required for fal');
    this.ffmpeg = new FfmpegAnimationProvider();
    this.providers = {
      ffmpeg: this.ffmpeg,
      fal: new FalAnimationProvider(settings.FAL_KEY, fetch),
    };
  }

  /** For a new loop. Its answer is stored with the loop, because the settings can change. */
  choose(preset: AnimationPreset): AnimationChoice {
    const { ANIMATION_PROVIDER: mode, ANIMATION_FAL_MODEL: model } = this.settings;
    if (mode === 'mock') {
      return {
        provider: 'mock',
        model: null,
        maxCostUsd: isFalPreset(preset) ? MOCK_MAX_COST_USD : 0,
      };
    }
    const provider = PRESET_PROVIDERS[preset];
    return provider === 'fal'
      ? { provider, model, maxCostUsd: FAL_MODELS[model].maxCostUsd }
      : { provider, model: null, maxCostUsd: 0 };
  }

  /**
   * For a stored loop: `animation.provider`.
   *
   * @throws Error when this process does not have it: the setting was changed while the loop was open.
   */
  get(name: string): AnimationProvider {
    const provider = Object.values(this.providers).find((candidate) => candidate.name === name);
    if (provider) return provider;
    throw new Error(
      `No animation provider "${name}" with ANIMATION_PROVIDER=${this.settings.ANIMATION_PROVIDER}`,
    );
  }

  async onModuleDestroy(): Promise<void> {
    await this.ffmpeg?.close();
  }
}
