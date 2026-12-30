import sharp from 'sharp';
import { expect } from 'vitest';

import { difference } from '../../src/animations/media/measure-loop.js';
import type { Size } from '../../src/animations/providers/ffmpeg-recipes.js';
import { readFirstFrameAsBt709, readFrames } from './ffmpeg-container.js';

/** A photo with details everywhere, so that every movement can be seen. */
export async function drawPhoto(width: number, height: number): Promise<Buffer> {
  const dots = Array.from({ length: 60 }, (_, i) => {
    const [x, y] = [(i * 37) % 100, (i * 61) % 100];
    return `<circle cx="${x}%" cy="${y}%" r="${2 + (i % 5)}%" fill="hsl(${i * 47}, 70%, ${20 + ((i * 13) % 60)}%)"/>`;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#456"/>${dots.join('')}</svg>`;
  return sharp(Buffer.from(svg)).webp().toBuffer();
}

const QUARTERS = [
  [30, 180, 60],
  [200, 40, 40],
  [40, 70, 200],
  [230, 180, 40],
];

/** A photo of four plain colours. */
export async function drawQuarters(width: number, height: number): Promise<Buffer> {
  const rects = QUARTERS.map(
    (colour, i) =>
      `<rect x="${50 * (i % 2)}%" y="${50 * Math.floor(i / 2)}%" width="50%" height="50%" fill="rgb(${colour.join()})"/>`,
  );
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${rects.join('')}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

/** That the colours of `drawQuarters` are in the clip, `at` of the way into each quarter. */
export async function expectQuarters(
  root: string,
  clip: string,
  { width, height }: Size,
  at = 0.5,
): Promise<void> {
  const frame = await readFirstFrameAsBt709(root, clip);
  QUARTERS.forEach((colour, i) => {
    const place = (isSecond: boolean) => (isSecond ? 1 - at / 2 : at / 2);
    const x = Math.floor(width * place(i % 2 === 1));
    const y = Math.floor(height * place(i > 1));
    const start = 3 * (y * width + x);
    const seen = [...frame.subarray(start, start + 3)];
    // BT.601 would be off by more than 20 in the green.
    const off = Math.max(...colour.map((value, c) => Math.abs(value - (seen[c] ?? 0))));
    expect(off, `${colour.join()} became ${seen.join()}`).toBeLessThanOrEqual(6);
  });
}

/** That the clip moves, and that the step from its last frame to the first one is like the others. */
export async function expectLoop(root: string, clip: string, count = 72): Promise<void> {
  const frames = await readFrames(root, clip);
  expect(frames).toHaveLength(count);
  // The steps of an endless loop. The last one is the seam.
  const steps = frames.map((frame, i) => difference(frame, frames[(i + 1) % count] ?? frame));
  const around = [...steps.slice(-4, -1), ...steps.slice(0, 3)];
  // Under 0.02 % is noise of the compression.
  expect(steps.at(-1)).toBeLessThanOrEqual(2 * Math.max(0.02, ...around));

  // A still picture would close perfectly, too.
  const [first = Buffer.alloc(0)] = frames;
  expect(Math.max(...frames.map((frame) => difference(frame, first)))).toBeGreaterThan(1);
}
