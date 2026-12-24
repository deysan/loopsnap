import { describe, expect, it } from 'vitest';

import { listedUserSchema, userIdInput, userProfileSchema } from './user.schema.js';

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

describe('listedUserSchema', () => {
  const user = { id: 'u1JqZ8tY', name: 'Ada Lovelace', image: null, bio: null, isFollowing: false };

  it('accepts a user with or without a picture', () => {
    expect(listedUserSchema.parse(user)).toEqual(user);
    const withPicture = { ...user, image: '/api/uploads/ada.webp' };
    expect(listedUserSchema.parse(withPicture)).toEqual(withPicture);
  });

  it('drops fields that are not public, such as the email', () => {
    expect(listedUserSchema.parse({ ...user, email: 'ada@example.com' })).toEqual(user);
  });
});

describe('userProfileSchema', () => {
  const profile = {
    id: 'u1JqZ8tY',
    name: 'Ada Lovelace',
    image: null,
    bio: 'Notes on the engine',
    website: 'https://ada.example',
    postCount: 2,
    followerCount: 1,
    followingCount: 0,
    isFollowing: true,
  };

  it('accepts a profile as the API returns it, and drops the email', () => {
    expect(userProfileSchema.parse({ ...profile, email: 'ada@example.com' })).toEqual(profile);
  });

  // `count(*)` is a bigint, which the driver hands over as a text unless the query converts it.
  it.each(['2', -1, 1.5, null])('refuses %j as a number of followers', (followerCount) => {
    expect(userProfileSchema.safeParse({ ...profile, followerCount }).success).toBe(false);
  });
});
