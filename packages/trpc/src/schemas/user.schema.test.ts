import { describe, expect, it } from 'vitest';

import { publicUserSchema, userIdInput } from './user.schema.js';

describe('userIdInput', () => {
  it('keeps the user id and drops anything else, such as a follower', () => {
    expect(userIdInput.parse({ userId: 'u1JqZ8tY', followerId: 'u2' })).toEqual({
      userId: 'u1JqZ8tY',
    });
  });

  it.each([undefined, null, 1, '', 'a\0b', 'a'.repeat(256)])('refuses the id %j', (userId) => {
    expect(userIdInput.safeParse({ userId }).success).toBe(false);
  });
});

describe('publicUserSchema', () => {
  const user = { id: 'u1JqZ8tY', name: 'Ada Lovelace', image: null };

  it('accepts a user with or without a picture', () => {
    expect(publicUserSchema.parse(user)).toEqual(user);
    const withPicture = { ...user, image: '/api/uploads/ada.webp' };
    expect(publicUserSchema.parse(withPicture)).toEqual(withPicture);
  });

  it('drops fields that are not public, such as the email', () => {
    expect(publicUserSchema.parse({ ...user, email: 'ada@example.com' })).toEqual(user);
  });
});
