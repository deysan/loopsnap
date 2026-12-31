import type { AnimationPreset } from '@repo/trpc/schemas';

export type MotionStyle = { preset: AnimationPreset; name: string; description: string };

/** The styles in the order of the dialog. */
export const MOTION_STYLES: readonly MotionStyle[] = [
  { preset: 'subtle_motion', name: 'Subtle motion', description: 'Small, natural movements' },
  { preset: 'slow_zoom', name: 'Slow zoom', description: 'The camera moves slowly closer' },
  { preset: 'parallax', name: 'Parallax', description: 'The photo floats over its background' },
  { preset: 'water_and_sky', name: 'Water and sky', description: 'Waves and clouds move' },
  { preset: 'custom_prompt', name: 'Custom prompt', description: 'Say yourself what moves' },
];

/** Always works, and the photo stays with us. */
export const FIRST_STYLE: AnimationPreset = 'slow_zoom';

const FAL_STYLES: ReadonlySet<AnimationPreset> = new Set([
  'subtle_motion',
  'water_and_sky',
  'custom_prompt',
]);

/**
 * Whether this style sends the photo to other companies, so that it needs the consent. The server
 * decides (`isFalPreset` in the backend): if the two ever differ, it asks for the consent itself.
 */
export const isFalStyle = (preset: AnimationPreset): boolean => FAL_STYLES.has(preset);
