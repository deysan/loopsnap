import { imageKeySchema } from '@repo/trpc/schemas';
import { APIError } from 'better-auth/api';

import type { Database } from '../database/database.tokens.js';
import type { StorageProvider } from '../storage/storage.provider.js';
import { isOwnUpload } from '../uploads/upload-ownership.js';

export const INVALID_AVATAR = 'The profile picture must be a photo you uploaded';

/**
 * Better Auth stores any value as a user's `image`. Ours is the storage key of a photo the user
 * uploaded: an address on another website would load in every reader's browser, and one that
 * cannot be shown would break the feed for everybody.
 *
 * @param userId the user the picture is for; undefined when there is none yet (sign-up).
 * @throws APIError (400) for anything but no picture or the user's own upload.
 */
export async function assertOwnAvatar(
  db: Database,
  userId: string | undefined,
  image: unknown,
): Promise<void> {
  // Undefined: the write is not about the picture. Null: the user has none.
  if (image === undefined || image === null) return;

  const key = imageKeySchema.safeParse(image);
  if (key.success && userId !== undefined && (await isOwnUpload(db, userId, key.data))) return;

  throw new APIError('BAD_REQUEST', { message: INVALID_AVATAR });
}

/**
 * The address of a user's picture, or null when they have none. A value that is not a storage key
 * (stored before `assertOwnAvatar` existed) counts as none.
 */
export function avatarUrl(
  image: string | null | undefined,
  storage: Pick<StorageProvider, 'publicUrl'>,
): string | null {
  const key = imageKeySchema.safeParse(image);
  return key.success ? storage.publicUrl(key.data) : null;
}
