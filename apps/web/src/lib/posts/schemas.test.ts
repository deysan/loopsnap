import { describe, expect, it } from 'vitest';

import {
  PHOTO_MISSING_MESSAGE,
  PHOTO_TOO_LARGE_MESSAGE,
  PHOTO_TYPE_MESSAGE,
} from '@/lib/photo/schemas';

import { createPostFormSchema } from './schemas';

const MAX = 5 * 1024 * 1024;

function fileOf(type: string, size = 10, name = 'file'): File {
  return new File([new Uint8Array(size)], name, { type });
}

describe('createPostFormSchema', () => {
  it('passes a photo and a trimmed caption', () => {
    const photo = fileOf('image/png');
    expect(createPostFormSchema.parse({ photo, caption: '  Sunset  ' })).toEqual({
      photo,
      caption: 'Sunset',
    });
  });

  it('passes a photo that is stored already', () => {
    const photo = { key: 'a.webp', url: '/api/uploads/a.webp' };
    expect(createPostFormSchema.parse({ photo, caption: 'Sunset' }).photo).toEqual(photo);
    const broken = { ...photo, key: '../a' };
    expect(createPostFormSchema.safeParse({ photo: broken, caption: 'Sunset' }).success).toBe(
      false,
    );
  });

  it.each([
    ['no photo', null, PHOTO_MISSING_MESSAGE],
    ['a text file', fileOf('text/plain'), PHOTO_TYPE_MESSAGE],
    ['an oversized photo', fileOf('image/png', MAX + 1), PHOTO_TOO_LARGE_MESSAGE],
  ])('refuses %s', (_name, photo, message) => {
    const result = createPostFormSchema.safeParse({ photo, caption: 'Sunset' });
    expect(result.error?.issues).toEqual([expect.objectContaining({ path: ['photo'], message })]);
  });

  it.each(['', '   '])('passes a photo with the blank caption %j as an empty one', (caption) => {
    const photo = fileOf('image/png');
    expect(createPostFormSchema.parse({ photo, caption })).toEqual({ photo, caption: '' });
  });

  it('refuses a caption over 2200 characters', () => {
    const caption = 'a'.repeat(2201);
    const result = createPostFormSchema.safeParse({ photo: fileOf('image/png'), caption });
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([['caption']]);
  });
});
