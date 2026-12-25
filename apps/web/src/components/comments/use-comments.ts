'use client';

import type { Comment } from '@repo/trpc/schemas';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { usePostLists } from '@/components/posts/use-post-lists';
import { TOGGLES_KEY } from '@/components/posts/use-post-toggle';
import { isNotFound } from '@/lib/api-errors';
import { useTRPC, useTRPCClient } from '@/lib/trpc/client';
import { mapPages } from '@/lib/trpc/pages';

/** Keeps a post's comments and its comment count, wherever it is listed, in step after a change. */
function useCommentCache(postId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const list = trpc.comments.findByPostId.infiniteQueryKey({ postId });
  const lists = usePostLists();

  return {
    /**
     * Shows a change the server has made, even when nothing can be read again afterwards.
     *
     * @param change gets the comments of each page; page 0 has the newest ones.
     * @param count how many the post has now, if the server said so. Not counted here: only some of
     *   the comments may be loaded, and posts read meanwhile may count the change already.
     */
    apply: async (
      change: (comments: Comment[], page: number) => Comment[],
      count?: number,
    ): Promise<void> => {
      // Requests already on their way may have read the data before the change.
      await Promise.all([queryClient.cancelQueries({ queryKey: list }), lists.cancel()]);
      queryClient.setQueryData(list, (pages) => pages && mapPages(pages, change));
      if (count !== undefined) lists.update(postId, (post) => ({ ...post, comments: count }));
    },
    /** Reads both again. After a failure too: the change may have been made and its answer lost. */
    refresh: (): void => {
      void queryClient.invalidateQueries({ queryKey: list });
      // `usePostToggle` reads the posts after the last like or save on its way anyway.
      if (queryClient.isMutating({ mutationKey: TOGGLES_KEY }) === 0) lists.refresh();
    },
  };
}

/** Adds a comment to a post. It shows once the server has stored it. */
export function useAddComment(postId: string) {
  const trpc = useTRPC();
  const { apply, refresh } = useCommentCache(postId);

  return useMutation(
    trpc.comments.create.mutationOptions({
      onSuccess: ({ commentCount, ...comment }) =>
        apply((comments, page) => {
          const others = comments.filter(({ id }) => id !== comment.id);
          return page === 0 ? [...others, comment] : others;
        }, commentCount),
      onSettled: refresh,
    }),
  );
}

/** Deletes a comment of the signed-in user, by its id. */
export function useDeleteComment(postId: string) {
  const client = useTRPCClient();
  const { apply, refresh } = useCommentCache(postId);

  return useMutation({
    mutationFn: async (commentId: string) => {
      try {
        return (await client.comments.delete.mutate({ commentId })).commentCount;
      } catch (error) {
        // Already deleted, for example in another tab: that is what the user wants. How many are
        // left comes with the posts that `refresh` reads.
        if (isNotFound(error)) return undefined;
        throw error;
      }
    },
    onSuccess: (commentCount, commentId) =>
      apply((comments) => comments.filter(({ id }) => id !== commentId), commentCount),
    onSettled: refresh,
  });
}
