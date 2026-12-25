import { randomUUID } from 'node:crypto';

import { NotFoundException } from '@nestjs/common';
import { commentSchema, createCommentOutput } from '@repo/trpc/schemas';
import { DrizzleQueryError, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { CommentsService } from '../src/comments/comments.service.js';
import type { Database } from '../src/database/database.tokens.js';
import * as schema from '../src/database/schema.js';
import { comment, post, user } from '../src/database/schema.js';
import { LocalStorageProvider } from '../src/storage/local-storage.provider.js';
import type { TrpcUser } from '../src/trpc/app-context.js';

// CommentsService against PostgreSQL. Each test uses posts of its own.

let pool: Pool;
let db: Database;
let service: CommentsService;
// Only `publicUrl` is used here; nothing is written to this folder.
const storage = new LocalStorageProvider('/nonexistent');

beforeAll(() => {
  pool = new Pool({ connectionString: inject('databaseUrl') });
  db = drizzle(pool, { schema });
  service = new CommentsService(db, storage);
});

afterAll(async () => {
  await pool.end();
});

/** A user with an email the API must never return. */
async function createUser(name = 'Ada Lovelace', image: string | null = null): Promise<TrpcUser> {
  const id = randomUUID();
  await db.insert(user).values({ id, name, image, email: `ada+${id}@example.com` });
  return { id, name, image };
}

async function createPost(author: TrpcUser): Promise<string> {
  const [row] = await db
    .insert(post)
    .values({ userId: author.id, image: 'photo.webp', caption: 'Hi' })
    .returning();
  if (!row) throw new Error('insert returned no row');
  return row.id;
}

const textsOf = async (postId: string) =>
  (await service.findByPostId({ postId })).items.map(({ text }) => text);

describe('CommentsService.create', () => {
  it('stores the comment for its author and returns it as the list shows it', async () => {
    const author = await createUser('Grace Hopper', 'grace.webp');
    const postId = await createPost(author);
    const before = Date.now();

    const created = await service.create(author, { postId, text: 'Nice!' });

    expect(createCommentOutput.parse(created)).toEqual(created);
    expect(created).toMatchObject({
      text: 'Nice!',
      user: { id: author.id, username: 'Grace Hopper', avatar: '/api/uploads/grace.webp' },
    });
    // The database clock, so allow for a small skew against this process.
    expect(Math.abs(Date.parse(created.createdAt) - before)).toBeLessThan(60_000);
    expect(created.commentCount).toBe(1);
    expect((await service.findByPostId({ postId })).items).toEqual([commentSchema.parse(created)]);
  });

  it('refuses a post that does not exist with a 404', async () => {
    const author = await createUser();

    await expect(
      service.create(author, { postId: randomUUID(), text: 'Hi' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('does not blame the post when the user is the one missing', async () => {
    const postId = await createPost(await createUser());
    const ghost: TrpcUser = { id: randomUUID(), name: 'Ghost', image: null };

    const error: unknown = await service
      .create(ghost, { postId, text: 'Boo' })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(DrizzleQueryError);
    await expect(textsOf(postId)).resolves.toEqual([]);
  });
});

describe('CommentsService.findByPostId', () => {
  it('lists only the comments of the post, oldest first', async () => {
    const ada = await createUser();
    const postId = await createPost(ada);
    const other = await createPost(ada);
    const at = Date.now();
    // Stored out of order, so the order cannot come from the inserts.
    await db.insert(comment).values([
      { userId: ada.id, postId, text: 'second', createdAt: new Date(at + 1_000) },
      { userId: ada.id, postId, text: 'third', createdAt: new Date(at + 2_000) },
      { userId: ada.id, postId, text: 'first', createdAt: new Date(at) },
      { userId: ada.id, postId: other, text: 'elsewhere', createdAt: new Date(at) },
    ]);

    await expect(textsOf(postId)).resolves.toEqual(['first', 'second', 'third']);
    await expect(textsOf(other)).resolves.toEqual(['elsewhere']);
  });

  it('orders comments with the same creation time by id', async () => {
    const ada = await createUser();
    const postId = await createPost(ada);
    const createdAt = new Date();
    const ids = [randomUUID(), randomUUID(), randomUUID()];
    await db
      .insert(comment)
      .values(ids.map((id) => ({ id, userId: ada.id, postId, text: 'same time', createdAt })));

    const found = (await service.findByPostId({ postId })).items;

    expect(found.map(({ id }) => id)).toEqual([...ids].sort());
  });

  it('is empty for a post without comments and for one that does not exist', async () => {
    await expect(textsOf(await createPost(await createUser()))).resolves.toEqual([]);
    await expect(textsOf(randomUUID())).resolves.toEqual([]);
  });

  it('loads the public author fields only, in one query', async () => {
    const queries: string[] = [];
    const logged = drizzle(pool, {
      schema,
      logger: { logQuery: (query) => queries.push(query) },
    });
    const ada = await createUser('Ada', 'https://evil.example/track.png');
    const alan = await createUser('Alan', 'alan.webp');
    const postId = await createPost(ada);
    await service.create(ada, { postId, text: 'One' });
    await service.create(alan, { postId, text: 'Two' });

    const found = (await new CommentsService(logged, storage).findByPostId({ postId })).items;

    expect(queries).toHaveLength(1);
    expect(queries[0]).not.toMatch(/email/);
    expect(found.map((item) => commentSchema.parse(item))).toEqual(found);
    expect(found.map((item) => item.user)).toStrictEqual([
      { id: ada.id, username: 'Ada', avatar: null },
      { id: alan.id, username: 'Alan', avatar: '/api/uploads/alan.webp' },
    ]);
  });
});

describe('CommentsService.delete', () => {
  it('deletes only that comment, and only once', async () => {
    const ada = await createUser();
    const postId = await createPost(ada);
    const { id } = await service.create(ada, { postId, text: 'Oops' });
    await service.create(ada, { postId, text: 'Kept' });

    await expect(service.delete(ada.id, id)).resolves.toEqual({
      commentId: id,
      commentCount: 1,
    });

    await expect(textsOf(postId)).resolves.toEqual(['Kept']);
    await expect(service.delete(ada.id, id)).rejects.toBeInstanceOf(NotFoundException);
  });

  it("refuses someone else's comment, even under the user's own post", async () => {
    const grace = await createUser('Grace');
    const alan = await createUser('Alan');
    const postId = await createPost(grace);
    const byGrace = await service.create(grace, { postId, text: 'Mine' });
    const byAlan = await service.create(alan, { postId, text: 'Yours' });

    await expect(service.delete(alan.id, byGrace.id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.delete(grace.id, byAlan.id)).rejects.toBeInstanceOf(NotFoundException);

    await expect(db.select().from(comment).where(eq(comment.postId, postId))).resolves.toHaveLength(
      2,
    );
  });
});
