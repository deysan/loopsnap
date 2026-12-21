import { randomUUID } from 'node:crypto';

import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { DatabaseError, Pool } from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import type { Database } from '../src/database/database.tokens.js';
import * as schema from '../src/database/schema.js';
import { upload, user } from '../src/database/schema.js';

// The upload table as the committed migrations create it (the global setup applies them).

let pool: Pool;
let db: Database;

beforeAll(() => {
  pool = new Pool({ connectionString: inject('databaseUrl') });
  db = drizzle(pool, { schema });
});

afterAll(async () => {
  await pool.end();
});

async function createUser(): Promise<string> {
  const id = randomUUID();
  await db.insert(user).values({ id, name: 'Ada', email: `ada+${id}@example.com` });
  return id;
}

const freshKey = (): string => `${randomUUID()}.webp`;

/** The PostgreSQL error code behind a failed Drizzle query. */
async function errorCode(query: Promise<unknown>): Promise<string | undefined> {
  const error: unknown = await query.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  const cause = error instanceof Error ? error.cause : undefined;
  return cause instanceof DatabaseError ? cause.code : undefined;
}

describe('upload table', () => {
  it('records a key with its uploader and the time', async () => {
    const userId = await createUser();
    const key = freshKey();
    const [row] = await db.insert(upload).values({ key, userId }).returning();
    expect(row).toMatchObject({ key, userId });
    expect(row?.createdAt).toBeInstanceOf(Date);
  });

  it('refuses the same key twice', async () => {
    const userId = await createUser();
    const key = freshKey();
    await db.insert(upload).values({ key, userId });
    // 23505: unique_violation (the primary key).
    expect(await errorCode(db.insert(upload).values({ key, userId }))).toBe('23505');
  });

  it('refuses an uploader that does not exist', async () => {
    // 23503: foreign_key_violation.
    expect(await errorCode(db.insert(upload).values({ key: freshKey(), userId: 'nobody' }))).toBe(
      '23503',
    );
  });

  it("removes a user's upload records with the user", async () => {
    const userId = await createUser();
    const key = freshKey();
    await db.insert(upload).values({ key, userId });
    await db.delete(user).where(eq(user.id, userId));
    expect(await db.select().from(upload).where(eq(upload.key, key))).toEqual([]);
  });
});
