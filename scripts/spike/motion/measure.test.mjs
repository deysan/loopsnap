import { describe, expect, it } from 'vitest';

import { difference, measureLoop } from './measure.mjs';

const frame = (/** @type {number} */ grey) => new Uint8Array(4).fill(grey);

describe('a loop', () => {
  it('closes when the last step is like the others', () => {
    const loop = measureLoop([0, 51, 102, 51].map(frame));
    expect(loop).toMatchObject({ seam: 20, step: 20, jump: 1, movement: 40, frames: 4 });
  });

  it('jumps when the last frame is far from the first', () => {
    expect(measureLoop([0, 51, 102, 153].map(frame)).jump).toBe(3);
  });

  it('shows that nothing moved', () => {
    expect(measureLoop([9, 9, 9].map(frame)).movement).toBe(0);
  });

  it('needs two frames', () => {
    expect(() => measureLoop([frame(1)])).toThrow(/two frames/);
  });
});

it('measures from black to white', () => {
  expect(difference(frame(0), frame(255))).toBe(100);
});
