import type { INestApplication } from '@nestjs/common';
import { userListSchema, userPageSchema, userProfileSchema } from '@repo/trpc/schemas';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  ALREADY_FOLLOWING,
  NOT_FOLLOWING,
  SELF_FOLLOW,
  UNKNOWN_USER,
} from '../src/users/users.service.js';
import { createApp } from './support/app.js';
import { signUp, TRUSTED_ORIGIN } from './support/auth.js';

// `users.*` through the whole app: session, validation, service, database, error format.

interface SignedInUser {
  id: string;
  cookie: string;
}

let app: INestApplication<App>;
// New users for each test.
let grace: SignedInUser;
let alan: SignedInUser;

async function createUser(name: string): Promise<SignedInUser> {
  const { response, cookie } = await signUp(app, { name });
  expect(cookie).not.toBe('');
  return { id: (response.body as { user: { id: string } }).user.id, cookie };
}

beforeAll(async () => {
  app = await createApp();
});

afterAll(async () => {
  await app.close();
});

beforeEach(async () => {
  grace = await createUser('Grace');
  alan = await createUser('Alan');
});

function change(
  procedure: 'follow' | 'unfollow' | 'updateProfile',
  body: object,
  as?: SignedInUser,
) {
  const call = request(app.getHttpServer())
    .post(`/api/trpc/users.${procedure}`)
    .set('Origin', TRUSTED_ORIGIN);
  return (as ? call.set('Cookie', as.cookie) : call).send(body);
}

function read(
  procedure: 'getFollowers' | 'getFollowing' | 'getSuggestedUsers' | 'getUserProfile',
  input: object,
  as?: SignedInUser,
) {
  const call = request(app.getHttpServer())
    .get(`/api/trpc/users.${procedure}`)
    .query({ input: JSON.stringify(input) });
  return as ? call.set('Cookie', as.cookie) : call;
}

const dataOf = (response: request.Response) =>
  (response.body as { result: { data: unknown } }).result.data;

async function names(procedure: 'getFollowers' | 'getFollowing', of: SignedInUser) {
  const response = await read(procedure, { userId: of.id }, grace);
  expect(response.status).toBe(200);
  expect(response.text).not.toContain('@example.com');
  return userPageSchema.parse(dataOf(response)).items.map(({ name }) => name);
}

function expectError(response: request.Response, status: number, code: string, message?: string) {
  expect(response.status).toBe(status);
  expect(response.type).toBe('application/json');
  expect(response.body).toMatchObject({
    error: { data: { code }, ...(message === undefined ? {} : { message }) },
  });
  expect(response.text).not.toMatch(/user_id_fk|insert into|node_modules|\/src\/|stack/);
}

describe('follows over HTTP', () => {
  it('follows, lists and unfollows', async () => {
    const followed = await change('follow', { userId: grace.id }, alan);

    expect(followed.status).toBe(200);
    expect(dataOf(followed)).toEqual({ isFollowing: true });
    expect(await names('getFollowers', grace)).toEqual(['Alan']);
    expect(await names('getFollowing', alan)).toEqual(['Grace']);
    expect(await names('getFollowing', grace)).toEqual([]);

    const unfollowed = await change('unfollow', { userId: grace.id }, alan);

    expect(unfollowed.status).toBe(200);
    expect(dataOf(unfollowed)).toEqual({ isFollowing: false });
    expect(await names('getFollowers', grace)).toEqual([]);
  });

  it('answers 401 without a session and changes nothing', async () => {
    await change('follow', { userId: grace.id }, alan);

    expectError(await change('follow', { userId: alan.id }), 401, 'UNAUTHORIZED');
    expectError(await change('unfollow', { userId: grace.id }), 401, 'UNAUTHORIZED');
    expectError(await read('getFollowers', { userId: grace.id }), 401, 'UNAUTHORIZED');
    expectError(await read('getFollowing', { userId: grace.id }), 401, 'UNAUTHORIZED');
    expectError(await read('getUserProfile', { userId: grace.id }), 401, 'UNAUTHORIZED');

    expect(await names('getFollowers', grace)).toEqual(['Alan']);
    expect(await names('getFollowers', alan)).toEqual([]);
  });

  it('refuses follows that make no sense, each with its own code', async () => {
    const nobody = { userId: 'nobody' };
    expectError(await change('follow', { userId: alan.id }, alan), 400, 'BAD_REQUEST', SELF_FOLLOW);
    expectError(await change('follow', nobody, alan), 404, 'NOT_FOUND', UNKNOWN_USER);
    expectError(await change('unfollow', nobody, alan), 404, 'NOT_FOUND', NOT_FOLLOWING);

    await change('follow', { userId: grace.id }, alan);
    const again = await change('follow', { userId: grace.id }, alan);

    expectError(again, 409, 'CONFLICT', ALREADY_FOLLOWING);
    expect(await names('getFollowing', alan)).toEqual(['Grace']);
  });

  it('follows and unfollows for the user of the session cookie, whatever else is sent', async () => {
    await change('follow', { userId: alan.id }, grace);
    const foreign = { followerId: grace.id, followingId: grace.id, currentUserId: grace.id };
    const bob = await createUser('Bob');

    expect((await change('follow', { userId: bob.id, ...foreign }, alan)).status).toBe(200);
    expectError(await change('unfollow', { userId: alan.id, ...foreign }, bob), 404, 'NOT_FOUND');

    expect(await names('getFollowers', bob)).toEqual(['Alan']);
    expect(await names('getFollowing', grace)).toEqual(['Alan']);
  });

  it.each([{}, { userId: null }, { userId: 1 }, { userId: '' }, { userId: 'a\0b' }])(
    'answers 400 for the malformed input %j',
    async (input) => {
      expectError(await change('follow', input, alan), 400, 'BAD_REQUEST');
      expectError(await change('unfollow', input, alan), 400, 'BAD_REQUEST');
      expectError(await read('getFollowers', input, alan), 400, 'BAD_REQUEST');
      expectError(await read('getFollowing', input, alan), 400, 'BAD_REQUEST');
      expectError(await read('getUserProfile', input, alan), 400, 'BAD_REQUEST');
    },
  );
});

describe('follower lists over HTTP', () => {
  it('tell the user of the session cookie whom they follow, not the user the list is about', async () => {
    const bob = await createUser('Bob');
    // Grace follows Alan and Bob, and both follow her. Bob, who reads, follows Alan too.
    await change('follow', { userId: alan.id }, grace);
    await change('follow', { userId: bob.id }, grace);
    await change('follow', { userId: grace.id }, alan);
    await change('follow', { userId: grace.id }, bob);
    await change('follow', { userId: alan.id }, bob);

    for (const procedure of ['getFollowers', 'getFollowing'] as const) {
      const response = await read(procedure, { userId: grace.id }, bob);
      const users = userPageSchema.parse(dataOf(response)).items;
      expect(Object.fromEntries(users.map((user) => [user.name, user.isFollowing]))).toEqual({
        Alan: true,
        Bob: false,
      });
    }
  });
});

describe('users.getSuggestedUsers over HTTP', () => {
  it('leaves out the user of the session cookie and whom they follow', async () => {
    const suggested = async () => {
      const response = await read('getSuggestedUsers', {}, alan);
      expect(response.status).toBe(200);
      expect(response.text).not.toContain('@example.com');
      return userListSchema.parse(dataOf(response));
    };
    // Other tests add users too, so only what must never be there is checked.
    const [first] = await suggested();
    expect(first).toMatchObject({ isFollowing: false });
    await change('follow', { userId: first?.id }, alan);

    const ids = (await suggested()).map(({ id }) => id);
    expect(ids).not.toContain(first?.id);
    expect(ids).not.toContain(alan.id);
  });
});

describe('users.getUserProfile over HTTP', () => {
  it('shows the profile to the user of the session cookie, without the email', async () => {
    await change('follow', { userId: grace.id }, alan);

    const response = await read('getUserProfile', { userId: grace.id }, alan);

    expect(response.status).toBe(200);
    expect(response.text).not.toContain('@example.com');
    expect(userProfileSchema.parse(dataOf(response))).toEqual({
      id: grace.id,
      name: 'Grace',
      image: null,
      bio: null,
      website: null,
      postCount: 0,
      followerCount: 1,
      followingCount: 0,
      isFollowing: true,
    });
  });

  it('answers 404 for a user who does not exist', async () => {
    const response = await read('getUserProfile', { userId: 'nobody' }, alan);

    expectError(response, 404, 'NOT_FOUND', UNKNOWN_USER);
  });
});

describe('users.updateProfile over HTTP', () => {
  const profileOf = async (user: SignedInUser) =>
    userProfileSchema.parse(dataOf(await read('getUserProfile', { userId: user.id }, alan)));
  const full = { name: 'Grace Hopper', bio: 'Compilers', website: 'https://grace.example' };

  it('changes what is sent, keeps the rest, and answers the profile', async () => {
    const response = await change('updateProfile', full, grace);
    expect(response.status).toBe(200);
    expect(userProfileSchema.parse(dataOf(response))).toMatchObject({ id: grace.id, ...full });

    await change('updateProfile', { bio: 'b'.repeat(150) }, grace);
    expect(await profileOf(grace)).toMatchObject({ ...full, bio: 'b'.repeat(150) });

    expect((await change('updateProfile', {}, grace)).status).toBe(200);
    await change('updateProfile', { bio: '', website: '  ' }, grace);
    expect(await profileOf(grace)).toMatchObject({ name: full.name, bio: null, website: null });
  });

  it('shows the new name wherever the user is asked for', async () => {
    await change('updateProfile', { name: ` ${'n'.repeat(100)} ` }, grace);

    const me = await request(app.getHttpServer()).get('/api/me').set('Cookie', grace.cookie);
    expect((me.body as { name: string }).name).toBe('n'.repeat(100));
  });

  it.each([
    ['a name of 101 characters', { name: 'n'.repeat(101) }],
    ['a blank name', { name: '   ' }],
    ['a bio of 151 characters', { bio: 'b'.repeat(151) }],
    ['a website that is code', { website: 'javascript:alert(1)' }],
    ['a website that is no address', { website: 'not a website' }],
  ])('refuses %s and changes nothing, not even the valid part', async (_name, wrong) => {
    await change('updateProfile', full, grace);

    const response = await change('updateProfile', { bio: 'New', name: 'New', ...wrong }, grace);

    expectError(response, 400, 'BAD_REQUEST');
    expect(await profileOf(grace)).toMatchObject(full);
  });

  it('never changes another user, nor fields that are not part of the profile', async () => {
    const before = await profileOf(alan);
    const mine = {
      bio: 'Mine',
      userId: alan.id,
      id: alan.id,
      email: 'evil@example.com',
      image: 'x',
    };

    const response = await change('updateProfile', mine, grace);

    expect(userProfileSchema.parse(dataOf(response))).toMatchObject({ id: grace.id, bio: 'Mine' });
    expect(await profileOf(alan)).toEqual(before);
    const me = await request(app.getHttpServer()).get('/api/me').set('Cookie', grace.cookie);
    expect(me.body).toMatchObject({ id: grace.id, image: null });
    expect(me.text).not.toContain('evil@example.com');
  });

  it('answers 401 without a session', async () => {
    expectError(await change('updateProfile', { bio: 'Hi' }), 401, 'UNAUTHORIZED');
  });
});
