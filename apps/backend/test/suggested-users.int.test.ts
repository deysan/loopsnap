import { randomUUID } from 'node:crypto';

import { userListSchema } from '@repo/trpc/schemas';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import type { Database } from '../src/database/database.tokens.js';
import * as schema from '../src/database/schema.js';
import { follow, user } from '../src/database/schema.js';
import { LocalStorageProvider } from '../src/storage/local-storage.provider.js';
import { SUGGESTIONS_LIMIT, UsersService } from '../src/users/users.service.js';
import { createFreshDatabase, type FreshDatabase } from './support/fresh-database.js';

// UsersService.getSuggestedUsers in a database of its own: it chooses among all users.

let database: FreshDatabase;
let pool: Pool;
let db: Database;
let service: UsersService;
let created = 0;

beforeAll(async () => {
  database = await createFreshDatabase();
  pool = new Pool({ connectionString: database.url });
  db = drizzle(pool, { schema });
  service = new UsersService(db, new LocalStorageProvider('/nonexistent'));
});

afterEach(async () => {
  await db.delete(user);
});

afterAll(async () => {
  await pool.end();
  await database.drop();
});

/** Each user is a second newer than the one before. */
async function createUser(image: string | null = null): Promise<string> {
  const id = randomUUID();
  const createdAt = new Date(Date.UTC(2026, 0, 1, 0, 0, (created += 1)));
  await db
    .insert(user)
    .values({ id, name: 'Ada', image, bio: 'Hi', email: `ada+${id}@example.com`, createdAt });
  return id;
}

const suggestedTo = async (reader: string) =>
  (await service.getSuggestedUsers(reader)).map(({ id }) => id);

describe('UsersService.getSuggestedUsers', () => {
  it('suggests the most followed first, then the newest, without the reader', async () => {
    const [older, newer, popular] = [await createUser(), await createUser(), await createUser()];
    const reader = await createUser();
    const newest = await createUser();
    await db.insert(follow).values([
      { followerId: older, followingId: popular },
      { followerId: newer, followingId: popular },
      { followerId: popular, followingId: older },
    ]);

    await expect(suggestedTo(reader)).resolves.toEqual([popular, older, newest, newer]);
  });

  it('leaves out whom the reader follows, not who follows the reader', async () => {
    const [reader, followed, follower] = [
      await createUser(),
      await createUser(),
      await createUser(),
    ];
    await db.insert(follow).values([
      { followerId: reader, followingId: followed },
      { followerId: follower, followingId: reader },
    ]);

    await expect(suggestedTo(reader)).resolves.toEqual([follower]);
    // Alone, or following everybody: nobody is left.
    await db.insert(follow).values({ followerId: reader, followingId: follower });
    await expect(suggestedTo(reader)).resolves.toEqual([]);
  });

  it('returns a few users with their public fields only', async () => {
    const reader = await createUser();
    for (let count = 0; count <= SUGGESTIONS_LIMIT; count += 1) await createUser('ada.webp');

    const users = await service.getSuggestedUsers(reader);

    expect(users).toHaveLength(SUGGESTIONS_LIMIT);
    expect(userListSchema.parse(users)).toStrictEqual(users);
    expect(users[0]).toMatchObject({ image: '/api/uploads/ada.webp', bio: 'Hi' });
  });
});
