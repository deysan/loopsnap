import { ConflictException, NotFoundException } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';

import type { Transaction } from '../database/database.tokens.js';
import { requireOwnUpload } from '../uploads/upload-ownership.js';
import { type Animation, animation } from './animations.schema.js';
import { UNKNOWN_LOOP } from './animations.service.js';
import { canBeShared, waitsUntil } from './loop-lifetime.js';

export const NOT_READY = 'This loop is not ready, so it cannot be shared';
export const ALREADY_SHARED = 'This loop has already been shared';
export const NOT_KEPT = 'This loop was not kept, so it can no longer be shared';

/**
 * Closes a finished loop of the user as shared. Call it in the transaction that stores its post: then
 * neither exists without the other. No limit and no switch is asked, because the loop is already made.
 *
 * @returns the loop, with the photo and the files for the post.
 * @throws NotFoundException (404) when the user has no such loop.
 * @throws ConflictException (409) when it does not wait to be shared. The message says why.
 */
export async function closeAsShared(
  tx: Transaction,
  userId: string,
  id: string,
  now: Date,
): Promise<Animation> {
  const isOwn = and(eq(animation.id, id), eq(animation.userId, userId));
  const read = async (): Promise<Animation> => {
    const [loop] = await tx.select().from(animation).where(isOwn);
    if (!loop) throw new NotFoundException(UNKNOWN_LOOP);
    return loop;
  };

  // Before the photo: that of a loop which is over may be deleted, and the loop is the reason to give.
  const loop = await read();
  refuseUnlessWaiting(loop, now);
  await requireOwnUpload(tx, userId, loop.sourceImage);

  const [shared] = await tx
    .update(animation)
    .set({ closedAt: now, closedReason: 'shared' })
    .where(and(isOwn, canBeShared(now)))
    .returning();
  if (shared) return shared;
  // Shared, discarded or closed by the cleanup since it was read.
  refuseUnlessWaiting(await read(), now);
  throw new ConflictException(NOT_KEPT);
}

function refuseUnlessWaiting(loop: Animation, now: Date): void {
  const until = waitsUntil(loop);
  if (until !== null && until > now) return;
  if (loop.status !== 'succeeded') throw new ConflictException(NOT_READY);
  throw new ConflictException(loop.closedReason === 'shared' ? ALREADY_SHARED : NOT_KEPT);
}
