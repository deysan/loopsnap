'use client';

import { useMutation } from '@tanstack/react-query';

import { useTRPC } from '@/lib/trpc/client';

/**
 * Likes a post, or takes the like back: the API has one toggle for both. The feed in the cache
 * changes at once, goes back when the request fails, and is read again after the answer.
 */
export function useLikePost(postId: string): { toggleLike: () => void } {
  const trpc = useTRPC();
  // The request goes out already, but the feed on screen does not change yet.
  const { mutate } = useMutation(
    trpc.posts.likePost.mutationOptions({
      // TODO(human) 1: `scope`, one per post, so quick clicks on a post are sent one after another.
      // TODO(human) 2: `onMutate`: stop feed requests on their way, then flip this post in the cache.
      // TODO(human) 3: `onError`: undo this click only (two quick clicks may both fail).
      // TODO(human) 4: `onSettled`: read the feed again, but only after the last like in flight.
    }),
  );

  return { toggleLike: () => mutate({ postId }) };
}
