'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';

import { useTRPC } from '@/lib/trpc/client';

/**
 * Likes a post, or takes the like back: the API has one toggle for both. The feed in the cache
 * changes at once, goes back when the request fails, and is read again after the answer.
 */
export function useLikePost(postId: string): { toggleLike: () => void } {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const feed = trpc.posts.findAll.queryKey();
  // Toggling twice gives the same post, so this both applies a click and undoes it, as long as no
  // feed request has replaced the post in between.
  const flipLike = () =>
    queryClient.setQueryData(feed, (posts) =>
      posts?.map((post) =>
        post.id === postId
          ? { ...post, isLiked: !post.isLiked, likes: post.likes + (post.isLiked ? -1 : 1) }
          : post,
      ),
    );
  const { mutate } = useMutation(
    trpc.posts.likePost.mutationOptions({
      scope: { id: `like-post-${postId}` },
      onMutate: async () => {
        await queryClient.cancelQueries({ queryKey: feed });
        flipLike();
      },
      onError: () => {
        flipLike();
      },
      onSettled: () => {
        // The settling like still counts itself, so 1 means that no other like is in flight.
        if (queryClient.isMutating({ mutationKey: trpc.posts.likePost.mutationKey() }) === 1) {
          void queryClient.invalidateQueries({ queryKey: feed });
        }
      },
    }),
  );

  return { toggleLike: () => mutate({ postId }) };
}
