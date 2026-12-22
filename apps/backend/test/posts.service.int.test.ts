import { randomUUID } from 'node:crypto';

import { postSchema } from '@repo/trpc/schemas';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { Database } from '../src/database/database.tokens.js';
import * as schema from '../src/database/schema.js';
import { post, upload, user } from '../src/database/schema.js';
import { FEED_LIMIT, PostsService } from '../src/posts/posts.service.js';
import { LocalStorageProvider } from '../src/storage/local-storage.provider.js';
import type { TrpcUser } from '../src/trpc/app-context.js';
import { createFreshDatabase, type FreshDatabase } from './support/fresh-database.js';

// PostsService against PostgreSQL, in a database of its own: the feed tests check what the
// whole table returns (order, limit), so no other test file may add posts to it. Tests in this
// file run one after another and each builds on a clean table.

let database: FreshDatabase;
let pool: Pool;
let db: Database;
let service: PostsService;
// Only `publicUrl` is used here; nothing is written to this folder.
const storage = new LocalStorageProvider('/nonexistent');

beforeAll(async () => {
  database = await createFreshDatabase();
  pool = new Pool({ connectionString: database.url });
  db = drizzle(pool, { schema });
  service = new PostsService(db, storage);
});

beforeEach(async () => {
  await db.delete(post);
});

afterAll(async () => {
  await pool.end();
  await database.drop();
});

/** A user of its own per test, with an email the API must never return. */
async function createUser(name = 'Ada Lovelace', image: string | null = null): Promise<TrpcUser> {
  const id = randomUUID();
  await db.insert(user).values({ id, name, image, email: `ada+${id}@example.com` });
  return { id, name, image };
}

/** A new image key recorded as uploaded by `userId`, as `POST /api/upload/image` leaves it. */
async function uploadedBy(userId: string): Promise<string> {
  const key = `${randomUUID()}.webp`;
  await db.insert(upload).values({ key, userId });
  return key;
}

/** A post stored directly, with a chosen creation time. */
async function insertPost(userId: string, createdAt: Date, caption = 'Stored') {
  const [row] = await db
    .insert(post)
    .values({ userId, image: 'stored.webp', caption, createdAt })
    .returning();
  if (!row) throw new Error('insert returned no row');
  return row;
}

describe('PostsService.create', () => {
  it('stores the post for its author and returns it as the API shows it', async () => {
    const author = await createUser('Grace Hopper', 'grace.webp');
    const before = Date.now();

    const image = await uploadedBy(author.id);

    const created = await service.create(author, { image, caption: 'Sunset' });

    expect(postSchema.parse(created)).toEqual(created);
    expect(created).toMatchObject({
      user: { id: author.id, name: 'Grace Hopper', image: '/api/uploads/grace.webp' },
      image: `/api/uploads/${image}`,
      caption: 'Sunset',
      likes: 0,
      comments: 0,
    });
    expect(Date.parse(created.createdAt)).toBeGreaterThanOrEqual(before - 1_000);

    const [stored] = await db.select().from(post).where(eq(post.id, created.id));
    expect(stored).toMatchObject({ userId: author.id, image, caption: 'Sunset' });
  });

  it('gives every post its own id', async () => {
    const author = await createUser();
    const first = await service.create(author, {
      image: await uploadedBy(author.id),
      caption: 'One',
    });
    const second = await service.create(author, {
      image: await uploadedBy(author.id),
      caption: 'Two',
    });

    expect(first.id).not.toBe(second.id);
  });

  it('refuses an image uploaded by someone else, storing nothing', async () => {
    const author = await createUser();
    const image = await uploadedBy((await createUser('Eve')).id);

    await expect(service.create(author, { image, caption: 'Not mine' })).rejects.toThrow(
      'Unknown image',
    );
    await expect(db.select().from(post).where(eq(post.userId, author.id))).resolves.toEqual([]);
  });

  it('accepts the same uploaded image in a second post by its uploader', async () => {
    const author = await createUser();
    const image = await uploadedBy(author.id);
    await service.create(author, { image, caption: 'One' });

    await expect(service.create(author, { image, caption: 'Two' })).resolves.toMatchObject({
      caption: 'Two',
    });
  });

  it('fails for an author that does not exist, storing nothing', async () => {
    const ghost: TrpcUser = { id: randomUUID(), name: 'Ghost', image: null };

    await expect(service.create(ghost, { image: 'a.webp', caption: 'Boo' })).rejects.toThrow();
    const rows = await db.select().from(post).where(eq(post.userId, ghost.id));
    expect(rows).toEqual([]);
  });
});

describe('PostsService.findAll', () => {
  it('returns an empty feed when there are no posts', async () => {
    await expect(service.findAll()).resolves.toEqual([]);
  });

  it('returns posts newest first, each with its author', async () => {
    const ada = await createUser('Ada');
    const grace = await createUser('Grace');
    const base = Date.now();
    const older = await insertPost(ada.id, new Date(base), 'Older');
    const newer = await insertPost(grace.id, new Date(base + 1_000), 'Newer');

    const feed = await service.findAll();

    expect(feed.map((item) => item.id)).toEqual([newer.id, older.id]);
    expect(feed[0]).toMatchObject({ caption: 'Newer', user: { id: grace.id, name: 'Grace' } });
    expect(feed[1]).toMatchObject({ caption: 'Older', user: { id: ada.id, name: 'Ada' } });
  });

  it('orders posts with the same creation time by id, highest first', async () => {
    const author = await createUser();
    const at = new Date();
    const rows = [
      await insertPost(author.id, at),
      await insertPost(author.id, at),
      await insertPost(author.id, at),
    ];
    const expected = rows
      .map((row) => row.id)
      .sort()
      .reverse();

    const feed = await service.findAll();

    expect(feed.map((item) => item.id)).toEqual(expected);
  });

  it(`returns at most ${FEED_LIMIT} posts`, async () => {
    const author = await createUser();
    const at = Date.now();
    await db.insert(post).values(
      Array.from({ length: FEED_LIMIT + 1 }, (_, index) => ({
        userId: author.id,
        image: 'many.webp',
        caption: `Post ${index}`,
        createdAt: new Date(at + index),
      })),
    );

    const feed = await service.findAll();

    expect(feed).toHaveLength(FEED_LIMIT);
    // The newest ones: the oldest of the batch is the one left out.
    expect(feed.map((item) => item.caption)).not.toContain('Post 0');
    expect(feed[0]?.caption).toBe(`Post ${FEED_LIMIT}`);
  });

  it('returns only public author fields and valid posts', async () => {
    const author = await createUser('Ada', 'ada.webp');
    await insertPost(author.id, new Date());

    const feed = await service.findAll();

    expect(feed).toHaveLength(1);
    expect(postSchema.array().parse(feed)).toEqual(feed);
    expect(feed[0]?.user).toStrictEqual({
      id: author.id,
      name: 'Ada',
      image: '/api/uploads/ada.webp',
    });
    expect(JSON.stringify(feed)).not.toContain('@example.com');
  });

  it('loads the authors in one query, not one per post', async () => {
    const queries: string[] = [];
    const counting = drizzle(pool, {
      schema,
      logger: { logQuery: (query) => queries.push(query) },
    });
    const authors = [await createUser(), await createUser(), await createUser()];
    const at = Date.now();
    await Promise.all(authors.map((author, index) => insertPost(author.id, new Date(at + index))));
    queries.length = 0;

    await new PostsService(counting, storage).findAll();

    expect(queries).toHaveLength(1);
  });
});
