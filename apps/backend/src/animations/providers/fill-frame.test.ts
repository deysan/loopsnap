import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { fillFrame } from './fill-frame.js';
import { openPhoto } from './photo.js';

/** Red on the left, blue on the right, so that a moved or stretched photo shows. */
async function draw(width: number, height: number): Promise<Buffer> {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#d02020"/><rect x="50%" width="50%" height="100%" fill="#2020d0"/></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

async function fill(width: number, height: number, isWide = width > height) {
  const filled = await fillFrame(await openPhoto(await draw(width, height)), isWide);
  if (!filled) throw new Error('the photo was not filled');
  const { data, info } = await sharp(filled).raw().toBuffer({ resolveWithObject: true });
  const pixel = (x: number, y: number) => {
    const start = info.channels * (y * info.width + x);
    return [...data.subarray(start, start + 3)];
  };
  return { info, pixel };
}

const RED = [208, 32, 32];
const BLUE = [32, 32, 208];
const distance = (a: number[], b: number[]) =>
  Math.max(...a.map((value, i) => Math.abs(value - (b[i] ?? 0))));

describe('fillFrame', () => {
  it.each([
    ['square', 1000, 1000, [720, 1280], [0, 280, 720, 720]],
    ['4:5', 1080, 1350, [720, 1280], [0, 190, 720, 900]],
    ['taller than 9:16', 1000, 2000, [720, 1280], [40, 0, 640, 1280]],
    ['3:2', 1500, 1000, [1280, 720], [100, 0, 1080, 720]],
    ['extremely wide', 4000, 40, [1280, 720], [0, 344, 1280, 32]],
    ['tiny', 6, 6, [720, 1280], [0, 280, 720, 720]],
  ])('puts a %s photo in the middle', async (_name, width, height, frame, place) => {
    const { info, pixel } = await fill(width, height);
    const [left = 0, top = 0, w = 0, h = 0] = place;

    expect([info.width, info.height]).toEqual(frame);
    const middle = left + w / 2;
    // The photo is sharp up to its last pixel: its line and its corners are where they belong.
    // Not for the tiny one, whose line gets soft when it grows.
    if (width > 100) {
      expect(pixel(middle - 4, top + h / 2)).toEqual(RED);
      expect(pixel(middle + 3, top + h / 2)).toEqual(BLUE);
    }
    expect(pixel(left, top)).toEqual(RED);
    expect(pixel(left + w - 1, top + h - 1)).toEqual(BLUE);
  });

  it('goes on around the photo without a hard line, and blurred', async () => {
    const { pixel } = await fill(1000, 1000);

    for (const y of [279, 1000, 0, 1279]) {
      expect(distance(pixel(10, y), RED)).toBeLessThanOrEqual(3);
      expect(distance(pixel(709, y), BLUE)).toBeLessThanOrEqual(3);
    }
    const [red = 0, , blue = 0] = pixel(355, 100);
    expect(red).toBeGreaterThan(60);
    expect(blue).toBeGreaterThan(60);
  });

  it.each([
    [1080, 1920, false],
    [1920, 1080, true],
    [90, 160, false],
  ])('leaves a photo of %i × %i alone', async (width, height, isWide) => {
    const photo = await openPhoto(await draw(width, height));
    expect(await fillFrame(photo, isWide)).toBeUndefined();
  });
});
