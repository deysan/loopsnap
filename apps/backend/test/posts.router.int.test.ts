import type { INestApplication } from '@nestjs/common';
import { postPageSchema, postSchema, type ReportReason } from '@repo/trpc/schemas';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { AppRouterHost } from 'nestjs-trpc';
import { Pool } from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { Database } from '../src/database/database.tokens.js';
import * as schema from '../src/database/schema.js';
import {
  animation,
  follow,
  like,
  post,
  postReport,
  savedPost,
  upload,
} from '../src/database/schema.js';
import { NOT_A_LOOP, OWN_POST, UNKNOWN_POST } from '../src/posts/posts.service.js';
import type { TrpcContext } from '../src/trpc/app-context.js';
import { createApp } from './support/app.js';
import { signUp, TRUSTED_ORIGIN } from './support/auth.js';
import { createFreshDatabase, type FreshDatabase } from './support/fresh-database.js';

/**
 * The part of the router these tests call. The real router is built by `nestjs-trpc` at runtime
 * and typed `AnyRouter`; results are checked against the shared schemas instead.
 */
interface PostsCaller {
  posts: {
    create: (input: unknown) => Promise<unknown>;
    findAll: () => Promise<unknown>;
    likePost: (input: unknown) => Promise<unknown>;
  };
}

/** The code of a rejected tRPC call. */
async function codeOf(call: Promise<unknown>): Promise<string | undefined> {
  const error: unknown = await call.then(
    () => undefined,
    (thrown: unknown) => thrown,
  );
  return (error as { code?: string } | undefined)?.code;
}

// The app as it runs, on a database of its own (the feed is checked as a whole).
let database: FreshDatabase;
let app: INestApplication<App>;
let pool: Pool;
let db: Database;

beforeAll(async () => {
  database = await createFreshDatabase();
  app = await createApp(database.url);
  pool = new Pool({ connectionString: database.url });
  db = drizzle(pool, { schema });
});

afterAll(async () => {
  await app.close();
  await pool.end();
  await database.drop();
});

beforeEach(async () => {
  await db.delete(post);
});

/** A new image key recorded as uploaded by `userId`, as `POST /api/upload/image` leaves it. */
async function uploadedBy(userId: string): Promise<string> {
  const key = `${crypto.randomUUID()}.webp`;
  await db.insert(upload).values({ key, userId });
  return key;
}

interface SignedInUser {
  id: string;
  name: string;
  cookie: string;
}

/** A real account with a real session: the auth middleware looks the cookie up. */
async function createUser(name = 'Ada Lovelace'): Promise<SignedInUser> {
  const { response, cookie } = await signUp(app, { name });
  expect(cookie).not.toBe('');
  return { id: (response.body as { user: { id: string } }).user.id, name, cookie };
}

/** A caller as the procedures see a request: through every middleware, without HTTP. */
function callerFor(signedIn: SignedInUser | null): PostsCaller {
  const ctx = {
    req: { headers: signedIn ? { cookie: signedIn.cookie } : {} },
    res: {},
  } as TrpcContext;
  const router = app.get(AppRouterHost).appRouter;
  // `AnyRouter` gives a caller of unknown shape; PostsCaller names the procedures used here.
  return router.createCaller(ctx) as unknown as PostsCaller;
}

describe('posts.create through a caller', () => {
  it('stores a post for the signed-in user and returns it', async () => {
    const author = await createUser('Grace Hopper');
    const image = await uploadedBy(author.id);

    const created = postSchema.parse(
      await callerFor(author).posts.create({ image, caption: '  Sunset  ' }),
    );

    expect(created).toMatchObject({
      user: { id: author.id, name: 'Grace Hopper', image: null },
      image: `/api/uploads/${image}`,
      caption: 'Sunset',
      likes: 0,
      isLiked: false,
      isSaved: false,
      comments: 0,
    });
    const feed = postPageSchema.parse(await callerFor(author).posts.findAll());
    expect(feed.items.map((item) => item.id)).toEqual([created.id]);
  });

  it.each(['', '   ', '\u0085'])('stores the blank caption %j as an empty one', async (caption) => {
    const author = await createUser();
    const image = await uploadedBy(author.id);

    const created = postSchema.parse(await callerFor(author).posts.create({ image, caption }));

    expect(created.caption).toBe('');
    await expect(db.select({ caption: post.caption }).from(post)).resolves.toEqual([
      { caption: '' },
    ]);
    const feed = postPageSchema.parse(await callerFor(author).posts.findAll());
    expect(feed.items).toEqual([created]);
  });

  it('stores a loop with a caption of spaces as one without a caption', async () => {
    const author = await createUser();
    const now = new Date();
    const [loop] = await db
      .insert(animation)
      .values({
        ...{ userId: author.id, sourceImage: await uploadedBy(author.id) },
        ...{ preset: 'slow_zoom', provider: 'mock', reservedCostUsd: 0 },
        ...{ status: 'succeeded', startedAt: now, finishedAt: now },
        ...{ mp4Key: 'a.mp4', gifKey: 'a.gif', posterKey: 'a.webp' },
      })
      .returning({ id: animation.id });

    const created = postSchema.parse(
      await callerFor(author).posts.create({ animationId: loop?.id, caption: '   ' }),
    );

    expect(created).toMatchObject({ caption: '', animation: { video: '/api/uploads/a.mp4' } });
    const feed = postPageSchema.parse(await callerFor(author).posts.findAll());
    expect(feed.items).toEqual([created]);
  });

  it('refuses a call without a signed-in user and stores nothing', async () => {
    await expect(
      codeOf(callerFor(null).posts.create({ image: 'a.webp', caption: 'Hi' })),
    ).resolves.toBe('UNAUTHORIZED');
    await expect(db.select().from(post)).resolves.toEqual([]);
  });

  it.each([
    ['a caption with a NUL character', { image: 'a.webp', caption: 'a\0b' }],
    ['a caption over 2,200 characters', { image: 'a.webp', caption: 'a'.repeat(2201) }],
    ['no caption', { image: 'a.webp' }],
    ['an image key with a path', { image: '../secret.png', caption: 'Hi' }],
    ['an image URL', { image: 'https://evil.example/a.png', caption: 'Hi' }],
    ['no image', { caption: 'Hi' }],
  ])('refuses %s with BAD_REQUEST and stores nothing', async (_name, input) => {
    const author = await createUser();

    await expect(codeOf(callerFor(author).posts.create(input))).resolves.toBe('BAD_REQUEST');
    await expect(db.select().from(post).where(eq(post.userId, author.id))).resolves.toEqual([]);
  });

  it.each([
    ['uploaded by another user', async () => uploadedBy((await createUser('Eve')).id)],
    ['never uploaded', () => Promise.resolve(`${crypto.randomUUID()}.webp`)],
  ])('refuses an image %s with BAD_REQUEST and stores nothing', async (_name, keyOf) => {
    const author = await createUser();
    const image = await keyOf();

    await expect(
      codeOf(callerFor(author).posts.create({ image, caption: 'Not mine' })),
    ).resolves.toBe('BAD_REQUEST');
    await expect(db.select().from(post)).resolves.toEqual([]);
  });

  it('keeps markup in a caption as typed', async () => {
    const caption = '<b>Bold?</b> <i>no</i> & "quotes"';
    const author = await createUser();

    const created = postSchema.parse(
      await callerFor(author).posts.create({ image: await uploadedBy(author.id), caption }),
    );

    expect(created.caption).toBe(caption);
  });
});

describe('posts.findAll through a caller', () => {
  it('lists the posts of the reader and of a followed user, newest first', async () => {
    const ada = await createUser('Ada');
    const grace = await createUser('Grace');
    await db.insert(follow).values({ followerId: ada.id, followingId: grace.id });
    const first = postSchema.parse(
      await callerFor(ada).posts.create({ image: await uploadedBy(ada.id), caption: 'First' }),
    );
    const second = postSchema.parse(
      await callerFor(grace).posts.create({ image: await uploadedBy(grace.id), caption: 'Second' }),
    );

    const feed = postPageSchema.parse(await callerFor(ada).posts.findAll());

    expect(feed.items.map((item) => [item.id, item.user.name])).toEqual([
      [second.id, 'Grace'],
      [first.id, 'Ada'],
    ]);
  });
});

describe('posts over HTTP', () => {
  const server = () => request(app.getHttpServer());

  it('answers GET /api/trpc/posts.findAll in the tRPC format', async () => {
    const author = await createUser('Ada');
    await callerFor(author).posts.create({ image: await uploadedBy(author.id), caption: 'Hello' });

    const response = await server().get('/api/trpc/posts.findAll').set('Cookie', author.cookie);

    expect(response.status).toBe(200);
    const body = response.body as { result: { data: unknown } };
    expect(postPageSchema.parse(body.result.data).items).toMatchObject([
      { caption: 'Hello', user: { name: 'Ada' } },
    ]);
  });

  it('lists the posts of one user, and refuses an id that cannot be one', async () => {
    const ada = await createUser('Ada');
    const grace = await createUser('Grace');
    for (const user of [ada, grace]) {
      const image = await uploadedBy(user.id);
      await callerFor(user).posts.create({ image, caption: 'Hello' });
    }
    const read = (input: object) =>
      server()
        .get('/api/trpc/posts.findAll')
        .query({ input: JSON.stringify(input) })
        .set('Cookie', ada.cookie);

    const response = await read({ userId: grace.id });

    expect(response.status).toBe(200);
    const body = response.body as { result: { data: unknown } };
    expect(postPageSchema.parse(body.result.data).items.map(({ user }) => user.name)).toEqual([
      'Grace',
    ]);
    for (const userId of ['', null, 'a\0b']) expect((await read({ userId })).status).toBe(400);
  });

  it('answers posts.create without a session with 401 UNAUTHORIZED', async () => {
    const response = await server()
      .post('/api/trpc/posts.create')
      .set('Origin', TRUSTED_ORIGIN)
      .send({ image: 'a.webp', caption: 'Hi' });

    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ error: { data: { code: 'UNAUTHORIZED' } } });
    await expect(db.select().from(post)).resolves.toEqual([]);
  });

  it('creates the post for the user of the session cookie, whatever user id is sent', async () => {
    const grace = await createUser('Grace');
    const alan = await createUser('Alan');

    const response = await server()
      .post('/api/trpc/posts.create')
      .set('Origin', TRUSTED_ORIGIN)
      .set('Cookie', grace.cookie)
      .send({ image: await uploadedBy(grace.id), caption: 'Mine', userId: alan.id });

    expect(response.status).toBe(200);
    const body = response.body as { result: { data: unknown } };
    expect(postSchema.parse(body.result.data).user).toMatchObject({ id: grace.id, name: 'Grace' });
    await expect(db.select({ userId: post.userId }).from(post)).resolves.toEqual([
      { userId: grace.id },
    ]);
  });

  it('answers invalid input without a session with 401, not with hints about the input', async () => {
    const response = await server()
      .post('/api/trpc/posts.create')
      .set('Origin', TRUSTED_ORIGIN)
      .send({ image: '../../etc/passwd', caption: '' });

    expect(response.status).toBe(401);
  });

  it('answers invalid input with 400 BAD_REQUEST and no internals', async () => {
    const { cookie } = await createUser();
    const response = await server()
      .post('/api/trpc/posts.create')
      .set('Origin', TRUSTED_ORIGIN)
      .set('Cookie', cookie)
      .send({ image: '../../etc/passwd', caption: '' });

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ error: { data: { code: 'BAD_REQUEST' } } });
    expect(response.text).not.toMatch(/node_modules|\/src\/|\.ts\b|at \w+ \(/);
  });
});

describe('posts.likePost over HTTP', () => {
  const send = (body: object, cookie?: string) => {
    const call = request(app.getHttpServer())
      .post('/api/trpc/posts.likePost')
      .set('Origin', TRUSTED_ORIGIN);
    return (cookie === undefined ? call : call.set('Cookie', cookie)).send(body);
  };

  async function postBy(author: SignedInUser): Promise<string> {
    const image = await uploadedBy(author.id);
    return postSchema.parse(await callerFor(author).posts.create({ image, caption: 'Hi' })).id;
  }

  it('likes for the user of the session cookie, whatever user id is sent', async () => {
    const grace = await createUser('Grace');
    const alan = await createUser('Alan');
    const postId = await postBy(grace);

    const response = await send({ postId, userId: alan.id }, grace.cookie);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ result: { data: { isLiked: true } } });
    await expect(db.select({ userId: like.userId }).from(like)).resolves.toEqual([
      { userId: grace.id },
    ]);
    await db.insert(follow).values({ followerId: alan.id, followingId: grace.id });
    const read = async (user: SignedInUser) =>
      postPageSchema.parse(await callerFor(user).posts.findAll()).items;
    await expect(read(grace)).resolves.toMatchObject([{ likes: 1, isLiked: true }]);
    await expect(read(alan)).resolves.toMatchObject([{ likes: 1, isLiked: false }]);
  });

  it('answers 401 without a session and stores nothing', async () => {
    const postId = await postBy(await createUser());

    const response = await send({ postId });

    expect(response.status).toBe(401);
    expect(response.body).toMatchObject({ error: { data: { code: 'UNAUTHORIZED' } } });
    await expect(db.select().from(like)).resolves.toEqual([]);
  });

  it('answers 404 for a post that does not exist, without internals', async () => {
    const { cookie } = await createUser();

    const response = await send({ postId: crypto.randomUUID() }, cookie);

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({
      error: { message: UNKNOWN_POST, data: { code: 'NOT_FOUND' } },
    });
    expect(response.text).not.toMatch(/like_post_id|insert into|node_modules/);
  });

  it.each([{}, { postId: null }, { postId: 1 }, { postId: 'not-an-id' }])(
    'answers 400 for %j',
    async (body) => {
      const { cookie } = await createUser();

      const response = await send(body, cookie);

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ error: { data: { code: 'BAD_REQUEST' } } });
    },
  );
});

describe('saved posts over HTTP', () => {
  const save = (body: object, cookie?: string) => {
    const call = request(app.getHttpServer())
      .post('/api/trpc/posts.savePost')
      .set('Origin', TRUSTED_ORIGIN);
    return (cookie === undefined ? call : call.set('Cookie', cookie)).send(body);
  };
  const readSaved = async (cookie: string, input?: object) => {
    const response = await request(app.getHttpServer())
      .get('/api/trpc/posts.getSavedPosts')
      .query(input ? { input: JSON.stringify(input) } : {})
      .set('Cookie', cookie);
    expect(response.status).toBe(200);
    return postPageSchema.parse((response.body as { result: { data: unknown } }).result.data).items;
  };

  it('belong to the user of the session cookie, whatever user id is sent', async () => {
    const grace = await createUser('Grace');
    const alan = await createUser('Alan');
    const image = await uploadedBy(grace.id);
    const { id: postId } = postSchema.parse(
      await callerFor(grace).posts.create({ image, caption: 'Hi' }),
    );

    const response = await save({ postId, userId: alan.id }, grace.cookie);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ result: { data: { isSaved: true } } });
    await expect(db.select({ userId: savedPost.userId }).from(savedPost)).resolves.toEqual([
      { userId: grace.id },
    ]);
    await expect(readSaved(grace.cookie)).resolves.toMatchObject([{ id: postId, isSaved: true }]);
    await expect(readSaved(alan.cookie, { userId: grace.id })).resolves.toEqual([]);
  });

  it('answers 404 for a post that does not exist, without internals', async () => {
    const { cookie } = await createUser();

    const response = await save({ postId: crypto.randomUUID() }, cookie);

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({
      error: { message: UNKNOWN_POST, data: { code: 'NOT_FOUND' } },
    });
    expect(response.text).not.toMatch(/saved_post|insert into|node_modules/);
  });

  it.each([{}, { postId: null }, { postId: 1 }, { postId: 'not-an-id' }])(
    'answers 400 for saving %j',
    async (body) => {
      const { cookie } = await createUser();

      const response = await save(body, cookie);

      expect(response.status).toBe(400);
      expect(response.body).toMatchObject({ error: { data: { code: 'BAD_REQUEST' } } });
    },
  );
});

describe('posts.reportPost over HTTP', () => {
  const report = (body: object, cookie?: string) => {
    const call = request(app.getHttpServer())
      .post('/api/trpc/posts.reportPost')
      .set('Origin', TRUSTED_ORIGIN);
    return (cookie === undefined ? call : call.set('Cookie', cookie)).send(body);
  };
  /** A post with a loop, as `posts.create` stores it. */
  async function createLoopPost(userId: string): Promise<string> {
    const now = new Date();
    const [loop] = await db
      .insert(animation)
      .values({
        ...{ userId, sourceImage: 'a.webp', preset: 'slow_zoom', provider: 'mock' },
        ...{ status: 'succeeded', startedAt: now, finishedAt: now, reservedCostUsd: 0 },
        ...{ mp4Key: 'a.mp4', gifKey: 'a.gif', posterKey: 'a.webp' },
        ...{ closedAt: now, closedReason: 'shared' },
      })
      .returning({ id: animation.id });
    const [row] = await db
      .insert(post)
      .values({
        ...{ userId, image: 'a.webp', caption: 'Hi' },
        ...{ mediaType: 'animation', animationId: loop?.id },
      })
      .returning({ id: post.id });
    if (!row) throw new Error('no post was stored');
    return row.id;
  }
  const reportsOf = (postId: string) =>
    db
      .select({ userId: postReport.userId, reason: postReport.reason })
      .from(postReport)
      .where(eq(postReport.postId, postId));

  it('stores one report per user, with the first reason, and hides nothing', async () => {
    const [grace, alan] = [await createUser('Grace'), await createUser('Alan')];
    const postId = await createLoopPost(grace.id);

    const first = await report({ postId, reason: 'violence', userId: grace.id }, alan.cookie);
    const second = await report({ postId, reason: 'other' }, alan.cookie);

    expect(first.status, first.text).toBe(200);
    expect(first.body).toEqual({ result: { data: { wasReported: false } } });
    expect(second.body).toEqual({ result: { data: { wasReported: true } } });
    expect(await reportsOf(postId)).toEqual([{ userId: alan.id, reason: 'violence' }]);
    expect(await db.$count(post, eq(post.id, postId))).toBe(1);
    // Nothing in the answers to the author says that there is a report.
    expect(JSON.stringify(await callerFor(grace).posts.findAll())).not.toMatch(/report|violence/);
  });

  it('stores one report for many requests at the same moment', async () => {
    const [grace, alan] = [await createUser('Grace'), await createUser('Alan')];
    const postId = await createLoopPost(grace.id);
    const reason: ReportReason = 'person_without_consent';

    const answers = await Promise.all(
      Array.from({ length: 5 }, () => report({ postId, reason }, alan.cookie)),
    );

    const said = answers.map((answer) => (answer.body as Answer).result.data.wasReported);
    expect(said.filter((wasReported) => !wasReported)).toHaveLength(1);
    expect(await reportsOf(postId)).toEqual([{ userId: alan.id, reason }]);
  });

  it('refuses an own post, a photo, an unknown post, a wrong reason and nobody', async () => {
    const [grace, alan] = [await createUser('Grace'), await createUser('Alan')];
    const postId = await createLoopPost(grace.id);
    const photo = postSchema.parse(
      await callerFor(grace).posts.create({ image: await uploadedBy(grace.id), caption: 'Hi' }),
    );
    const cases = [
      [{ postId, reason: 'other' }, grace.cookie, 403, OWN_POST],
      [{ postId: photo.id, reason: 'other' }, alan.cookie, 400, NOT_A_LOOP],
      [{ postId: crypto.randomUUID(), reason: 'other' }, alan.cookie, 404, UNKNOWN_POST],
      [{ postId, reason: 'boring' }, alan.cookie, 400, undefined],
      [{ postId }, alan.cookie, 400, undefined],
      [{ postId, reason: 'other' }, undefined, 401, undefined],
    ] as const;

    for (const [body, cookie, status, message] of cases) {
      const response = await report(body, cookie);
      expect(response.status, response.text).toBe(status);
      expect(response.type).toBe('application/json');
      if (message !== undefined) expect(response.body).toMatchObject({ error: { message } });
      expect(response.text).not.toMatch(/post_report|insert into|node_modules/);
    }

    expect(await db.$count(postReport)).toBe(0);
  });
});

interface Answer {
  result: { data: { wasReported: boolean } };
}
