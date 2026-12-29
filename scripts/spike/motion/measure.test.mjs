import { describe, expect, it } from 'vitest';

import { difference, measureLoop } from './measure.mjs';

const frame = (/** @type {number} */ grey) => new Uint8Array(4).fill(grey);

/** Grey values of a loop that goes up and comes back. */
const wave = [0, 10, 20, 30, 40, 50, 40, 30, 20, 10];

describe('a loop', () => {
  it('closes when the seam is a step like the others', () => {
    const { seam, jump, steps } = measureLoop(wave.map(frame));
    expect(seam.frame).toBe(10);
    expect(seam.ratio).toBeCloseTo(1);
    expect(jump.ratio).toBeCloseTo(1);
    expect(steps).toHaveLength(10);
  });

  it('jumps when the last frame is far from the first', () => {
    const { seam } = measureLoop([0, 10, 20, 30, 40, 50, 60, 70, 80, 90].map(frame));
    expect(seam.ratio).toBeCloseTo(9);
  });

  it('shows a cut inside the clip, although the seam is perfect', () => {
    const { seam, jump } = measureLoop([0, 10, 20, 30, 40, 50, 60, 0, 0, 0].map(frame));
    expect(seam.size).toBe(0);
    expect(jump.frame).toBe(7);
    expect(jump.ratio).toBeCloseTo(6);
  });

  it('shows a cut in a clip that starts without movement', () => {
    const { jump } = measureLoop([0, 0, 0, 0, 200, 200, 200, 200, 200, 200].map(frame));
    expect(jump.frame).toBe(4);
    expect(jump.ratio).toBeGreaterThan(100);
  });

  it('shows that nothing moved', () => {
    expect(measureLoop(wave.map(() => frame(9))).movement).toBe(0);
  });

  it('needs some frames', () => {
    expect(() => measureLoop([frame(1)])).toThrow(/eight frames/);
  });
});

it('measures from black to white', () => {
  expect(difference(frame(0), frame(255))).toBe(100);
});
