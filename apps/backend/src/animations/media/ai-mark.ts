import sharp from 'sharp';

import type { Size } from '../providers/ffmpeg-recipes.js';

/** Its size in a GIF of 480 pixels, and its distance from the corner. */
const FULL = { width: 44, height: 28, margin: 10 } as const;
const FULL_GIF_WIDTH = 480;
/** Smaller than this nobody can read it. Only for extremely tall photos, whose GIF is narrow. */
const MIN_SCALE = 0.5;

/**
 * "AI", white on a dark plate, so that it can be read on every photo. Lines instead of text: the server
 * needs no font.
 */
const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 44 28">
<rect width="44" height="28" rx="7" fill="#000" fill-opacity="0.65"/>
<path d="M10 21 16 7 22 21M12.2 16.5H19.8M31 7V21" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

/** Where the mark is in a GIF: the lower right corner, at most a third of each side. */
export function markPlace(gif: Size): Size & { x: number; y: number } {
  const scale = Math.min(
    Math.max(MIN_SCALE, gif.width / FULL_GIF_WIDTH),
    gif.width / 3 / FULL.width,
    gif.height / 3 / FULL.height,
  );
  const width = Math.max(1, Math.round(FULL.width * scale));
  const height = Math.max(1, Math.round(FULL.height * scale));
  const margin = Math.round(FULL.margin * scale);
  return { width, height, x: gif.width - width - margin, y: gif.height - height - margin };
}

/** The mark as a PNG with transparent corners. */
export function drawMark({ width, height }: Size): Promise<Buffer> {
  // Drawn large and made smaller, so that its edges stay smooth.
  return sharp(Buffer.from(SVG), { density: 288 })
    .resize({ width, height, fit: 'fill' })
    .png()
    .toBuffer();
}
