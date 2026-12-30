/** The size of the pictures that `findHardCut` compares. Its limits are only right for this one. */
export const MEASURE = { width: 180, height: 320 } as const;

/**
 * A step from one frame to the next is a hard cut when it is that many times bigger than the steps
 * around it, and at least that big. Set on the 28 clips we had (T-B.5): the one hard cut has 14.6 times
 * and 2.5 %, the good clip with the highest number has 5.7 times and 0.3 %.
 */
export const CUT_RATIO = 9;
export const CUT_PERCENT = 1;

/** Smaller steps are noise of the compression, not movement. */
const NOISE_PERCENT = 0.02;
const NEIGHBOURS = [-3, -2, -1, 1, 2, 3];

/** The mean difference of two grey pictures, in percent of the way from black to white. */
export function difference(a: Uint8Array, b: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += Math.abs((a[i] ?? 0) - (b[i] ?? 0));
  return (100 * sum) / (255 * a.length);
}

/**
 * The number of the frame before the first hard cut, counted from 1. The step from the last frame back
 * to the first one is not looked at: the blend replaces it.
 */
export function findHardCut(frames: Uint8Array[]): number | undefined {
  const steps = frames.slice(1).map((frame, index) => difference(frames[index] ?? frame, frame));
  const index = steps.findIndex((step, at) => {
    const around = Math.max(NOISE_PERCENT, ...NEIGHBOURS.map((by) => steps[at + by] ?? 0));
    return step >= CUT_PERCENT && step >= CUT_RATIO * around;
  });
  return index === -1 ? undefined : index + 1;
}
