import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { drawMark, markPlace } from './ai-mark.js';

describe('markPlace', () => {
  it.each([
    ['a full GIF', 480, 853, [44, 28, 426, 815]],
    ['a half one', 240, 427, [22, 14, 213, 408]],
    // At most a third of the height.
    ['a wide one', 480, 48, [25, 16, 449, 26]],
    // Not smaller with the width: nobody could read it.
    ['a very narrow one', 100, 1280, [22, 14, 73, 1261]],
  ])('puts the mark into the corner of %s', (_name, width, height, [w, h, x, y]) => {
    expect(markPlace({ width, height })).toEqual({ width: w, height: h, x, y });
  });
});

describe('drawMark', () => {
  it.each([
    [44, 28],
    [22, 14],
  ])('is white on a dark plate with round corners, at %i × %i', async (width, height) => {
    const { data, info } = await sharp(await drawMark({ width, height }))
      .raw()
      .toBuffer({ resolveWithObject: true });

    expect(info).toMatchObject({ width, height, channels: 4 });
    const pixels = Array.from({ length: width * height }, (_, i) => [
      ...data.subarray(4 * i, 4 * i + 4),
    ]);
    const white = pixels.filter(([red = 0, , , alpha = 0]) => red > 200 && alpha > 200);
    const plate = pixels.filter(([red = 0, , , alpha = 0]) => red < 50 && alpha > 150);
    expect(white.length / pixels.length).toBeGreaterThan(0.08);
    expect(plate.length / pixels.length).toBeGreaterThan(0.4);
    expect(pixels[0]?.[3]).toBeLessThan(100);
  });
});
