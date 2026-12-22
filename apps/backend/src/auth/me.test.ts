import type { UserSession } from '@thallesp/nestjs-better-auth';
import { describe, expect, it } from 'vitest';

import { toMe } from './me.js';

describe('toMe', () => {
  it('keeps only id, name, email and the address of the picture', () => {
    const user = {
      id: 'u_1',
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      emailVerified: false,
      image: 'ada.webp',
      createdAt: new Date(),
      updatedAt: new Date(),
      role: 'admin',
    } satisfies UserSession['user'];

    expect(toMe(user, { publicUrl: (key) => `/files/${key}` })).toStrictEqual({
      id: 'u_1',
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      image: '/files/ada.webp',
    });
  });
});
