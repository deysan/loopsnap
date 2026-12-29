import type { AnimationPreset } from '@repo/trpc/schemas';

/**
 * Where each style is made when the real providers are on. A style never changes its place in
 * silence: who asked for moving water should not get a zoom (ADR 0011).
 */
export const PRESET_PROVIDERS = {
  subtle_motion: 'fal',
  slow_zoom: 'ffmpeg',
  parallax: 'ffmpeg',
  water_and_sky: 'fal',
  custom_prompt: 'fal',
} as const satisfies Record<AnimationPreset, 'fal' | 'ffmpeg'>;

type PresetOf<Provider> = {
  [Preset in AnimationPreset]: (typeof PRESET_PROVIDERS)[Preset] extends Provider ? Preset : never;
}[AnimationPreset];

export type FalPreset = PresetOf<'fal'>;
export type FfmpegPreset = PresetOf<'ffmpeg'>;

/** The styles that cost money and send the photo to another company. */
export function isFalPreset(preset: AnimationPreset): preset is FalPreset {
  return PRESET_PROVIDERS[preset] === 'fal';
}
