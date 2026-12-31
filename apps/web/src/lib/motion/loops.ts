import type { Animation } from '@repo/trpc/schemas';

/** The loop is not finished: its status will change by itself. */
export const isBeingMade = ({ status }: Animation): boolean =>
  status === 'queued' || status === 'processing';

/** The loop is finished and waits for its user to share or discard it. */
export const isReady = ({ status, closedReason }: Animation): boolean =>
  status === 'succeeded' && closedReason === null;

/** A user has at most one open loop. Until it is closed, no other one can be started. */
export const isOpenLoop = (loop: Animation): boolean => isBeingMade(loop) || isReady(loop);

/** The loop ended without a post and without a failure: canceled, discarded, or not kept any longer. */
export const isDropped = ({ status, closedReason }: Animation): boolean =>
  status === 'canceled' || closedReason === 'discarded' || closedReason === 'expired';

/**
 * The later of two answers about one loop, whichever came first: a loop only goes forward, from the
 * queue to its end, and is then closed.
 */
export function laterOf(first: Animation, second: Animation): Animation {
  return progressOf(first) > progressOf(second) ? first : second;
}

function progressOf(loop: Animation): number {
  if (loop.closedReason !== null) return 3;
  if (!isBeingMade(loop)) return 2;
  return loop.status === 'processing' ? 1 : 0;
}
