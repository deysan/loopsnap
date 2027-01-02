import { Logger, type INestApplication } from '@nestjs/common';
import { postPageSchema, storyGroupListSchema, userListSchema } from '@repo/trpc/schemas';
import { eq, like as matches, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type { Database } from '../src/database/database.tokens.js';
import * as schema from '../src/database/schema.js';
import { comment, follow, like, post, story, upload, user } from '../src/database/schema.js';
import { createDemoData, DEMO_PASSWORD } from '../src/seed/demo-data.js';
import { SeedRefusedError } from '../src/seed/production-guard.js';
import { seed } from '../src/seed/seed.js';
import { createApp } from './support/app.js';
import { sessionCookie, signUp, TRUSTED_ORIGIN } from './support/auth.js';
import { createFreshDatabase, type FreshDatabase } from './support/fresh-database.js';

// `pnpm db:seed` against PostgreSQL, in databases of its own, and what the app shows afterwards.

// The tests fill whole databases, and in CI that took 4.2 s of the usual limit of 5 s.
vi.setConfig({ testTimeout: 20_000 });

const DAY = 24 * 60 * 60 * 1000;

/** The keys of the pictures that were stored. Drawing them is tested in `pictures.test.ts`. */
const files = new Set<string>();
const storePicture = ({ key }: { key: string }) => {
  files.add(key);
  return Promise.resolve();
};

/** The settings of a developer. The database itself is passed separately. */
const LOCAL = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://a:b@localhost:5432/app',
  UI_URL: 'http://localhost:3000',
  BETTER_AUTH_URL: 'http://localhost:4000',
  STORAGE_TYPE: 'local',
} as const;

const open: { pool: Pool; database: FreshDatabase }[] = [];

async function freshDatabase(): Promise<{ db: Database; url: string }> {
  const database = await createFreshDatabase();
  const pool = new Pool({ connectionString: database.url });
  open.push({ pool, database });
  return { db: drizzle(pool, { schema }), url: database.url };
}

afterEach(async () => {
  for (const { pool, database } of open.splice(0)) {
    await pool.end();
    await database.drop();
  }
});

/** Everything the seed writes, without the times. */
async function contents(db: Database) {
  const [users, follows, posts, likes, comments, stories, uploads] = await Promise.all([
    db.select({ id: user.id, name: user.name, image: user.image }).from(user).orderBy(user.id),
    db
      .select({ from: follow.followerId, to: follow.followingId })
      .from(follow)
      .orderBy(follow.followerId, follow.followingId),
    db.select({ id: post.id, by: post.userId, caption: post.caption }).from(post).orderBy(post.id),
    db.select({ id: like.id, by: like.userId, post: like.postId }).from(like).orderBy(like.id),
    db.select({ id: comment.id, text: comment.text }).from(comment).orderBy(comment.id),
    db.select({ id: story.id, image: story.image }).from(story).orderBy(story.id),
    db.select({ key: upload.key, by: upload.userId }).from(upload).orderBy(upload.key),
  ]);
  return { users, follows, posts, likes, comments, stories, uploads };
}

describe('seed', () => {
  it('writes the same demo data into every database, with a file for every picture', async () => {
    const [one, two] = [await freshDatabase(), await freshDatabase()];

    const added = await seed(LOCAL, one.db, storePicture);
    await seed(LOCAL, two.db, storePicture, new Date(Date.now() - 3 * DAY));

    for (const count of Object.values(added)) expect(count).toBeGreaterThan(0);
    const first = await contents(one.db);
    expect(first).toEqual(await contents(two.db));
    expect(new Set(first.posts.map(({ caption }) => caption)).size).toBe(first.posts.length);
    expect(first.uploads.every(({ key }) => files.has(key))).toBe(true);
  });

  it('changes nothing the second time, and leaves other users alone', async () => {
    const { db } = await freshDatabase();
    await db.insert(user).values({ id: 'ada', name: 'Ada', email: 'ada@example.com' });
    await seed(LOCAL, db, storePicture);
    const everything = async () => ({
      ...(await contents(db)),
      times: await db.select({ id: story.id, at: story.createdAt }).from(story).orderBy(story.id),
    });
    const before = await everything();

    const added = await seed(LOCAL, db, storePicture);

    expect(Object.values(added).every((count) => count === 0)).toBe(true);
    expect(await everything()).toEqual(before);
    expect(before.users).toContainEqual({ id: 'ada', name: 'Ada', image: null });
  });

  it('brings the stories back after they have expired', async () => {
    const { db } = await freshDatabase();
    await seed(LOCAL, db, storePicture, new Date(Date.now() - 2 * DAY));
    const [kept] = await db.select().from(story);
    // One was cleaned up already, the others only expired.
    await db.delete(story).where(eq(story.id, kept?.id ?? ''));

    const added = await seed(LOCAL, db, storePicture);

    const { stories } = createDemoData();
    expect(added).toMatchObject({ users: 0, posts: 0, stories: stories.length });
    const rows = await db.select().from(story);
    expect(rows).toHaveLength(stories.length);
    expect(rows.every(({ expiresAt }) => expiresAt.getTime() > Date.now())).toBe(true);
  });

  it('refuses a managed database behind a local address, and writes nothing', async () => {
    const { db } = await freshDatabase();
    files.clear();
    // Roles belong to the whole server, so this one must not stay.
    await db.execute(sql`create role rds_superuser`);
    try {
      await expect(seed(LOCAL, db, storePicture)).rejects.toBeInstanceOf(SeedRefusedError);
    } finally {
      await db.execute(sql`drop role rds_superuser`);
    }

    expect(files.size).toBe(0);
    await expect(db.$count(user)).resolves.toBe(0);
  });

  it.each([
    ['production', { NODE_ENV: 'production' } as const],
    ['a remote database', { DATABASE_URL: 'postgresql://a:b@db.example.com:5432/app' }],
  ])('refuses %s before the first query', async (_name, change) => {
    const { db } = await freshDatabase();
    files.clear();
    const execute = vi.spyOn(db, 'execute');

    await expect(seed({ ...LOCAL, ...change }, db, storePicture)).rejects.toBeInstanceOf(
      SeedRefusedError,
    );

    expect(execute).not.toHaveBeenCalled();
    expect(files.size).toBe(0);
    await expect(db.$count(user)).resolves.toBe(0);
  });

  it('stops when somebody else has an address of the demo', async () => {
    const { db } = await freshDatabase();
    const [first] = createDemoData().users;
    await db.insert(user).values({ id: 'other', name: 'Other', email: first?.email ?? '' });

    await expect(seed(LOCAL, db, storePicture)).rejects.toThrow(first?.email);

    await expect(db.$count(user, matches(user.id, 'demo-%'))).resolves.toBe(0);
  });
});

describe('pnpm db:seed', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    process.exitCode = undefined;
  });

  it('checks the settings it connects with, and ends with an error', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('DATABASE_URL', 'postgresql://a:b@db.example.invalid:5432/app');
    vi.stubEnv('BETTER_AUTH_SECRET', 'test-only-secret-that-is-long-enough-for-this');
    vi.stubEnv('UI_URL', LOCAL.UI_URL);
    vi.stubEnv('BETTER_AUTH_URL', LOCAL.BETTER_AUTH_URL);
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    await import('../src/seed/main.js');

    expect(logged).toHaveBeenCalledWith(
      expect.stringContaining(
        'Refused to write demo data: the database is on "db.example.invalid"',
      ),
    );
    expect(process.exitCode).toBe(1);
  });
});

describe('the app with demo data', () => {
  let database: FreshDatabase;
  let app: INestApplication<App>;

  beforeAll(async () => {
    database = await createFreshDatabase();
    const pool = new Pool({ connectionString: database.url });
    await seed(LOCAL, drizzle(pool, { schema }), storePicture);
    await pool.end();
    app = await createApp(database.url);
  });

  afterAll(async () => {
    await app.close();
    await database.drop();
  });

  const data = createDemoData();

  // A test for each user: checking a password is slow on purpose, and in CI all ten together took
  // almost the 5 seconds that one test has.
  it.each(data.users)(
    'lets $name sign in, to a full home page and somebody to follow',
    async ({ id, email }) => {
      const signedIn = await request(app.getHttpServer())
        .post('/api/auth/sign-in/email')
        .set('Origin', TRUSTED_ORIGIN)
        .send({ email, password: DEMO_PASSWORD });
      expect(signedIn.status).toBe(200);
      const read = async (procedure: string) => {
        const response = await request(app.getHttpServer())
          .get(`/api/trpc/${procedure}`)
          .set('Cookie', sessionCookie(signedIn) ?? '');
        return (response.body as { result: { data: unknown } }).result.data;
      };

      const followed = data.follows.filter(({ followerId }) => followerId === id);
      const expected = new Set([id, ...followed.map(({ followingId }) => followingId)]);
      const feed = postPageSchema.parse(await read('posts.findAll')).items;
      expect(new Set(feed.map((item) => item.user.id))).toEqual(expected);
      const groups = storyGroupListSchema.parse(await read('stories.getStories'));
      expect(new Set(groups.map(({ userId }) => userId))).toEqual(expected);
      expect(userListSchema.parse(await read('users.getSuggestedUsers')).length).toBeGreaterThan(0);
    },
  );

  it('suggests demo users to somebody who has just signed up', async () => {
    const { cookie } = await signUp(app);
    const response = await request(app.getHttpServer())
      .get('/api/trpc/users.getSuggestedUsers')
      .set('Cookie', cookie);

    const { data } = (response.body as { result: { data: unknown } }).result;
    expect(userListSchema.parse(data).every(({ id }) => id.startsWith('demo-'))).toBe(true);
  });
});
