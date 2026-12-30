/** The size of the pictures that `findHardCut` compares. Its limits are only right for this one. */
export const MEASURE = { width: 180, height: 320 } as const;

/**
 * A step from one frame to the next is a hard cut when it is that many times bigger than the steps
 * around it, and at least that big. Set on the clips we had (T-B.5): the one hard cut has 17.3 times and
 * 2.5 %, the good clip with the highest number has 5.6 times and 0.3 %.
 */
export const CUT_RATIO = 9;
export const CUT_PERCENT = 1;

/** Smaller steps are noise of the compression, not movement. */
const NOISE_PERCENT = 0.02;
/**
 * How many steps around one it is compared with: four on each side, or more on one side at the ends. So
 * a clip that shows every picture three times has two other steps of the same size among them.
 */
const NEIGHBOURS = 8;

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
    // Without the biggest one: a picture that flashes up makes two cuts, which would hide each other.
    const [, second = 0] = around(steps, at).sort((a, b) => b - a);
    const usual = Math.max(NOISE_PERCENT, second);
    return step >= CUT_PERCENT && step >= CUT_RATIO * usual;
  });
  return index === -1 ? undefined : index + 1;
}

function around(steps: number[], at: number): number[] {
  const last = Math.max(0, steps.length - 1 - NEIGHBOURS);
  const start = Math.min(Math.max(0, at - NEIGHBOURS / 2), last);
  return steps.slice(start, start + NEIGHBOURS + 1).filter((_, index) => start + index !== at);
}
