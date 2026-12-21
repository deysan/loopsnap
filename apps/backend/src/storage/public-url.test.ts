import { describe, expect, it } from 'vitest';

import { publicUrl } from './public-url.js';

describe('publicUrl', () => {
  it('serves a key under /uploads', () => {
    expect(publicUrl('0193b6a0-7c1e-7000-8000-1a2b3c4d5e6f.webp')).toBe(
      '/uploads/0193b6a0-7c1e-7000-8000-1a2b3c4d5e6f.webp',
    );
  });

  it('encodes characters that would change the path', () => {
    expect(publicUrl('../a b?.png')).toBe('/uploads/..%2Fa%20b%3F.png');
  });
});
