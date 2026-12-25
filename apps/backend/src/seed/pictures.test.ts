import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { createDemoData, type Picture } from './demo-data.js';
import { drawPicture } from './pictures.js';

const { users, posts, stories } = createDemoData();

describe('drawPicture', () => {
  it.each([
    ['portrait', users[0]?.picture, 400, 400],
    ['photo', posts[0]?.picture, 1080, 1080],
    ['story', stories[0]?.picture, 1080, 1920],
  ])('draws a %s as WebP', async (_kind, picture, width, height) => {
    const file = await drawPicture(picture as Picture);

    await expect(sharp(file).metadata()).resolves.toMatchObject({ format: 'webp', width, height });
  });

  it('draws the same picture for the same number, and another one for another number', async () => {
    const picture: Picture = { key: 'a.webp', seed: 1, kind: 'photo', scene: 'sea' };
    const file = await drawPicture(picture);

    expect((await drawPicture(picture)).equals(file)).toBe(true);
    expect((await drawPicture({ ...picture, seed: 2 })).equals(file)).toBe(false);
  });
});
