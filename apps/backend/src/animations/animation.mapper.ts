import type { Animation, AnimationFiles } from '@repo/trpc/schemas';

import type { StorageProvider } from '../storage/storage.provider.js';
import type { Animation as AnimationRow } from './animations.schema.js';
import { waitsUntil } from './loop-lifetime.js';

type Addresses = Pick<StorageProvider, 'publicUrl'>;

/** The storage keys of a loop. All three are there, or none. */
export type LoopKeys = Pick<AnimationRow, 'mp4Key' | 'gifKey' | 'posterKey'>;

/** The addresses of the files of a loop, or null when there are none. */
export function toFiles(
  { mp4Key, gifKey, posterKey }: LoopKeys,
  storage: Addresses,
): AnimationFiles | null {
  if (mp4Key === null || gifKey === null || posterKey === null) return null;
  return {
    video: storage.publicUrl(mp4Key),
    gif: storage.publicUrl(gifKey),
    poster: storage.publicUrl(posterKey),
  };
}

/**
 * A stored loop as its author sees it (`animationSchema`). The only place that shapes one. The error,
 * the provider and the prices stay here.
 *
 * A loop that has waited too long is `expired` at once, also when no cleanup has closed it yet.
 */
export function toAnimation(row: AnimationRow, now: Date, storage: Addresses): Animation {
  const until = waitsUntil(row);
  const isExpired = until !== null && until <= now;
  const closedReason = isExpired ? 'expired' : row.closedReason;
  // The files of a discarded or expired loop can still be there: the cleanup deletes them later.
  const hasFiles = closedReason === null || closedReason === 'shared';
  return {
    id: row.id,
    status: row.status,
    preset: row.preset,
    prompt: row.prompt,
    image: storage.publicUrl(row.sourceImage),
    imageKey: row.sourceImage,
    files: hasFiles ? toFiles(row, storage) : null,
    closedReason,
    createdAt: row.createdAt.toISOString(),
    expiresAt: isExpired ? null : (until?.toISOString() ?? null),
  };
}
