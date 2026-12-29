import { describe, expect, it } from 'vitest';

import { clipSize, RECIPES } from './ffmpeg-recipes.js';
// The arguments of the recipes the human chose from: "Slow zoom" from the spike (T-B.1), "Parallax"
// from the roadmap (T-B.3). Written by that code, not by ours.
import chosen from './testing/recipes-720x1280.json' with { type: 'json' };

describe('clipSize', () => {
  it.each([
    ['tall', [1080, 1920], [720, 1280]],
    ['taller than 9:16', [1000, 2000], [640, 1280]],
    ['wide', [1920, 1080], [720, 404]],
    ['square', [2048, 2048], [720, 720]],
    ['4:5', [1080, 1350], [720, 900]],
    ['tiny', [3, 4], [720, 960]],
    ['extremely wide', [2000, 10], [720, 32]],
  ])('keeps the shape of a %s photo', (_name, [w = 0, h = 0], [width, height]) => {
    expect(clipSize({ width: w, height: h })).toEqual({ width, height });
  });

  it('is always even and never larger than the limit', () => {
    for (let height = 200; height < 3000; height += 37) {
      const size = clipSize({ width: 1001, height });
      expect([size.width % 2, size.height % 2]).toEqual([0, 0]);
      expect(size.width).toBeLessThanOrEqual(720);
      expect(size.height).toBeLessThanOrEqual(1280);
    }
  });

  it('takes a smaller limit', () => {
    expect(clipSize({ width: 1080, height: 1920 }, { width: 90, height: 160 })).toEqual({
      width: 90,
      height: 160,
    });
  });
});

/**
 * What we add to the chosen recipes, and nothing else: the colours of BT.709 and their tags (second
 * review of T-B.3). Movement, sizes, edge and blur stay as the human chose them.
 */
function withColours(args: string[]): string[] {
  const matrix = ':out_color_matrix=bt709:out_range=tv';
  const tags = ',setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709';
  return args.map((arg) =>
    arg
      .replace(/^scale=2880:-2:flags=lanczos|scale=720:1280:flags=area/, `$&${matrix}`)
      .replace('format=yuv420p', `$&${tags}`),
  );
}

describe('RECIPES', () => {
  const input = { photo: 'photo.png', clip: 'clip.mp4', width: 720, height: 1280 };

  it.each(['slow_zoom', 'parallax'] as const)('makes %s as the human chose it', (preset) => {
    expect(RECIPES[preset](input)).toEqual(withColours(chosen[preset]));
  });

  it('takes the size of the clip', () => {
    const small = { ...input, width: 90, height: 160 };

    expect(RECIPES.slow_zoom(small).join(' ')).toMatch(/scale=360:-2:.*:s=90x160:/);
    expect(RECIPES.parallax(small).join(' ')).toMatch(/\[0\]scale=180:320:.*,scale=90:160:/);
  });
});
