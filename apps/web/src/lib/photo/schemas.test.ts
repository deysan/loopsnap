import { describe, expect, it } from 'vitest';

import { PHOTO_TOO_LARGE_MESSAGE, PHOTO_TYPE_MESSAGE, checkPhoto } from './schemas';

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
