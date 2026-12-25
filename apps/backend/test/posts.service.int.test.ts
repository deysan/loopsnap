import { randomUUID } from 'node:crypto';

import { NotFoundException } from '@nestjs/common';
import { postSchema } from '@repo/trpc/schemas';
import { DrizzleQueryError, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { Database } from '../src/database/database.tokens.js';
import * as schema from '../src/database/schema.js';
import { comment, follow, like, post, savedPost, upload, user } from '../src/database/schema.js';
import { FEED_LIMIT, PostsService } from '../src/posts/posts.service.js';
import { LocalStorageProvider } from '../src/storage/local-storage.provider.js';
import type { TrpcUser } from '../src/trpc/app-context.js';
import { createFreshDatabase, type FreshDatabase } from './support/fresh-database.js';

// PostsService against PostgreSQL, in a database of its own: the feed tests check what the
// whole table returns (order, limit), so no other test file may add posts to it. Tests in this
// file run one after another and each builds on a clean table.

/** Follows every user of `createUser` and does nothing else, so their feed has all posts. */
const READER = 'reader';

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
  await db.insert(user).values({ id: READER, name: 'Reader', email: 'reader@example.com' });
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
  await db.insert(follow).values({ followerId: READER, followingId: id });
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
      isLiked: false,
      isSaved: false,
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
    await expect(service.findAll(READER)).resolves.toEqual([]);
  });

  it('has the posts of followed users and the own ones, in the direction of the follow', async () => {
    const [ada, grace, alan] = [await createUser(), await createUser(), await createUser()];
    const at = Date.now();
    for (const [index, author] of [ada, grace, alan].entries()) {
      await insertPost(author.id, new Date(at + index), author.id);
    }
    const authorsFor = async (reader: TrpcUser) =>
      (await service.findAll(reader.id)).map(({ caption }) => caption);
    await expect(authorsFor(ada)).resolves.toEqual([ada.id]);

    await db.insert(follow).values({ followerId: ada.id, followingId: grace.id });

    await expect(authorsFor(ada)).resolves.toEqual([grace.id, ada.id]);
    await expect(authorsFor(grace)).resolves.toEqual([grace.id]);
    // The posts of one user are open to everybody.
    await expect(service.findAll(ada.id, alan.id)).resolves.toMatchObject([{ caption: alan.id }]);

    await db.delete(follow).where(eq(follow.followerId, ada.id));
    await expect(authorsFor(ada)).resolves.toEqual([ada.id]);
  });

  it('returns posts newest first, each with its author', async () => {
    const ada = await createUser('Ada');
    const grace = await createUser('Grace');
    const base = Date.now();
    const older = await insertPost(ada.id, new Date(base), 'Older');
    const newer = await insertPost(grace.id, new Date(base + 1_000), 'Newer');

    const feed = await service.findAll(READER);

    expect(feed.map((item) => item.id)).toEqual([newer.id, older.id]);
    expect(feed[0]).toMatchObject({ caption: 'Newer', user: { id: grace.id, name: 'Grace' } });
    expect(feed[1]).toMatchObject({ caption: 'Older', user: { id: ada.id, name: 'Ada' } });
  });

  it('returns only the posts of a given user, newest first, with the likes of the reader', async () => {
    const ada = await createUser('Ada');
    const grace = await createUser('Grace');
    const base = Date.now();
    const older = await insertPost(ada.id, new Date(base), 'Older');
    await insertPost(grace.id, new Date(base + 1_000), 'Not hers');
    const newer = await insertPost(ada.id, new Date(base + 2_000), 'Newer');
    await service.likePost(grace.id, older.id);

    const posts = await service.findAll(grace.id, ada.id);

    expect(posts).toMatchObject([
      { id: newer.id, likes: 0, isLiked: false },
      { id: older.id, likes: 1, isLiked: true },
    ]);
    await expect(service.findAll(grace.id, randomUUID())).resolves.toEqual([]);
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

    const feed = await service.findAll(READER);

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

    const feed = await service.findAll(READER);

    expect(feed).toHaveLength(FEED_LIMIT);
    // The newest ones: the oldest of the batch is the one left out.
    expect(feed.map((item) => item.caption)).not.toContain('Post 0');
    expect(feed[0]?.caption).toBe(`Post ${FEED_LIMIT}`);
  });

  it('finds the posts of a user behind a full feed of newer ones', async () => {
    const ada = await createUser('Ada');
    const grace = await createUser('Grace');
    const at = Date.now();
    const old = await insertPost(ada.id, new Date(at), 'Old');
    await db.insert(post).values(
      Array.from({ length: FEED_LIMIT }, (_, index) => ({
        userId: grace.id,
        image: 'many.webp',
        caption: `Post ${index}`,
        createdAt: new Date(at + 1 + index),
      })),
    );

    await expect(service.findAll(READER, ada.id)).resolves.toMatchObject([{ id: old.id }]);
  });

  it('returns only public author fields and valid posts', async () => {
    const author = await createUser('Ada', 'ada.webp');
    await insertPost(author.id, new Date());

    const feed = await service.findAll(READER);

    expect(feed).toHaveLength(1);
    expect(postSchema.array().parse(feed)).toEqual(feed);
    expect(feed[0]?.user).toStrictEqual({
      id: author.id,
      name: 'Ada',
      image: '/api/uploads/ada.webp',
    });
    expect(JSON.stringify(feed)).not.toContain('@example.com');
  });

  it('loads the authors, the likes and the comment counts in one query, not one per post', async () => {
    const queries: string[] = [];
    const counting = drizzle(pool, {
      schema,
      logger: { logQuery: (query) => queries.push(query) },
    });
    const authors = [await createUser(), await createUser(), await createUser()];
    const at = Date.now();
    await Promise.all(authors.map((author, index) => insertPost(author.id, new Date(at + index))));
    queries.length = 0;

    await new PostsService(counting, storage).findAll(READER);

    expect(queries).toHaveLength(1);
  });
});

describe('PostsService.findAll comment count', () => {
  it('counts the comments of every user, for that post only, whatever its likes', async () => {
    const grace = await createUser('Grace');
    const alan = await createUser('Alan');
    const at = Date.now();
    const { id: postId } = await insertPost(grace.id, new Date(at + 1_000));
    await insertPost(grace.id, new Date(at));
    const counts = async () => (await service.findAll(READER)).map((item) => item.comments);
    await expect(counts()).resolves.toEqual([0, 0]);

    await db.insert(comment).values([
      { userId: grace.id, postId, text: 'One' },
      { userId: alan.id, postId, text: 'Two' },
      { userId: alan.id, postId, text: 'Three' },
    ]);
    await service.likePost(grace.id, postId);
    await service.likePost(alan.id, postId);
    await expect(counts()).resolves.toEqual([3, 0]);
    expect((await service.findAll(READER))[0]?.likes).toBe(2);

    await db.delete(comment).where(eq(comment.text, 'Two'));
    await expect(counts()).resolves.toEqual([2, 0]);
  });
});

describe('PostsService.likePost', () => {
  /** The likes of a post as `reader` finds them on the profile of its author. */
  async function likesOf(postId: string, reader: TrpcUser) {
    const [stored] = await db.select().from(post).where(eq(post.id, postId));
    const posts = await service.findAll(reader.id, stored?.userId);
    const found = posts.find((item) => item.id === postId);
    if (!found) throw new Error('the post is not on the profile');
    return { likes: found.likes, isLiked: found.isLiked };
  }

  it('likes a post, takes the like back, and likes it again', async () => {
    const ada = await createUser();
    const { id } = await insertPost(ada.id, new Date());

    for (const isLiked of [true, false, true]) {
      await expect(service.likePost(ada.id, id)).resolves.toEqual({ isLiked });
      await expect(likesOf(id, ada)).resolves.toEqual({ likes: isLiked ? 1 : 0, isLiked });
    }
  });

  it('counts every user, tells each reader about their own like, and leaves other posts', async () => {
    const grace = await createUser('Grace');
    const alan = await createUser('Alan');
    const { id } = await insertPost(grace.id, new Date());
    const other = await insertPost(grace.id, new Date());

    await service.likePost(grace.id, id);
    await expect(likesOf(id, grace)).resolves.toEqual({ likes: 1, isLiked: true });
    await expect(likesOf(id, alan)).resolves.toEqual({ likes: 1, isLiked: false });

    await service.likePost(alan.id, id);
    await expect(likesOf(id, grace)).resolves.toEqual({ likes: 2, isLiked: true });

    await service.likePost(grace.id, id);
    await expect(likesOf(id, grace)).resolves.toEqual({ likes: 1, isLiked: false });
    await expect(likesOf(id, alan)).resolves.toEqual({ likes: 1, isLiked: true });
    await expect(likesOf(other.id, alan)).resolves.toEqual({ likes: 0, isLiked: false });
  });

  it.each([
    ['not liked yet', false],
    ['already liked', true],
  ])('never stores two likes of one user for ten calls at once: %s', async (_name, liked) => {
    const ada = await createUser();
    const { id } = await insertPost(ada.id, new Date());
    if (liked) await service.likePost(ada.id, id);

    await Promise.all(Array.from({ length: 10 }, () => service.likePost(ada.id, id)));

    const { likes, isLiked } = await likesOf(id, ada);
    expect([0, 1]).toContain(likes);
    expect(isLiked).toBe(likes === 1);
    await expect(service.likePost(ada.id, id)).resolves.toEqual({ isLiked: !isLiked });
  });

  it('refuses a post that does not exist with a 404', async () => {
    const ada = await createUser();

    await expect(service.likePost(ada.id, randomUUID())).rejects.toBeInstanceOf(NotFoundException);
  });

  it('does not blame the post when the user is the one missing', async () => {
    const { id } = await insertPost((await createUser()).id, new Date());

    const error: unknown = await service.likePost(randomUUID(), id).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(DrizzleQueryError);
    await expect(db.select().from(like).where(eq(like.postId, id))).resolves.toEqual([]);
  });
});

describe('PostsService saved posts', () => {
  const savedBy = async (reader: TrpcUser) =>
    (await service.getSavedPosts(reader.id)).map(({ id }) => id);

  it('saves a post, takes it out, and saves it again', async () => {
    const ada = await createUser();
    const { id } = await insertPost(ada.id, new Date());

    for (const isSaved of [true, false, true]) {
      await expect(service.savePost(ada.id, id)).resolves.toEqual({ isSaved });
      await expect(savedBy(ada)).resolves.toEqual(isSaved ? [id] : []);
      await expect(service.findAll(ada.id)).resolves.toMatchObject([{ id, isSaved }]);
    }
  });

  it('lists them as the API shows a post, the last one saved first, also of users not followed', async () => {
    const grace = await createUser('Grace');
    const alan = await createUser('Alan');
    const base = Date.now();
    const older = await insertPost(grace.id, new Date(base), 'Older');
    const newer = await insertPost(grace.id, new Date(base + 1_000), 'Newer');
    await insertPost(grace.id, new Date(base + 2_000), 'Not saved');
    await service.savePost(alan.id, newer.id);
    await service.savePost(alan.id, older.id);
    await service.likePost(alan.id, older.id);
    await db.insert(comment).values({ userId: grace.id, postId: older.id, text: 'Hi' });

    const saved = await service.getSavedPosts(alan.id);

    expect(saved.map((item) => postSchema.parse(item))).toEqual(saved);
    expect(saved).toMatchObject([
      { caption: 'Older', user: { id: grace.id }, likes: 1, isLiked: true, comments: 1 },
      { caption: 'Newer', user: { id: grace.id }, likes: 0, isLiked: false, comments: 0 },
    ]);
    expect(saved.every(({ isSaved }) => isSaved)).toBe(true);
    expect(JSON.stringify(saved)).not.toContain('@example.com');
  });

  it('tells nobody else', async () => {
    const grace = await createUser('Grace');
    const alan = await createUser('Alan');
    const { id } = await insertPost(grace.id, new Date());
    await service.savePost(alan.id, id);

    await expect(savedBy(grace)).resolves.toEqual([]);
    await expect(service.findAll(grace.id)).resolves.toMatchObject([{ id, isSaved: false }]);
    await expect(service.findAll(alan.id, grace.id)).resolves.toMatchObject([{ isSaved: true }]);

    // Taking it out touches only one's own.
    await service.savePost(grace.id, id);
    await service.savePost(grace.id, id);
    await expect(savedBy(alan)).resolves.toEqual([id]);
  });

  it.each([
    ['not saved yet', false],
    ['already saved', true],
  ])('never stores a post twice for ten calls at once: %s', async (_name, saved) => {
    const ada = await createUser();
    const { id } = await insertPost(ada.id, new Date());
    if (saved) await service.savePost(ada.id, id);

    await Promise.all(Array.from({ length: 10 }, () => service.savePost(ada.id, id)));

    const stored = await savedBy(ada);
    expect([[], [id]]).toContainEqual(stored);
    await expect(service.savePost(ada.id, id)).resolves.toEqual({ isSaved: stored.length === 0 });
  });

  it('returns at most FEED_LIMIT posts, the last ones saved', async () => {
    const ada = await createUser();
    const base = Date.now();
    const rows = await db
      .insert(post)
      .values(
        Array.from({ length: FEED_LIMIT + 1 }, (_, index) => ({
          userId: ada.id,
          image: 'stored.webp',
          caption: `Post ${index}`,
        })),
      )
      .returning({ id: post.id });
    await db.insert(savedPost).values(
      rows.map(({ id }, index) => ({
        userId: ada.id,
        postId: id,
        createdAt: new Date(base + index),
      })),
    );

    const saved = await savedBy(ada);

    expect(saved).toHaveLength(FEED_LIMIT);
    expect(saved[0]).toBe(rows.at(-1)?.id);
    expect(saved).not.toContain(rows[0]?.id);
  });

  it('refuses a post that does not exist with a 404', async () => {
    const ada = await createUser();

    await expect(service.savePost(ada.id, randomUUID())).rejects.toBeInstanceOf(NotFoundException);
  });
});
