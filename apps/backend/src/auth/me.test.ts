import type { UserSession } from '@thallesp/nestjs-better-auth';
import { describe, expect, it } from 'vitest';

import { toMe } from './me.js';

describe('toMe', () => {
  it('keeps only id, name and email', () => {
    const user = {
      id: 'u_1',
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      emailVerified: false,
      image: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      role: 'admin',
    } satisfies UserSession['user'];

    expect(toMe(user)).toStrictEqual({ id: 'u_1', name: 'Ada Lovelace', email: 'ada@example.com' });
  });
});
