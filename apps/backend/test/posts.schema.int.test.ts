import { randomUUID } from 'node:crypto';

import { desc, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { DatabaseError, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import type { Database } from '../src/database/database.tokens.js';
import * as schema from '../src/database/schema.js';
import { comment, like, post, savedPost, user } from '../src/database/schema.js';

// The post table as the committed migrations create it (the global setup applies them).

let pool: Pool;
let db: Database;

beforeAll(() => {
  pool = new Pool({ connectionString: inject('databaseUrl') });
  db = drizzle(pool, { schema });
});

afterAll(async () => {
  await pool.end();
});

/** A user row of its own, so tests never see each other's data. */
async function createUser(): Promise<string> {
  const id = randomUUID();
  await db.insert(user).values({ id, name: 'Ada', email: `ada+${id}@example.com` });
  return id;
}

async function createPost(userId: string, caption = 'A caption') {
  const [row] = await db.insert(post).values({ userId, image: 'photo.webp', caption }).returning();
  if (!row) throw new Error('insert returned no row');
  return row;
}

/** The PostgreSQL error behind a failed Drizzle query. */
async function databaseError(query: Promise<unknown>): Promise<DatabaseError> {
  const error: unknown = await query.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  const cause = error instanceof Error ? error.cause : undefined;
  if (!(cause instanceof DatabaseError)) throw new Error('expected a database error', { cause });
  return cause;
}

/**
 * The planner's plan with every alternative to an ordered index scan discouraged. The test
 * table is tiny, so costs alone would pick a sequential scan; a `Sort` left in the plan means no
 * index can deliver the order.
 */
async function plan(query: ReturnType<typeof sql>): Promise<string> {
  return db.transaction(async (tx) => {
    for (const setting of ['enable_seqscan', 'enable_bitmapscan', 'enable_sort']) {
      await tx.execute(sql`select set_config(${setting}, 'off', true)`);
    }
    const result = await tx.execute<{ 'QUERY PLAN': string }>(sql`explain ${query}`);
    return result.rows.map((row) => row['QUERY PLAN']).join('\n');
  });
}

describe('post table', () => {
  it('fills the id and the creation time in the database', async () => {
    const userId = await createUser();
    const before = Date.now();

    const row = await createPost(userId);

    // UUID version 7: the version nibble is 7 and the variant bits are 10.
    expect(row.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(row.createdAt).toBeInstanceOf(Date);
    // The database clock, so allow for a small skew against this process.
    expect(Math.abs(row.createdAt.getTime() - before)).toBeLessThan(60_000);
  });

  it('rejects a post whose author does not exist', async () => {
    const error = await databaseError(createPost(randomUUID()));

    expect(error.code).toBe('23503'); // foreign_key_violation
    expect(error.constraint).toBe('post_user_id_user_id_fk');
  });

  it.each(['', '   ', '\t \n'])('rejects the blank caption %j', async (caption) => {
    const userId = await createUser();

    const error = await databaseError(createPost(userId, caption));

    expect(error.code).toBe('23514'); // check_violation
    expect(error.constraint).toBe('post_caption_not_blank');
  });

  it("deletes a user's posts with the user, and nobody else's", async () => {
    const leaving = await createUser();
    const staying = await createUser();
    await createPost(leaving);
    const kept = await createPost(staying);

    await db.delete(user).where(eq(user.id, leaving));

    expect(await db.select().from(post).where(eq(post.userId, leaving))).toEqual([]);
    expect(await db.select().from(post).where(eq(post.userId, staying))).toEqual([kept]);
  });
});

describe('post relations', () => {
  it('loads a post with its author', async () => {
    const userId = await createUser();
    const created = await createPost(userId);

    const found = await db.query.post.findFirst({
      where: eq(post.id, created.id),
      with: { user: { columns: { id: true, name: true } } },
    });

    expect(found).toEqual({ ...created, user: { id: userId, name: 'Ada' } });
  });

  it('loads a user with only their posts, newest first', async () => {
    const userId = await createUser();
    const other = await createUser();
    const first = await createPost(userId, 'first');
    await createPost(other, 'not theirs');
    const second = await createPost(userId, 'second');

    const found = await db.query.user.findFirst({
      where: eq(user.id, userId),
      with: { posts: { orderBy: [desc(post.createdAt), desc(post.id)] } },
    });

    // `created_at` orders them; `id` is the same tiebreaker the feed uses.
    expect(found?.posts).toEqual([second, first]);
  });
});

describe('post indexes', () => {
  it('serve the feed order without sorting', async () => {
    const feed = await plan(sql`select id from post order by created_at desc, id desc limit 10`);

    expect(feed).toMatch(/Index (Only )?Scan Backward using post_created_at_id_idx/);
    expect(feed).not.toMatch(/\bSort\b/);
  });

  it("serve a user's posts, newest first, without sorting", async () => {
    const profile = await plan(
      sql`select id from post where user_id = ${'someone'} order by created_at desc limit 10`,
    );

    expect(profile).toMatch(/Index (Only )?Scan Backward using post_user_id_created_at_idx/);
    expect(profile).not.toMatch(/\bSort\b/);
  });
});

describe('like table', () => {
  const likesOf = (postId: string) => db.select().from(like).where(eq(like.postId, postId));

  it('allows one like per user and post', async () => {
    const userId = await createUser();
    const { id: postId } = await createPost(userId);
    await db.insert(like).values({ userId, postId });

    const error = await databaseError(db.insert(like).values({ userId, postId }));

    expect(error.code).toBe('23505'); // unique_violation
    expect(error.constraint).toBe('like_user_id_post_id_unique');
    await db.insert(like).values({ userId: await createUser(), postId });
    expect(await likesOf(postId)).toHaveLength(2);
  });

  it('rejects a like of a post that does not exist', async () => {
    const userId = await createUser();

    const error = await databaseError(db.insert(like).values({ userId, postId: randomUUID() }));

    expect(error.code).toBe('23503'); // foreign_key_violation
    // PostsService.likePost recognises an unknown post by this name.
    expect(error.constraint).toBe('like_post_id_post_id_fk');
  });

  it('deletes likes with their user and with their post', async () => {
    const author = await createUser();
    const fan = await createUser();
    const { id: postId } = await createPost(author);
    await db.insert(like).values([
      { userId: author, postId },
      { userId: fan, postId },
    ]);

    await db.delete(user).where(eq(user.id, fan));
    expect((await likesOf(postId)).map((row) => row.userId)).toEqual([author]);

    await db.delete(post).where(eq(post.id, postId));
    expect(await likesOf(postId)).toEqual([]);
  });

  it("counts a post's likes through an index", async () => {
    const count = await plan(sql`select count(*) from "like" where post_id = ${randomUUID()}`);

    expect(count).toMatch(/using like_post_id_idx/);
  });
});

describe('saved_post table', () => {
  const savesOf = (postId: string) =>
    db.select().from(savedPost).where(eq(savedPost.postId, postId));

  it('allows one row per user and post, and only for a post that exists', async () => {
    const userId = await createUser();
    const { id: postId } = await createPost(userId);
    await db.insert(savedPost).values({ userId, postId });

    const twice = await databaseError(db.insert(savedPost).values({ userId, postId }));
    const unknown = await databaseError(
      db.insert(savedPost).values({ userId, postId: randomUUID() }),
    );

    expect(twice.constraint).toBe('saved_post_user_id_post_id_unique');
    // PostsService.savePost recognises an unknown post by this name.
    expect(unknown.constraint).toBe('saved_post_post_id_post_id_fk');
  });

  it('deletes rows with their user and with their post', async () => {
    const author = await createUser();
    const reader = await createUser();
    const { id: postId } = await createPost(author);
    await db.insert(savedPost).values([
      { userId: author, postId },
      { userId: reader, postId },
    ]);

    await db.delete(user).where(eq(user.id, reader));
    expect((await savesOf(postId)).map((row) => row.userId)).toEqual([author]);

    await db.delete(post).where(eq(post.id, postId));
    expect(await savesOf(postId)).toEqual([]);
  });

  it("reads a user's saved posts in order, and those of a post, through indexes", async () => {
    const list = await plan(
      sql`select post_id from saved_post where user_id = ${'someone'} order by created_at desc, id desc limit 10`,
    );
    const ofPost = await plan(sql`select id from saved_post where post_id = ${randomUUID()}`);

    expect(list).toMatch(/Scan Backward using saved_post_user_id_created_at_id_idx/);
    expect(list).not.toMatch(/\bSort\b/);
    expect(ofPost).toMatch(/saved_post_post_id_idx/);
  });
});

describe('comment table', () => {
  const commentsOf = (postId: string) =>
    db.select().from(comment).where(eq(comment.postId, postId));

  it('rejects a comment on a post, or by a user, that does not exist', async () => {
    const userId = await createUser();
    const { id: postId } = await createPost(userId);

    const noPost = await databaseError(
      db.insert(comment).values({ userId, postId: randomUUID(), text: 'Hi' }),
    );
    const noUser = await databaseError(
      db.insert(comment).values({ userId: randomUUID(), postId, text: 'Hi' }),
    );

    // CommentsService.create recognises an unknown post by this name.
    expect(noPost.constraint).toBe('comment_post_id_post_id_fk');
    expect(noUser.constraint).toBe('comment_user_id_user_id_fk');
  });

  it.each(['', '   ', '\t \n'])('rejects the blank text %j', async (text) => {
    const userId = await createUser();
    const { id: postId } = await createPost(userId);

    const error = await databaseError(db.insert(comment).values({ userId, postId, text }));

    expect(error.constraint).toBe('comment_text_not_blank');
  });

  it('deletes comments with their user and with their post', async () => {
    const author = await createUser();
    const guest = await createUser();
    const { id: postId } = await createPost(author);
    await db.insert(comment).values([
      { userId: author, postId, text: 'Mine' },
      { userId: guest, postId, text: 'Theirs' },
    ]);

    await db.delete(user).where(eq(user.id, guest));
    expect((await commentsOf(postId)).map((row) => row.text)).toEqual(['Mine']);

    await db.delete(post).where(eq(post.id, postId));
    expect(await commentsOf(postId)).toEqual([]);
  });

  it("lists a post's comments in order through an index, without sorting", async () => {
    const list = await plan(
      sql`select * from comment where post_id = ${randomUUID()} order by created_at, id`,
    );

    expect(list).toMatch(/using comment_post_id_created_at_id_idx/);
    expect(list).not.toMatch(/\bSort\b/);
  });

  it("finds a user's comments through an index", async () => {
    const byUser = await plan(sql`select id from comment where user_id = ${'someone'}`);

    expect(byUser).toMatch(/using comment_user_id_idx/);
  });
});
