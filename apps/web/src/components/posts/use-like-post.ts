'use client';

import type { Post } from '@repo/trpc/schemas';
import { useMutation, useMutationState, useQueryClient } from '@tanstack/react-query';

import { useTRPC, useTRPCClient } from '@/lib/trpc/client';

/** A click on a heart: what the user wants the post to be, not "the other way round". */
type Like = { postId: string; isLiked: boolean };

/** The post once the reader likes it, or does not. Doing it twice changes nothing. */
function withLike(post: Post, isLiked: boolean): Post {
  if (post.isLiked === isLiked) return post;
  return { ...post, isLiked, likes: post.likes + (isLiked ? 1 : -1) };
}

/**
 * The posts as the server knows them, plus the likes that are still on their way. Computed for each
 * render instead of written into the cache: the posts can be read again at any moment, and a like
 * that fails has nothing to undo.
 */
export function useWithPendingLikes(posts: Post[] | undefined): Post[] | undefined {
  const trpc = useTRPC();
  const pending = useMutationState({
    filters: { mutationKey: trpc.posts.likePost.mutationKey(), status: 'pending' },
    select: (mutation) => mutation.state.variables as Like,
  });
  if (pending.length === 0) return posts;

  // Oldest first, so the last click on a post wins.
  const wanted = new Map(pending.map(({ postId, isLiked }) => [postId, isLiked]));
  return posts?.map((post) => withLike(post, wanted.get(post.id) ?? post.isLiked));
}

/**
 * Likes a post, or takes the like back: the API has one toggle for both. `useWithPendingLikes`
 * shows the click at once. After the answer, every cached list of posts gets it and is read again.
 */
export function useLikePost(post: Pick<Post, 'id' | 'isLiked'>): {
  toggleLike: () => void;
  /** Why the last click failed. */
  error: unknown;
} {
  const trpc = useTRPC();
  const client = useTRPCClient();
  const queryClient = useQueryClient();
  // The feed, and the posts of every user.
  const lists = { queryKey: trpc.posts.findAll.queryKey() };
  const mutationKey = trpc.posts.likePost.mutationKey();

  const { mutate, error } = useMutation({
    mutationKey,
    // The clicks on one post are sent one after another.
    scope: { id: `like-post-${post.id}` },
    mutationFn: async ({ postId, isLiked }: Like) => {
      const answer = await client.posts.likePost.mutate({ postId });
      // The toggle went the wrong way: the server did not have what this page showed. An earlier
      // click may have failed, or the post was liked in another tab. Once more makes it right.
      return answer.isLiked === isLiked ? answer : client.posts.likePost.mutate({ postId });
    },
    onSuccess: async ({ isLiked }, { postId }) => {
      // A request already on its way may have read the posts before the like.
      await queryClient.cancelQueries(lists);
      queryClient.setQueriesData<Post[]>(lists, (posts) =>
        posts?.map((item) => (item.id === postId ? withLike(item, isLiked) : item)),
      );
    },
    // After a failure too: the like may have arrived and its answer got lost.
    onSettled: () => {
      // The settling like still counts itself, so 1 means that no other like is in flight. The last
      // one reads the posts for all of them.
      if (queryClient.isMutating({ mutationKey }) === 1) void queryClient.invalidateQueries(lists);
    },
  });

  const toggleLike = () => {
    // Asks the cache, not the last render: a second click may come before it.
    const last = queryClient
      .getMutationCache()
      .findAll({ mutationKey, status: 'pending' })
      .map((mutation) => mutation.state.variables as Like)
      .findLast(({ postId }) => postId === post.id);
    mutate({ postId: post.id, isLiked: !(last ?? post).isLiked });
  };

  return { toggleLike, error };
}
