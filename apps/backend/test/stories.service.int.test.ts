import { randomUUID } from 'node:crypto';

import { BadRequestException } from '@nestjs/common';
import { storyGroupListSchema, storySchema } from '@repo/trpc/schemas';
import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import type { Database } from '../src/database/database.tokens.js';
import * as schema from '../src/database/schema.js';
import { follow, story, upload, user } from '../src/database/schema.js';
import { LocalStorageProvider } from '../src/storage/local-storage.provider.js';
import { StoriesService, STORY_GROUPS_LIMIT } from '../src/stories/stories.service.js';
import { createFreshDatabase, type FreshDatabase } from './support/fresh-database.js';

// StoriesService against PostgreSQL, in a database of its own: every test starts without users.

const DAY = 24 * 60 * 60 * 1000;

let database: FreshDatabase;
let pool: Pool;
let db: Database;
let service: StoriesService;
// Only `publicUrl` is used here; nothing is written to this folder.
const storage = new LocalStorageProvider('/nonexistent');

beforeAll(async () => {
  database = await createFreshDatabase();
  pool = new Pool({ connectionString: database.url });
  db = drizzle(pool, { schema });
  service = new StoriesService(db, storage);
});

afterEach(async () => {
  vi.useRealTimers();
  await db.delete(user);
});

afterAll(async () => {
  await pool.end();
  await database.drop();
});

async function createUser(name = 'Ada', image: string | null = null): Promise<string> {
  const id = randomUUID();
  await db.insert(user).values({ id, name, image, email: `ada+${id}@example.com` });
  return id;
}

async function uploadBy(userId: string): Promise<string> {
  const key = `${randomUUID()}.webp`;
  await db.insert(upload).values({ key, userId });
  return key;
}

/** Only the date: the database driver needs its real timers. */
const setClock = (now: Date | number) => vi.useFakeTimers({ toFake: ['Date'], now });

describe('StoriesService.create', () => {
  it('stores a story that expires exactly 24 hours later', async () => {
    const now = new Date('2026-12-23T10:00:00.123Z');
    setClock(now);
    const ada = await createUser();
    const image = await uploadBy(ada);

    const created = await service.create(ada, { image });

    expect(storySchema.parse(created)).toEqual(created);
    expect(created).toMatchObject({
      image: `/api/uploads/${image}`,
      createdAt: '2026-12-23T10:00:00.123Z',
      expiresAt: '2026-12-24T10:00:00.123Z',
    });
    await expect(service.getStories(ada)).resolves.toMatchObject([
      { userId: ada, stories: [created] },
    ]);
  });

  it("refuses someone else's photo and an unknown one, saving nothing", async () => {
    const ada = await createUser();
    const image = await uploadBy(await createUser('Grace'));

    for (const key of [image, `${randomUUID()}.webp`]) {
      await expect(service.create(ada, { image: key })).rejects.toBeInstanceOf(BadRequestException);
    }

    await expect(db.select().from(story)).resolves.toEqual([]);
  });
});

describe('StoriesService.getStories', () => {
  it('has the stories of followed users and the own ones, in the direction of the follow', async () => {
    const [ada, grace, alan] = [await createUser(), await createUser(), await createUser()];
    for (const id of [ada, grace, alan]) await service.create(id, { image: await uploadBy(id) });
    const ownersFor = async (reader: string) =>
      (await service.getStories(reader)).map(({ userId }) => userId);
    await expect(ownersFor(ada)).resolves.toEqual([ada]);

    await db.insert(follow).values({ followerId: ada, followingId: grace });

    await expect(ownersFor(ada)).resolves.toEqual([grace, ada]);
    await expect(ownersFor(grace)).resolves.toEqual([grace]);

    await db.delete(follow);
    await expect(ownersFor(ada)).resolves.toEqual([ada]);
  });

  it('puts the user with the newest story first, and the oldest story of a user first', async () => {
    const grace = await createUser('Grace');
    const alan = await createUser('Alan');
    await db.insert(follow).values({ followerId: grace, followingId: alan });
    const image = 'a.webp';
    const at = Date.now();
    const expiresAt = new Date(at + DAY);
    // Stored out of order, so the order cannot come from the inserts.
    const rows = await db
      .insert(story)
      .values([
        { userId: grace, image, expiresAt, createdAt: new Date(at - 1_000) },
        { userId: alan, image, expiresAt, createdAt: new Date(at - 2_000) },
        { userId: grace, image, expiresAt, createdAt: new Date(at - 3_000) },
      ])
      .returning();

    const groups = await service.getStories(grace);

    expect(groups.map(({ userId }) => userId)).toEqual([grace, alan]);
    expect(groups[0]?.stories.map(({ id }) => id)).toEqual([rows[2]?.id, rows[0]?.id]);
    expect(groups[1]?.stories.map(({ id }) => id)).toEqual([rows[1]?.id]);
  });

  it('orders stories with the same creation time by id', async () => {
    const ada = await createUser();
    const createdAt = new Date();
    const expiresAt = new Date(createdAt.getTime() + DAY);
    const ids = [randomUUID(), randomUUID(), randomUUID()];
    await db
      .insert(story)
      .values(ids.map((id) => ({ id, userId: ada, image: 'a.webp', createdAt, expiresAt })));

    const [group] = await service.getStories(ada);

    expect(group?.stories.map(({ id }) => id)).toEqual([...ids].sort());
  });

  it("has only the newest users when there are many, and always the reader's own stories", async () => {
    const reader = await createUser();
    const at = Date.now();
    const rows = [{ id: reader, minutes: 0 }];
    for (let minutes = 1; minutes <= STORY_GROUPS_LIMIT; minutes += 1) {
      const id = await createUser();
      await db.insert(follow).values({ followerId: reader, followingId: id });
      rows.push({ id, minutes });
    }
    const expiresAt = new Date(at + 60_000);
    await db.insert(story).values(
      rows.flatMap(({ id, minutes }) =>
        // Two each, so that a limit of stories instead of users would be noticed.
        [0, 1].map((second) => ({
          userId: id,
          image: 'a.webp',
          createdAt: new Date(at - 3_600_000 + minutes * 60_000 + second * 1_000),
          expiresAt,
        })),
      ),
    );

    const groups = await service.getStories(reader);

    expect(groups).toHaveLength(STORY_GROUPS_LIMIT);
    expect(groups.every(({ stories }) => stories.length === 2)).toBe(true);
    // The user with the oldest story is left out, not the reader, whose story is older still.
    const left = rows.filter(({ minutes }) => minutes !== 1).map(({ id }) => id);
    expect(groups.map(({ userId }) => userId)).toEqual(left.reverse());
  });

  it('drops a story at the moment it expires', async () => {
    const start = Date.now();
    setClock(start);
    const ada = await createUser();
    await service.create(ada, { image: await uploadBy(ada) });

    setClock(start + DAY - 1);
    await expect(service.getStories(ada)).resolves.toHaveLength(1);
    setClock(start + DAY);
    await expect(service.getStories(ada)).resolves.toEqual([]);
  });

  it('loads the public user fields only, in one query', async () => {
    const queries: string[] = [];
    const logged = drizzle(pool, {
      schema,
      logger: { logQuery: (query) => queries.push(query) },
    });
    const ada = await createUser('Ada', 'https://evil.example/track.png');
    const alan = await createUser('Alan', 'alan.webp');
    await db.insert(follow).values({ followerId: ada, followingId: alan });
    await service.create(ada, { image: await uploadBy(ada) });
    await service.create(alan, { image: await uploadBy(alan) });

    const groups = await new StoriesService(logged, storage).getStories(ada);

    expect(queries).toHaveLength(1);
    expect(queries[0]).not.toMatch(/email/);
    expect(storyGroupListSchema.parse(groups)).toEqual(groups);
    expect(groups).toMatchObject([
      { userId: alan, username: 'Alan', avatar: '/api/uploads/alan.webp' },
      { userId: ada, username: 'Ada', avatar: null },
    ]);
  });
});

describe('story table', () => {
  it("deletes a user's stories with the user, and nobody else's", async () => {
    const leaving = await createUser();
    const staying = await createUser();
    await service.create(leaving, { image: await uploadBy(leaving) });
    await service.create(staying, { image: await uploadBy(staying) });

    await db.delete(user).where(eq(user.id, leaving));

    expect((await db.select().from(story)).map(({ userId }) => userId)).toEqual([staying]);
  });

  it.each([
    ['story_expires_at_idx', sql`select id from story where expires_at > now()`],
    ['story_user_id_idx', sql`select id from story where user_id = 'someone'`],
    ['story_image_idx', sql`select id from story where image = 'a.webp'`],
    ['post_image_idx', sql`select id from post where image = 'a.webp'`],
    ['user_image_idx', sql`select id from "user" where image = 'a.webp'`],
  ])('is read through %s', async (index, query) => {
    const plan = await db.transaction(async (tx) => {
      // The tables are tiny, so costs alone would pick a sequential scan.
      await tx.execute(sql`select set_config('enable_seqscan', 'off', true)`);
      const { rows } = await tx.execute<{ 'QUERY PLAN': string }>(sql`explain ${query}`);
      return rows.map((row) => row['QUERY PLAN']).join('\n');
    });

    expect(plan).toContain(index);
  });
});
