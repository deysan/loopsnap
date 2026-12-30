import { describe, expect, it } from 'vitest';

import { CUT_PERCENT, CUT_RATIO, difference, findHardCut } from './measure-loop.js';

const frame = (grey: number) => new Uint8Array(1_000).fill(grey);
/** Frames whose steps have these sizes, in percent. They start in black. */
function framesOf(steps: number[]): Uint8Array[] {
  let total = 0;
  return [0, ...steps].map((step) => {
    total += step;
    // One grey value is 0.4 %, so a mean of 0.0004 % needs a part of the pixels.
    const value = (total / 100) * 255;
    const pixels = frame(Math.floor(value));
    return pixels.fill(Math.floor(value) + 1, 0, Math.round((value % 1) * pixels.length));
  });
}
const still = (count: number, step = 0) => Array.from({ length: count }, () => step);

it('measures from black to white', () => {
  expect(difference(frame(0), frame(255))).toBe(100);
});

describe('findHardCut', () => {
  it('finds nothing in even movement, forwards and back', () => {
    const wave = [0, 10, 20, 30, 40, 50, 40, 30, 20, 10];
    expect(findHardCut(wave.map(frame))).toBeUndefined();
  });

  it('finds nothing in a clip without movement', () => {
    expect(findHardCut(still(10).map(frame))).toBeUndefined();
  });

  it('does not look at the seam: the blend replaces it', () => {
    expect(findHardCut([0, 10, 20, 30, 40, 50, 60, 70, 80, 90].map(frame))).toBeUndefined();
  });

  it.each([1, 2, 5, 9, 10])('finds a cut after frame %i of 11', (at) => {
    const steps = still(10, 0.1).with(at - 1, 5);
    expect(findHardCut(framesOf(steps))).toBe(at);
  });

  it('finds a cut in a clip that does not move otherwise', () => {
    expect(findHardCut([0, 0, 0, 0, 200, 200, 200, 200].map(frame))).toBe(4);
  });

  it.each([1, 2, 3])('finds a wrong picture that flashes up for %i frames', (length) => {
    const cutsAt = (at: number) =>
      still(12, 0.1)
        .with(at, 5)
        .with(at + length, 5);
    for (const at of [0, 4, 11 - length]) {
      expect(findHardCut(framesOf(cutsAt(at)))).toBe(at + 1);
    }
  });

  it.each([2, 3])('finds nothing in a clip that shows every picture %i times', (times) => {
    const steps = still(20).map((_, at) => (at % times === 0 ? 2 : 0));
    expect(findHardCut(framesOf(steps))).toBeUndefined();
    expect(findHardCut(framesOf(steps.reverse()))).toBeUndefined();
  });

  it('refuses at the ratio, and not below it', () => {
    const cut = (ratio: number) => findHardCut(framesOf(still(9, 0.4).with(4, 0.4 * ratio)));
    expect(cut(CUT_RATIO + 0.1)).toBe(5);
    expect(cut(CUT_RATIO - 0.1)).toBeUndefined();
  });

  it('refuses at the size, and not below it', () => {
    const cut = (size: number) => findHardCut(framesOf(still(9).with(4, size)));
    expect(cut(CUT_PERCENT + 0.01)).toBe(5);
    expect(cut(CUT_PERCENT - 0.01)).toBeUndefined();
  });

  it('takes a good clip with high numbers, like the lake of T-B.1', () => {
    // 6 times the steps around it, but nobody sees 0.3 %.
    expect(findHardCut(framesOf(still(71, 0.05).with(31, 0.3)))).toBeUndefined();
  });
});
