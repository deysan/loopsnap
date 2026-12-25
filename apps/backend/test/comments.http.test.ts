import type { INestApplication } from '@nestjs/common';
import { commentPageSchema, commentSchema, type Comment } from '@repo/trpc/schemas';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { UNKNOWN_COMMENT } from '../src/comments/comments.service.js';
import { DATABASE, type Database } from '../src/database/database.tokens.js';
import { post } from '../src/database/schema.js';
import { UNKNOWN_POST } from '../src/posts/posts.service.js';
import { createApp } from './support/app.js';
import { signUp, TRUSTED_ORIGIN } from './support/auth.js';

// `comments.*` through the whole app: session, validation, service, database, error format.

interface SignedInUser {
  id: string;
  cookie: string;
}

let app: INestApplication<App>;
let db: Database;
let grace: SignedInUser;
let alan: SignedInUser;
/** A new post by Grace for each test. */
let postId: string;

async function createUser(name: string): Promise<SignedInUser> {
  const { response, cookie } = await signUp(app, { name });
  expect(cookie).not.toBe('');
  return { id: (response.body as { user: { id: string } }).user.id, cookie };
}

beforeAll(async () => {
  app = await createApp();
  db = app.get<Database>(DATABASE);
  grace = await createUser('Grace');
  alan = await createUser('Alan');
});

afterAll(async () => {
  await app.close();
});

beforeEach(async () => {
  const [row] = await db
    .insert(post)
    .values({ userId: grace.id, image: 'photo.webp', caption: 'Hi' })
    .returning();
  if (!row) throw new Error('insert returned no row');
  postId = row.id;
});

function change(procedure: 'create' | 'delete', body: object, as?: SignedInUser) {
  const call = request(app.getHttpServer())
    .post(`/api/trpc/comments.${procedure}`)
    .set('Origin', TRUSTED_ORIGIN);
  return (as ? call.set('Cookie', as.cookie) : call).send(body);
}

function list(input: object, as?: SignedInUser) {
  const call = request(app.getHttpServer())
    .get('/api/trpc/comments.findByPostId')
    .query({ input: JSON.stringify(input) });
  return as ? call.set('Cookie', as.cookie) : call;
}

const dataOf = (response: request.Response) =>
  (response.body as { result: { data: unknown } }).result.data;

async function add(text: string, as: SignedInUser): Promise<Comment> {
  const response = await change('create', { postId, text }, as);
  expect(response.status).toBe(200);
  return commentSchema.parse(dataOf(response));
}

async function comments(): Promise<Comment[]> {
  const response = await list({ postId }, grace);
  expect(response.status).toBe(200);
  expect(response.text).not.toContain('@example.com');
  return commentPageSchema.parse(dataOf(response)).items;
}

function expectError(response: request.Response, status: number, code: string): void {
  expect(response.status).toBe(status);
  expect(response.type).toBe('application/json');
  expect(response.body).toMatchObject({ error: { data: { code } } });
  expect(response.text).not.toMatch(/post_id_fk|insert into|node_modules|\/src\/|stack/);
}

describe('comments over HTTP', () => {
  it('saves, lists and deletes comments', async () => {
    const first = await add(' \n First \n ', grace);
    const second = await add('Second', alan);
    expect(first).toMatchObject({ text: 'First', user: { id: grace.id, username: 'Grace' } });
    expect(await comments()).toEqual([first, second]);

    const response = await change('delete', { commentId: second.id }, alan);

    expect(response.status).toBe(200);
    expect(dataOf(response)).toEqual({ commentId: second.id, commentCount: 1 });
    expect(await comments()).toEqual([first]);
  });

  it('answers 401 without a session and changes nothing', async () => {
    const kept = await add('Kept', grace);

    expectError(await change('create', { postId, text: 'Hi' }), 401, 'UNAUTHORIZED');
    expectError(await list({ postId }), 401, 'UNAUTHORIZED');
    expectError(await change('delete', { commentId: kept.id }), 401, 'UNAUTHORIZED');

    expect(await comments()).toEqual([kept]);
  });

  it('comments for the user of the session cookie, whatever user id is sent', async () => {
    const response = await change('create', { postId, text: 'Mine', userId: alan.id }, grace);

    expect(response.status).toBe(200);
    expect(await comments()).toMatchObject([{ text: 'Mine', user: { id: grace.id } }]);
  });

  it.each([
    ['empty', ''],
    ['blank', ' \n\t '],
    ['too long', 'a'.repeat(2201)],
    ['only a next-line character', '\u0085'],
    ['with a NUL character', 'a\0b'],
    ['null', null],
    ['missing', undefined],
  ])('answers 400 for a text that is %s and saves nothing', async (_name, text) => {
    expectError(await change('create', { postId, text }, grace), 400, 'BAD_REQUEST');
    expect(await comments()).toEqual([]);
  });

  it.each([{}, { id: null }, { id: 1 }, { id: 'not-an-id' }])(
    'answers 400 for the malformed id in %j',
    async ({ id }: { id?: unknown }) => {
      expectError(await change('create', { postId: id, text: 'Hi' }, grace), 400, 'BAD_REQUEST');
      expectError(await list({ postId: id }, grace), 400, 'BAD_REQUEST');
      expectError(await change('delete', { commentId: id }, grace), 400, 'BAD_REQUEST');
    },
  );

  it('answers 404 for a comment on a post that does not exist', async () => {
    const response = await change('create', { postId: crypto.randomUUID(), text: 'Hi' }, grace);

    expectError(response, 404, 'NOT_FOUND');
    expect(response.body).toMatchObject({ error: { message: UNKNOWN_POST } });
  });

  it("answers 404 for deleting someone else's comment and keeps it", async () => {
    const byAlan = await add('Mine', alan);

    const response = await change('delete', { commentId: byAlan.id }, grace);

    expectError(response, 404, 'NOT_FOUND');
    expect(response.body).toMatchObject({ error: { message: UNKNOWN_COMMENT } });
    expect(await comments()).toEqual([byAlan]);
  });
});
