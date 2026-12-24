'use client';

import type { Comment, Post } from '@repo/trpc/schemas';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { isNotFound } from '@/lib/api-errors';
import { useTRPC, useTRPCClient } from '@/lib/trpc/client';

/** Keeps a post's comments and its comment count, wherever it is listed, in step after a change. */
function useCommentCache(postId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const list = trpc.comments.findByPostId.queryKey({ postId });
  // The feed, and the posts of every user.
  const lists = { queryKey: trpc.posts.findAll.queryKey() };

  return {
    /** Shows a change the server has made, even when nothing can be read again afterwards. */
    apply: async (change: (comments: Comment[]) => Comment[]): Promise<void> => {
      // Requests already on their way may have read the data before the change.
      await Promise.all([
        queryClient.cancelQueries({ queryKey: list }),
        queryClient.cancelQueries(lists),
      ]);
      const comments = queryClient.setQueryData(list, (current) => current && change(current));
      if (!comments) return;
      // The length, not one more or less: posts read meanwhile may count the change already.
      queryClient.setQueriesData<Post[]>(lists, (posts) =>
        posts?.map((post) => (post.id === postId ? { ...post, comments: comments.length } : post)),
      );
    },
    /** Reads both again. After a failure too: the change may have been made and its answer lost. */
    refresh: (): void => {
      void queryClient.invalidateQueries({ queryKey: list });
      // `useLikePost` reads the posts after the last like on its way anyway.
      if (queryClient.isMutating({ mutationKey: trpc.posts.likePost.mutationKey() }) === 0) {
        void queryClient.invalidateQueries(lists);
      }
    },
  };
}

/** Adds a comment to a post. It shows once the server has stored it. */
export function useAddComment(postId: string) {
  const trpc = useTRPC();
  const { apply, refresh } = useCommentCache(postId);

  return useMutation(
    trpc.comments.create.mutationOptions({
      onSuccess: (comment) =>
        apply((comments) => [...comments.filter(({ id }) => id !== comment.id), comment]),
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
        await client.comments.delete.mutate({ commentId });
      } catch (error) {
        // Already deleted, for example in another tab: that is what the user wants.
        if (!isNotFound(error)) throw error;
      }
    },
    onSuccess: (_result, commentId) =>
      apply((comments) => comments.filter(({ id }) => id !== commentId)),
    onSettled: refresh,
  });
}
