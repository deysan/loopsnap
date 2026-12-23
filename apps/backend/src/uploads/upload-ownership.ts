import { BadRequestException } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';

import type { Database, Transaction } from '../database/database.tokens.js';
import { upload } from './uploads.schema.js';

export const UNKNOWN_IMAGE = 'Unknown image: upload it first';

/**
 * Makes sure this user uploaded the file stored under `key`, so nobody can attach another user's
 * file or a made-up key. Call it in the transaction that stores the new use of the file: the lock
 * keeps the file until then, because `StoriesCleanup` locks the same row before it deletes one.
 *
 * @throws BadRequestException (400) when the user has no such upload.
 */
export async function requireOwnUpload(
  tx: Transaction,
  userId: string,
  key: string,
): Promise<void> {
  const owned = await tx
    .select({ key: upload.key })
    .from(upload)
    .where(and(eq(upload.key, key), eq(upload.userId, userId)))
    // Shared: two posts with the same photo do not wait for each other, only the cleanup does.
    .for('key share');
  if (owned.length === 0) throw new BadRequestException(UNKNOWN_IMAGE);
}

/**
 * Did this user upload the file stored under `key`? For the profile picture, which the auth
 * library writes itself, so the check cannot share a transaction with the write. The file could
 * go in between only if it is the photo of an expired story that is being cleaned up.
 */
export async function isOwnUpload(db: Database, userId: string, key: string): Promise<boolean> {
  const owned = await db.query.upload.findFirst({
    columns: { key: true },
    where: and(eq(upload.key, key), eq(upload.userId, userId)),
  });
  return owned !== undefined;
}
