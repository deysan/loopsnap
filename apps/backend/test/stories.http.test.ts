import type { INestApplication } from '@nestjs/common';
import { storyGroupListSchema, storySchema, type StoryGroup } from '@repo/trpc/schemas';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DATABASE, type Database } from '../src/database/database.tokens.js';
import { follow, upload } from '../src/database/schema.js';
import { UNKNOWN_IMAGE } from '../src/uploads/upload-ownership.js';
import { createApp } from './support/app.js';
import { signUp, TRUSTED_ORIGIN } from './support/auth.js';

// `stories.*` through the whole app: session, validation, service, database, error format.

const DAY = 24 * 60 * 60 * 1000;

interface SignedInUser {
  id: string;
  cookie: string;
}

let app: INestApplication<App>;
let db: Database;

beforeAll(async () => {
  app = await createApp();
  db = app.get<Database>(DATABASE);
});

afterAll(async () => {
  await app.close();
});

async function createUser(name: string): Promise<SignedInUser> {
  const { response, cookie } = await signUp(app, { name });
  expect(cookie).not.toBe('');
  return { id: (response.body as { user: { id: string } }).user.id, cookie };
}

async function uploadBy({ id }: SignedInUser): Promise<string> {
  const key = `${crypto.randomUUID()}.webp`;
  await db.insert(upload).values({ key, userId: id });
  return key;
}

function create(body: object, as?: SignedInUser) {
  const call = request(app.getHttpServer())
    .post('/api/trpc/stories.create')
    .set('Origin', TRUSTED_ORIGIN);
  return (as ? call.set('Cookie', as.cookie) : call).send(body);
}

function list(as?: SignedInUser) {
  const call = request(app.getHttpServer()).get('/api/trpc/stories.getStories');
  return as ? call.set('Cookie', as.cookie) : call;
}

const dataOf = (response: request.Response) =>
  (response.body as { result: { data: unknown } }).result.data;

/** The groups of one user, as `reader` sees them. */
async function groupsOf(owner: SignedInUser, reader = owner): Promise<StoryGroup[]> {
  const response = await list(reader);
  expect(response.status).toBe(200);
  expect(response.text).not.toContain('@example.com');
  return storyGroupListSchema.parse(dataOf(response)).filter(({ userId }) => userId === owner.id);
}

function expectError(response: request.Response, status: number, code: string): void {
  expect(response.status).toBe(status);
  expect(response.type).toBe('application/json');
  expect(response.body).toMatchObject({ error: { data: { code } } });
  expect(response.text).not.toMatch(/insert into|node_modules|\/src\/|stack/);
}

describe('stories over HTTP', () => {
  it('saves a story that a follower finds', async () => {
    const grace = await createUser('Grace');
    const alan = await createUser('Alan');
    await db.insert(follow).values({ followerId: alan.id, followingId: grace.id });

    const response = await create({ image: await uploadBy(grace) }, grace);

    expect(response.status).toBe(200);
    const created = storySchema.parse(dataOf(response));
    expect(await groupsOf(grace, alan)).toEqual([
      { userId: grace.id, username: 'Grace', avatar: null, stories: [created] },
    ]);
  });

  it('answers 401 without a session and saves nothing', async () => {
    const grace = await createUser('Grace');

    expectError(await create({ image: await uploadBy(grace) }), 401, 'UNAUTHORIZED');
    expectError(await list(), 401, 'UNAUTHORIZED');

    expect(await groupsOf(grace)).toEqual([]);
  });

  it('ignores a user id and an expiry in the request', async () => {
    const grace = await createUser('Grace');
    const alan = await createUser('Alan');
    const expiresAt = new Date(Date.now() + 365 * DAY).toISOString();

    const response = await create(
      { image: await uploadBy(grace), userId: alan.id, expiresAt },
      grace,
    );

    expect(response.status).toBe(200);
    const story = storySchema.parse(dataOf(response));
    expect(Date.parse(story.expiresAt) - Date.parse(story.createdAt)).toBe(DAY);
    expect(await groupsOf(grace)).toHaveLength(1);
    expect(await groupsOf(alan)).toEqual([]);
  });

  it("answers 400 for someone else's photo and for an unknown one", async () => {
    const alan = await createUser('Alan');
    const graces = await uploadBy(await createUser('Grace'));

    for (const image of [graces, `${crypto.randomUUID()}.webp`]) {
      const response = await create({ image }, alan);
      expectError(response, 400, 'BAD_REQUEST');
      expect(response.body).toMatchObject({ error: { message: UNKNOWN_IMAGE } });
    }
    expect(await groupsOf(alan)).toEqual([]);
  });

  it('answers 400 for anything that is not a stored name', async () => {
    const alan = await createUser('Alan');

    for (const body of [
      {},
      { image: '' },
      { image: 1 },
      { image: null },
      { image: 'https://a.example/b.png' },
    ]) {
      expectError(await create(body, alan), 400, 'BAD_REQUEST');
    }
    expect(await groupsOf(alan)).toEqual([]);
  });
});
