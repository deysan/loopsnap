import { describe, expect, it } from 'vitest';

import { avatarUrl } from './avatar.js';

const storage = { publicUrl: (key: string) => `/files/${key}` };

describe('avatarUrl', () => {
  it('gives the address of a stored picture', () => {
    expect(avatarUrl('a1b2.webp', storage)).toBe('/files/a1b2.webp');
  });

  it.each([
    ['no picture', null],
    ['a missing field', undefined],
    ['an empty text', ''],
    ['an address on another website', 'https://evil.example/a.png'],
    ['a path', '../a.webp'],
  ])('is null for %s', (_name, image) => {
    expect(avatarUrl(image, storage)).toBeNull();
  });
});
