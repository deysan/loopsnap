import { describe, expect, it } from 'vitest';

import {
  PHOTO_MISSING_MESSAGE,
  PHOTO_TOO_LARGE_MESSAGE,
  PHOTO_TYPE_MESSAGE,
  checkPhoto,
  createPostFormSchema,
} from './schemas';

const MAX = 5 * 1024 * 1024;

function fileOf(type: string, size = 10, name = 'file'): File {
  return new File([new Uint8Array(size)], name, { type });
}

describe('checkPhoto', () => {
  it.each(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])('accepts %s', (type) => {
    expect(checkPhoto(fileOf(type))).toBeNull();
  });

  it.each([
    ['a text file', 'text/plain'],
    ['an SVG drawing', 'image/svg+xml'],
    ['a HEIC photo', 'image/heic'],
    ['a file of unknown type', ''],
  ])('refuses %s', (_name, type) => {
    expect(checkPhoto(fileOf(type))).toBe(PHOTO_TYPE_MESSAGE);
  });

  it('accepts a photo of exactly 5 MiB and refuses one byte more', () => {
    expect(checkPhoto(fileOf('image/png', MAX))).toBeNull();
    expect(checkPhoto(fileOf('image/png', MAX + 1))).toBe(PHOTO_TOO_LARGE_MESSAGE);
  });
});

describe('createPostFormSchema', () => {
  it('passes a photo and a trimmed caption', () => {
    const photo = fileOf('image/png');
    expect(createPostFormSchema.parse({ photo, caption: '  Sunset  ' })).toEqual({
      photo,
      caption: 'Sunset',
    });
  });

  it.each([
    ['no photo', null, PHOTO_MISSING_MESSAGE],
    ['a text file', fileOf('text/plain'), PHOTO_TYPE_MESSAGE],
    ['an oversized photo', fileOf('image/png', MAX + 1), PHOTO_TOO_LARGE_MESSAGE],
  ])('refuses %s', (_name, photo, message) => {
    const result = createPostFormSchema.safeParse({ photo, caption: 'Sunset' });
    expect(result.error?.issues).toEqual([expect.objectContaining({ path: ['photo'], message })]);
  });

  it.each([
    ['an empty caption', ''],
    ['a caption of spaces', '   '],
    ['a caption over 2200 characters', 'a'.repeat(2201)],
  ])('refuses %s', (_name, caption) => {
    const result = createPostFormSchema.safeParse({ photo: fileOf('image/png'), caption });
    expect(result.error?.issues.map((issue) => issue.path)).toEqual([['caption']]);
  });
});
