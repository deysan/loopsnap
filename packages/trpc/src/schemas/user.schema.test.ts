import { describe, expect, it } from 'vitest';

import {
  BIO_MAX_LENGTH,
  editableProfileSchema,
  isAdultSchema,
  listedUserSchema,
  updateProfileInput,
  USER_NAME_MAX_LENGTH,
  userIdInput,
  userNameSchema,
  userProfileSchema,
  WEBSITE_MAX_LENGTH,
} from './user.schema.js';

describe('userNameSchema', () => {
  it('allows 100 characters, not counting the spaces around them', () => {
    expect(USER_NAME_MAX_LENGTH).toBe(100);
    expect(userNameSchema.parse(` ${'n'.repeat(100)} `)).toBe('n'.repeat(100));
    expect(userNameSchema.safeParse('n'.repeat(101)).error?.issues[0]?.message).toBe(
      'Name must be at most 100 characters',
    );
  });

  it.each([undefined, null, 1, '', '   ', 'A', 'a\0b'])('refuses the name %j', (name) => {
    expect(userNameSchema.safeParse(name).success).toBe(false);
  });

  it.each(['\u0085\u0085', '\u200b\u200b', '\u2800\u2800', '\u3164\u3164'])(
    'refuses a name that nobody can see (%j)',
    (name) => expect(userNameSchema.safeParse(name).success).toBe(false),
  );

  it.each(['Лі', '李小', 'O’Neil', '🦊🦊', 'محمد'])('accepts the name %s', (name) => {
    expect(userNameSchema.parse(name)).toBe(name);
  });
});

describe('isAdultSchema', () => {
  it('accepts only a yes', () => {
    expect(isAdultSchema.parse(true)).toBe(true);
  });

  it.each([false, undefined, null, 'true', 1])('refuses %j with one message', (answer) => {
    expect(isAdultSchema.safeParse(answer).error?.issues.map(({ message }) => message)).toEqual([
      'You must confirm that you are 18 or older to sign up',
    ]);
  });
});

describe('editableProfileSchema', () => {
  const profile = { name: 'Ada Lovelace', bio: '', website: '' };
  const accepts = (change: object) =>
    editableProfileSchema.safeParse({ ...profile, ...change }).success;

  it('allows an empty bio and website, and trims', () => {
    expect(
      editableProfileSchema.parse({
        name: ' Ada ',
        bio: ' Hi\nthere ',
        website: ' https://a.example ',
      }),
    ).toEqual({ name: 'Ada', bio: 'Hi\nthere', website: 'https://a.example' });
    expect(editableProfileSchema.parse(profile)).toEqual(profile);
  });

  it('limits the bio and the website', () => {
    expect(BIO_MAX_LENGTH).toBe(150);
    expect(accepts({ bio: 'b'.repeat(150) })).toBe(true);
    expect(accepts({ bio: 'b'.repeat(151) })).toBe(false);
    const website = 'https://a.example/'.padEnd(WEBSITE_MAX_LENGTH, 'w');
    expect(accepts({ website })).toBe(true);
    expect(accepts({ website: `${website}w` })).toBe(false);
  });

  it.each(['http://ada.example', 'https://ada.example/me?a=1#top', 'HTTPS://ADA.EXAMPLE'])(
    'accepts the website %s',
    (website) => expect(accepts({ website })).toBe(true),
  );

  it.each([
    'not a website',
    'ada.example',
    'javascript:alert(1)',
    'JavaScript:alert(1)',
    'java\nscript:alert(1)',
    'javascript://ada.example/%0aalert(1)',
    'data:text/html,<script>alert(1)</script>',
    'ftp://ada.example',
    'https://',
    'https://ada.example/\0',
  ])('refuses the website %j', (website) => {
    expect(accepts({ website })).toBe(false);
  });
});

describe('updateProfileInput', () => {
  it('takes a part of the profile, and drops anything else, such as a user id', () => {
    expect(updateProfileInput.parse({ bio: 'Hi', userId: 'u2', email: 'a@b.example' })).toEqual({
      bio: 'Hi',
    });
    expect(updateProfileInput.parse({})).toEqual({});
  });
});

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
