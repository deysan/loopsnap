import { describe, expect, it } from 'vitest';

import {
  framesRecipe,
  gifRecipe,
  gifSizes,
  mp4Recipe,
  MP4_STEPS,
  stepSize,
  usableFrames,
} from './media-recipes.js';

// What the files look like is tested with ffmpeg in test/loop-media.int.test.ts.

describe('usableFrames', () => {
  it.each([
    [59, undefined],
    [60, 60], // 2 seconds after the blend
    [72, 72],
    [73, 72], // H3
    [108, 108], // 4 seconds after it
    [109, 108],
    [500, 108],
  ])('of %i frames uses %s', (count, used) => {
    expect(usableFrames(count)).toBe(used);
  });
});

describe('sizes', () => {
  it('keeps the MP4 even when it is halved', () => {
    const sizes = MP4_STEPS.map((step) => stepSize({ width: 720, height: 1278 }, step));
    expect(sizes).toEqual([
      { width: 720, height: 1278 },
      { width: 720, height: 1278 },
      { width: 360, height: 640 },
    ]);
  });

  it('never makes the GIF larger than the MP4', () => {
    expect(gifSizes({ width: 720, height: 1280 })).toEqual([
      { width: 480, height: 853 },
      { width: 360, height: 640 },
      { width: 240, height: 427 },
    ]);
    expect(gifSizes({ width: 360, height: 640 }).map(({ width }) => width)).toEqual([360, 240]);
    expect(gifSizes({ width: 32, height: 1280 })).toEqual([{ width: 32, height: 1280 }]);
  });
});

describe('recipes', () => {
  const photo = { width: 1000, height: 1000 };
  const size = { width: 720, height: 720 };
  const [clip, out] = ['clip.mp4', 'loop.mp4'];

  it('cuts and blends only a clip that is no loop yet', () => {
    const loop = mp4Recipe({ clip, photo, size, crf: 18, out }).join(' ');
    const raw = mp4Recipe({ clip, photo, size, crf: 18, frames: 72, out }).join(' ');

    expect(loop).not.toMatch(/xfade|iw\/1000|trim/);
    expect(raw).toMatch(/iw\/1000.*trim=start_frame=60:end_frame=72.*trim=end_frame=60.*xfade/);
  });

  it('keeps sound, metadata and chapters out of the MP4', () => {
    const args = mp4Recipe({ clip, photo, size, crf: 26, out }).join(' ');
    expect(args).toMatch(/ -an -map_metadata -1 -map_chapters -1 .*-crf 26 -movflags \+faststart/);
  });

  it('reads every clip as MP4 only, whatever its bytes say', () => {
    const recipes = [
      framesRecipe({ clip, photo, out }),
      mp4Recipe({ clip, photo, size, crf: 18, out }),
      gifRecipe({ mp4: clip, mark: 'mark.png', place: { x: 1, y: 1 }, size, out }),
    ];
    for (const args of recipes) expect(args.join(' ')).toContain('-f mp4 -i clip.mp4');
  });
});
