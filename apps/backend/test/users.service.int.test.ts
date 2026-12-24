import { randomUUID } from 'node:crypto';

import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { userListSchema } from '@repo/trpc/schemas';
import { DrizzleQueryError, eq, or } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { DatabaseError, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import type { Database } from '../src/database/database.tokens.js';
import * as schema from '../src/database/schema.js';
import { follow, user } from '../src/database/schema.js';
import { LocalStorageProvider } from '../src/storage/local-storage.provider.js';
import { UsersService } from '../src/users/users.service.js';

// The follow table and UsersService against PostgreSQL. Each test uses users of its own.

let pool: Pool;
let db: Database;
let service: UsersService;
// Only `publicUrl` is used here; nothing is written to this folder.
const storage = new LocalStorageProvider('/nonexistent');

beforeAll(() => {
  pool = new Pool({ connectionString: inject('databaseUrl') });
  db = drizzle(pool, { schema });
  service = new UsersService(db, storage);
});

afterAll(async () => {
  await pool.end();
});

/** A user with an email the API must never return. */
async function createUser(name = 'Ada', image: string | null = null): Promise<string> {
  const id = randomUUID();
  await db.insert(user).values({ id, name, image, email: `ada+${id}@example.com` });
  return id;
}

const followsOf = (userId: string) =>
  db
    .select({ followerId: follow.followerId, followingId: follow.followingId })
    .from(follow)
    .where(or(eq(follow.followerId, userId), eq(follow.followingId, userId)));

const idsOf = (users: { id: string }[]) => users.map(({ id }) => id);

/** The PostgreSQL error behind a failed insert. */
async function insertError(followerId: string, followingId: string): Promise<DatabaseError> {
  const error: unknown = await db
    .insert(follow)
    .values({ followerId, followingId })
    .then(
      () => undefined,
      (reason: unknown) => reason,
    );
  const cause = error instanceof Error ? error.cause : undefined;
  if (!(cause instanceof DatabaseError)) throw new Error('expected a database error', { cause });
  return cause;
}

describe('follow table', () => {
  it('refuses a second follow, a follow of oneself and unknown users', async () => {
    const [ada, alan] = [await createUser(), await createUser()];
    await db.insert(follow).values({ followerId: ada, followingId: alan });

    expect((await insertError(ada, alan)).constraint).toBe('follow_pk');
    expect((await insertError(ada, ada)).constraint).toBe('follow_not_self');
    // UsersService.follow recognises an unknown user by this name.
    expect((await insertError(ada, randomUUID())).constraint).toBe(
      'follow_following_id_user_id_fk',
    );
    expect((await insertError(randomUUID(), ada)).constraint).toBe('follow_follower_id_user_id_fk');
  });

  it('deletes the follows of a user in both directions with the user', async () => {
    const [leaving, ada, alan] = [await createUser(), await createUser(), await createUser()];
    await db.insert(follow).values([
      { followerId: leaving, followingId: ada },
      { followerId: ada, followingId: leaving },
      { followerId: alan, followingId: ada },
    ]);

    await db.delete(user).where(eq(user.id, leaving));

    expect(await followsOf(leaving)).toEqual([]);
    expect(await followsOf(ada)).toEqual([{ followerId: alan, followingId: ada }]);
  });

  it.each([
    ['follower_id', 'follow_pk'],
    ['following_id', 'follow_following_id_idx'],
  ])('is searched by %s through %s', async (column, indexName) => {
    // The test table is tiny, so the planner would read all of it if it could.
    const plan = await db.transaction(async (tx) => {
      await tx.execute('set local enable_seqscan = off');
      const { rows } = await tx.execute<{ 'QUERY PLAN': string }>(
        `explain select * from follow where ${column} = 'someone'`,
      );
      return rows.map((row) => row['QUERY PLAN']).join('\n');
    });

    expect(plan).toContain(indexName);
  });
});

describe('UsersService.follow', () => {
  it('stores a follow in one direction only', async () => {
    const [ada, alan] = [await createUser(), await createUser()];

    await expect(service.follow(ada, alan)).resolves.toEqual({ isFollowing: true });

    expect(await followsOf(ada)).toEqual([{ followerId: ada, followingId: alan }]);
  });

  it('refuses oneself, an unknown user and a second follow', async () => {
    const [ada, alan] = [await createUser(), await createUser()];
    await service.follow(ada, alan);

    await expect(service.follow(ada, ada)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.follow(ada, randomUUID())).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.follow(ada, alan)).rejects.toBeInstanceOf(ConflictException);

    expect(await followsOf(ada)).toHaveLength(1);
  });

  it('does not blame the followed user when the follower is the one missing', async () => {
    const ada = await createUser();

    await expect(service.follow(randomUUID(), ada)).rejects.toBeInstanceOf(DrizzleQueryError);
  });

  it('lets exactly one of ten requests at once succeed', async () => {
    const [ada, alan] = [await createUser(), await createUser()];

    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () => service.follow(ada, alan)),
    );

    const refused = results.filter((result) => result.status === 'rejected');
    expect(refused).toHaveLength(9);
    for (const { reason } of refused) expect(reason).toBeInstanceOf(ConflictException);
    expect(await followsOf(ada)).toHaveLength(1);
  });
});

describe('UsersService.unfollow', () => {
  it('deletes only that follow, and only once', async () => {
    const [ada, alan, grace] = [await createUser(), await createUser(), await createUser()];
    await service.follow(ada, alan);
    await service.follow(alan, ada);
    await service.follow(ada, grace);

    await expect(service.unfollow(ada, alan)).resolves.toEqual({ isFollowing: false });

    expect(await followsOf(alan)).toEqual([{ followerId: alan, followingId: ada }]);
    expect(await followsOf(grace)).toHaveLength(1);
    await expect(service.unfollow(ada, alan)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('UsersService lists', () => {
  it('list the right side of a follow, the newest first', async () => {
    const [ada, alan, grace] = [await createUser(), await createUser(), await createUser()];
    const at = Date.now();
    // Stored out of order, so the order cannot come from the inserts.
    await db.insert(follow).values([
      { followerId: alan, followingId: ada, createdAt: new Date(at + 1_000) },
      { followerId: grace, followingId: ada, createdAt: new Date(at) },
      { followerId: alan, followingId: grace, createdAt: new Date(at + 2_000) },
    ]);

    expect(idsOf(await service.getFollowers(ada))).toEqual([alan, grace]);
    expect(idsOf(await service.getFollowing(alan))).toEqual([grace, ada]);
    await expect(service.getFollowing(ada)).resolves.toEqual([]);
    await expect(service.getFollowers(alan)).resolves.toEqual([]);
  });

  it('order follows of the same moment by user id', async () => {
    const ada = await createUser();
    const others = [await createUser(), await createUser(), await createUser()];
    const createdAt = new Date();
    await db.insert(follow).values(
      others.flatMap((id) => [
        { followerId: id, followingId: ada, createdAt },
        { followerId: ada, followingId: id, createdAt },
      ]),
    );
    const expected = [...others].sort().reverse();

    expect(idsOf(await service.getFollowers(ada))).toEqual(expected);
    expect(idsOf(await service.getFollowing(ada))).toEqual(expected);
  });

  it('are empty for a user who does not exist', async () => {
    await expect(service.getFollowers(randomUUID())).resolves.toEqual([]);
    await expect(service.getFollowing(randomUUID())).resolves.toEqual([]);
  });

  it('load the public fields only, each list in one query', async () => {
    const queries: string[] = [];
    const logged = new UsersService(
      drizzle(pool, { schema, logger: { logQuery: (query) => queries.push(query) } }),
      storage,
    );
    const ada = await createUser('Ada', 'https://evil.example/track.png');
    const alan = await createUser('Alan', 'alan.webp');
    await service.follow(ada, alan);
    await service.follow(alan, ada);

    const followers = await logged.getFollowers(ada);
    const following = await logged.getFollowing(alan);

    expect(queries).toHaveLength(2);
    for (const query of queries) expect(query).not.toMatch(/email/);
    expect(userListSchema.parse(followers)).toStrictEqual(followers);
    expect(followers).toStrictEqual([{ id: alan, name: 'Alan', image: '/api/uploads/alan.webp' }]);
    expect(following).toStrictEqual([{ id: ada, name: 'Ada', image: null }]);
  });
});
