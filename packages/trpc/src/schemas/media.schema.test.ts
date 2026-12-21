import {
  IMAGE_UPLOAD_MAX_BYTES,
  IMAGE_UPLOAD_TYPES,
  imageKeySchema,
  uploadedImageSchema,
} from '@repo/trpc/schemas/media';
import { describe, expect, it } from 'vitest';

describe('imageKeySchema', () => {
  it.each(['0193b6a0-7c1e-7000-8000-1a2b3c4d5e6f.webp', 'a.png', 'photo-1.jpg', 'x.gif', 'y.avif'])(
    'accepts the key %s',
    (key) => {
      expect(imageKeySchema.safeParse(key).success).toBe(true);
    },
  );

  it.each([
    ['an empty string', ''],
    ['a folder', 'posts/a.png'],
    ['a parent folder', '../secret.png'],
    ['a dot file', '.png'],
    ['a URL', 'https://evil.example/a.png'],
    ['upper case', 'Photo.PNG'],
    ['an unknown extension', 'a.svg'],
    ['no extension', 'photo'],
    ['a double extension', 'a.png.exe'],
    ['a space', 'a b.png'],
    ['a key over 64 characters before the extension', `${'a'.repeat(65)}.png`],
  ])('rejects %s', (_name, key) => {
    expect(imageKeySchema.safeParse(key).success).toBe(false);
  });
});

describe('uploadedImageSchema', () => {
  const key = '0193b6a0-7c1e-4000-8000-1a2b3c4d5e6f.webp';

  it('accepts a key with its address', () => {
    expect(uploadedImageSchema.parse({ key, url: `/api/uploads/${key}` })).toEqual({
      key,
      url: `/api/uploads/${key}`,
    });
  });

  it('rejects a key that is not a storage key, or a missing address', () => {
    expect(uploadedImageSchema.safeParse({ key: '../a.png', url: '/x' }).success).toBe(false);
    expect(uploadedImageSchema.safeParse({ key, url: '' }).success).toBe(false);
  });
});

describe('image upload limits', () => {
  it('allows files up to 5 MiB', () => {
    expect(IMAGE_UPLOAD_MAX_BYTES).toBe(5 * 1024 * 1024);
  });

  it('offers the four formats the backend accepts, and no SVG', () => {
    expect([...IMAGE_UPLOAD_TYPES].sort()).toEqual([
      'image/gif',
      'image/jpeg',
      'image/png',
      'image/webp',
    ]);
  });
});
