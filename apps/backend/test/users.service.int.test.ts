import { randomUUID } from 'node:crypto';

import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { userListSchema, userProfileSchema } from '@repo/trpc/schemas';
import { DrizzleQueryError, eq, or } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { DatabaseError, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import type { Database } from '../src/database/database.tokens.js';
import * as schema from '../src/database/schema.js';
import { follow, post, user } from '../src/database/schema.js';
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
    ['follower_id', 'follow_follower_id_created_at_idx', 'following_id'],
    ['following_id', 'follow_following_id_created_at_idx', 'follower_id'],
  ])('is listed by %s through %s, without sorting', async (column, indexName, id) => {
    // The test table is tiny, so the planner would read all of it if it could.
    const plan = await db.transaction(async (tx) => {
      await tx.execute('set local enable_seqscan = off');
      await tx.execute('set local enable_bitmapscan = off');
      const { rows } = await tx.execute<{ 'QUERY PLAN': string }>(
        `explain select * from follow where ${column} = 'someone' order by created_at desc, ${id} desc limit 10`,
      );
      return rows.map((row) => row['QUERY PLAN']).join('\n');
    });

    expect(plan).toContain(indexName);
    expect(plan).not.toContain('Sort');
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

    expect(idsOf((await service.getFollowers({ userId: ada }, ada)).items)).toEqual([alan, grace]);
    expect(idsOf((await service.getFollowing({ userId: alan }, ada)).items)).toEqual([grace, ada]);
    await expect(service.getFollowing({ userId: ada }, ada)).resolves.toEqual({
      items: [],
      nextCursor: null,
    });
    await expect(service.getFollowers({ userId: alan }, ada)).resolves.toEqual({
      items: [],
      nextCursor: null,
    });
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

    expect(idsOf((await service.getFollowers({ userId: ada }, ada)).items)).toEqual(expected);
    expect(idsOf((await service.getFollowing({ userId: ada }, ada)).items)).toEqual(expected);
  });

  it('are empty for a user who does not exist', async () => {
    const ada = await createUser();
    await expect(service.getFollowers({ userId: randomUUID() }, ada)).resolves.toEqual({
      items: [],
      nextCursor: null,
    });
    await expect(service.getFollowing({ userId: randomUUID() }, ada)).resolves.toEqual({
      items: [],
      nextCursor: null,
    });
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

    const followers = (await logged.getFollowers({ userId: ada }, ada)).items;
    const following = (await logged.getFollowing({ userId: alan }, ada)).items;

    expect(queries).toHaveLength(2);
    for (const query of queries) expect(query).not.toMatch(/email/);
    expect(userListSchema.parse(followers)).toStrictEqual(followers);
    expect(followers).toStrictEqual([
      { id: alan, name: 'Alan', image: '/api/uploads/alan.webp', bio: null, isFollowing: true },
    ]);
    expect(following).toStrictEqual([
      { id: ada, name: 'Ada', image: null, bio: null, isFollowing: false },
    ]);
  });
});

describe('UsersService lists for a reader', () => {
  it('tell the reader whom they follow, whoever the list is about', async () => {
    const [ada, alan, grace, reader] = [
      await createUser('Ada'),
      await createUser('Alan'),
      await createUser('Grace'),
      await createUser('Reader'),
    ];
    await db.update(user).set({ bio: 'Computers' }).where(eq(user.id, alan));
    await service.follow(alan, ada);
    await service.follow(grace, ada);
    await service.follow(reader, alan);

    const followers = (await service.getFollowers({ userId: ada }, reader)).items;

    expect(followers).toMatchObject([
      { id: grace, bio: null, isFollowing: false },
      { id: alan, bio: 'Computers', isFollowing: true },
    ]);
    // Alan follows Ada, not the other way round.
    expect((await service.getFollowing({ userId: reader }, ada)).items).toMatchObject([
      { id: alan, isFollowing: false },
    ]);
  });
});

describe('UsersService.getUserProfile', () => {
  it('counts posts, followers and followed users apart', async () => {
    const [ada, alan, grace, bob] = [
      await createUser('Ada', 'ada.webp'),
      await createUser(),
      await createUser(),
      await createUser(),
    ];
    // Different numbers everywhere: a join would multiply them, a wrong column would swap them.
    await db.insert(post).values([
      { userId: ada, image: 'one.webp', caption: 'One' },
      { userId: ada, image: 'two.webp', caption: 'Two' },
      { userId: alan, image: 'three.webp', caption: 'Not hers' },
    ]);
    for (const follower of [alan, grace, bob]) await service.follow(follower, ada);
    await service.follow(ada, alan);
    await db
      .update(user)
      .set({ bio: 'Notes on the engine', website: 'https://ada.example' })
      .where(eq(user.id, ada));

    const profile = await service.getUserProfile(ada, alan);

    expect(userProfileSchema.parse(profile)).toStrictEqual(profile);
    expect(profile).toStrictEqual({
      id: ada,
      name: 'Ada',
      image: '/api/uploads/ada.webp',
      bio: 'Notes on the engine',
      website: 'https://ada.example',
      postCount: 2,
      followerCount: 3,
      followingCount: 1,
      isFollowing: true,
    });
  });

  it('is about the reader only where it says so', async () => {
    const [ada, alan, bob] = [await createUser(), await createUser(), await createUser()];
    await service.follow(alan, ada);

    const forAlan = await service.getUserProfile(ada, alan);

    expect(forAlan.isFollowing).toBe(true);
    for (const reader of [bob, ada]) {
      await expect(service.getUserProfile(ada, reader)).resolves.toEqual({
        ...forAlan,
        isFollowing: false,
      });
    }
  });

  it('is empty for a new user, and a 404 for nobody', async () => {
    const ada = await createUser();

    await expect(service.getUserProfile(ada, ada)).resolves.toMatchObject({
      image: null,
      bio: null,
      website: null,
      postCount: 0,
      followerCount: 0,
      followingCount: 0,
    });
    await expect(service.getUserProfile(randomUUID(), ada)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('is one query, which never reads the email', async () => {
    const queries: string[] = [];
    const logged = new UsersService(
      drizzle(pool, { schema, logger: { logQuery: (query) => queries.push(query) } }),
      storage,
    );
    const ada = await createUser();

    await logged.getUserProfile(ada, ada);

    expect(queries).toHaveLength(1);
    expect(queries[0]).not.toMatch(/email/);
  });
});
