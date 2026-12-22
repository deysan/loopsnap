import { and, eq } from 'drizzle-orm';

import type { Database } from '../database/database.tokens.js';
import { upload } from './uploads.schema.js';

/**
 * Did this user upload the file stored under `key`? Anything that attaches a file to a post or a
 * profile asks this first, so nobody can use another user's file or a made-up key.
 *
 * A separate read before the write is safe: an upload record disappears only with its user.
 */
export async function isOwnUpload(db: Database, userId: string, key: string): Promise<boolean> {
  const owned = await db.query.upload.findFirst({
    columns: { key: true },
    where: and(eq(upload.key, key), eq(upload.userId, userId)),
  });
  return owned !== undefined;
}
