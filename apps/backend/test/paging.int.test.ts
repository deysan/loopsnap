import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import type { Page } from '@repo/trpc/schemas';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { CommentsService } from '../src/comments/comments.service.js';
import type { Database } from '../src/database/database.tokens.js';
import { PAGE_SIZE } from '../src/database/keyset.js';
import * as schema from '../src/database/schema.js';
import { comment, follow, post, savedPost, user } from '../src/database/schema.js';
import { PostsService } from '../src/posts/posts.service.js';
import { LocalStorageProvider } from '../src/storage/local-storage.provider.js';
import { UsersService } from '../src/users/users.service.js';
import { createApp } from './support/app.js';
import { signUp } from './support/auth.js';
import { createFreshDatabase, type FreshDatabase } from './support/fresh-database.js';

// Every list that comes in pages follows the same rules, so they are tested together.

let database: FreshDatabase;
let pool: Pool;
let db: Database;
let posts: PostsService;
let comments: CommentsService;
let users: UsersService;

beforeAll(async () => {
  database = await createFreshDatabase();
  pool = new Pool({ connectionString: database.url });
  db = drizzle(pool, { schema });
  const storage = new LocalStorageProvider('/nonexistent');
  posts = new PostsService(db, storage);
  comments = new CommentsService(db, storage);
  users = new UsersService(db, storage);
});

beforeEach(async () => {
  await db.delete(user);
});

afterAll(async () => {
  await pool.end();
  await database.drop();
});

async function createUsers(count: number): Promise<string[]> {
  const ids = Array.from({ length: count }, () => randomUUID());
  await db.insert(user).values(ids.map((id) => ({ id, name: 'Ada', email: `${id}@example.com` })));
  return ids;
}
const createUser = async () => (await createUsers(1))[0] as string;

/**
 * The time of entry `index`: all entries are inside one millisecond, and each two of them have the
 * same microsecond, so only a cursor that is exact and has a tiebreaker finds them all.
 */
const timeOf = (index: number) =>
  sql`'2026-12-20T10:00:00.123Z'::timestamptz + ${Math.floor(index / 2)} * interval '1 microsecond'`;

/** The keys as a list shows them: the last time first, equal times by the highest id. */
const inOrder = (ids: string[]) =>
  ids
    .map((id, index) => ({ id, time: Math.floor(index / 2) }))
    .sort((a, b) => b.time - a.time || (a.id < b.id ? 1 : -1))
    .map(({ id }) => id);

async function createPosts(userId: string, count: number, from = 0): Promise<string[]> {
  const ids = Array.from({ length: count }, () => randomUUID());
  await db.insert(post).values(
    ids.map((id, index) => ({
      id,
      userId,
      image: 'a.webp',
      caption: 'Hi',
      createdAt: timeOf(from + index),
    })),
  );
  return ids;
}

type List = {
  /** Reads a page and returns the keys of its entries, the last one first. */
  read: (cursor?: string) => Promise<Page<string>>;
  /** Adds entries that are newer than all others. */
  addNewer: () => Promise<void>;
  remove: (id: string) => Promise<unknown>;
  expected: string[];
};

const keys = (page: Page<{ id: string }>): Page<string> => ({
  ...page,
  items: page.items.map(({ id }) => id),
});

const LISTS: Record<string, (count: number) => Promise<List>> = {
  feed: async (count) => {
    const [reader, author] = (await createUsers(2)) as [string, string];
    await db.insert(follow).values({ followerId: reader, followingId: author });
    const ids = await createPosts(author, count);
    return {
      read: async (cursor) => keys(await posts.findAll(reader, { cursor })),
      addNewer: async () => void (await createPosts(author, 3, count + 10)),
      remove: (id) => db.delete(post).where(eq(post.id, id)),
      expected: inOrder(ids),
    };
  },
  'posts of a user': async (count) => {
    const author = await createUser();
    const ids = await createPosts(author, count);
    return {
      read: async (cursor) => keys(await posts.findAll('reader', { userId: author, cursor })),
      addNewer: async () => void (await createPosts(author, 3, count + 10)),
      remove: (id) => db.delete(post).where(eq(post.id, id)),
      expected: inOrder(ids),
    };
  },
  'saved posts': async (count) => {
    const reader = await createUser();
    // The order of the saves, not of the posts.
    const ids = (await createPosts(reader, count + 3)).reverse();
    const save = (postIds: string[], from: number) => {
      const rows = postIds.map((postId, index) => ({
        id: postId,
        postId,
        userId: reader,
        createdAt: timeOf(from + index),
      }));
      return db.insert(savedPost).values(rows);
    };
    const saved = ids.slice(0, count);
    if (count > 0) await save(saved, 0);
    return {
      read: async (cursor) => keys(await posts.getSavedPosts(reader, cursor)),
      addNewer: async () => void (await save(ids.slice(count), count + 10)),
      remove: (id) => db.delete(savedPost).where(eq(savedPost.id, id)),
      expected: inOrder(saved),
    };
  },
  comments: async (count) => {
    const author = await createUser();
    const [postId] = (await createPosts(author, 1)) as [string];
    const add = async (ids: string[], from: number) => {
      const rows = ids.map((id, index) => ({
        id,
        postId,
        userId: author,
        text: 'Hi',
        createdAt: timeOf(from + index),
      }));
      await db.insert(comment).values(rows);
    };
    const ids = Array.from({ length: count }, () => randomUUID());
    if (count > 0) await add(ids, 0);
    return {
      read: async (cursor) => {
        const page = keys(await comments.findByPostId({ postId, cursor }));
        // Oldest first inside a page.
        return { ...page, items: page.items.toReversed() };
      },
      addNewer: () => add([randomUUID(), randomUUID(), randomUUID()], count + 10),
      remove: (id) => db.delete(comment).where(eq(comment.id, id)),
      expected: inOrder(ids),
    };
  },
  followers: async (count) => {
    const star = await createUser();
    const add = async (ids: string[], from: number) => {
      const rows = ids.map((followerId, index) => ({
        followerId,
        followingId: star,
        createdAt: timeOf(from + index),
      }));
      await db.insert(follow).values(rows);
    };
    const ids = count > 0 ? await createUsers(count) : [];
    if (count > 0) await add(ids, 0);
    return {
      read: async (cursor) => keys(await users.getFollowers({ userId: star, cursor }, star)),
      addNewer: async () => add(await createUsers(3), count + 10),
      remove: (id) => db.delete(follow).where(eq(follow.followerId, id)),
      expected: inOrder(ids),
    };
  },
  following: async (count) => {
    const fan = await createUser();
    const add = async (ids: string[], from: number) => {
      const rows = ids.map((followingId, index) => ({
        followerId: fan,
        followingId,
        createdAt: timeOf(from + index),
      }));
      await db.insert(follow).values(rows);
    };
    const ids = count > 0 ? await createUsers(count) : [];
    if (count > 0) await add(ids, 0);
    return {
      read: async (cursor) => keys(await users.getFollowing({ userId: fan, cursor }, fan)),
      addNewer: async () => add(await createUsers(3), count + 10),
      remove: (id) => db.delete(follow).where(eq(follow.followingId, id)),
      expected: inOrder(ids),
    };
  },
};

async function readAll(list: List, afterFirst?: (first: Page<string>) => Promise<unknown>) {
  const pages = [await list.read()];
  if (afterFirst) await afterFirst(pages[0] as Page<string>);
  for (let last = pages[0]; last?.nextCursor; last = pages.at(-1)) {
    pages.push(await list.read(last.nextCursor));
  }
  return pages;
}

describe.each(Object.entries(LISTS))('the pages of the list: %s', (_name, create) => {
  it('have every entry once and in order, though all are of one millisecond', async () => {
    const list = await create(PAGE_SIZE * 2 + 5);

    const pages = await readAll(list);

    expect(pages.map(({ items }) => items.length)).toEqual([PAGE_SIZE, PAGE_SIZE, 5]);
    expect(pages.flatMap(({ items }) => items)).toEqual(list.expected);
  });

  it('do not move when entries come on top, or when the last one of a page goes', async () => {
    const list = await create(PAGE_SIZE + 5);

    const pages = await readAll(list, async ({ items }) => {
      await list.addNewer();
      await list.remove(items.at(-1) as string);
    });

    expect(pages.flatMap(({ items }) => items)).toEqual(list.expected);
  });

  it('end without an empty page when the last one is full', async () => {
    const full = await create(PAGE_SIZE);
    await expect(readAll(full)).resolves.toHaveLength(1);
  });
});

it('a list without entries is one empty page', async () => {
  const reader = await createUser();
  const empty = { items: [], nextCursor: null };

  await expect(posts.findAll(reader)).resolves.toEqual(empty);
  await expect(posts.getSavedPosts(reader)).resolves.toEqual(empty);
  await expect(comments.findByPostId({ postId: randomUUID() })).resolves.toEqual(empty);
  await expect(users.getFollowers({ userId: reader }, reader)).resolves.toEqual(empty);
});

describe('a cursor over HTTP', () => {
  let app: INestApplication<App>;
  beforeAll(async () => {
    app = await createApp(database.url);
  });
  afterAll(() => app.close());

  it('that is only a word is refused with a 400, whatever the list', async () => {
    const { cookie } = await signUp(app);
    const lists = {
      'posts.findAll': {},
      'posts.getSavedPosts': {},
      'comments.findByPostId': { postId: randomUUID() },
      'users.getFollowers': { userId: 'someone' },
      'users.getFollowing': { userId: 'someone' },
    };
    for (const [procedure, input] of Object.entries(lists)) {
      const response = await request(app.getHttpServer())
        .get(`/api/trpc/${procedure}`)
        .query({ input: JSON.stringify({ ...input, cursor: 'nonsense' }) })
        .set('Cookie', cookie);

      expect(response.status, procedure).toBe(400);
      expect(response.body).toMatchObject({ error: { data: { code: 'BAD_REQUEST' } } });
    }
  });
});
