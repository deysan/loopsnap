'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';

import { requestErrorMessage } from '@/lib/api-errors';
import { uploadImage } from '@/lib/photo/upload-image';
import type { CreatePostFormData } from '@/lib/posts/schemas';
import { useTRPC, useTRPCClient } from '@/lib/trpc/client';
import { mapPages } from '@/lib/trpc/pages';

import { CreatePostDialog } from './create-post-dialog';

export const CREATE_POST_FAILED_MESSAGE = 'The post could not be shared. Please try again.';

/**
 * Creating a post from the dashboard: upload the photo, create the post with the stored photo's
 * key, and show it on top of the feed.
 */
export function CreatePost() {
  const trpc = useTRPC();
  const client = useTRPCClient();
  const queryClient = useQueryClient();
  // Both requests in one mutation, so an ended session is handled the same for either.
  const createPost = useMutation({
    mutationFn: async ({ photo, caption }: CreatePostFormData) => {
      const { key } = await uploadImage(photo);
      return client.posts.create.mutate({ image: key, caption });
    },
    onSuccess: async (post) => {
      const feed = trpc.posts.findAll.infiniteQueryKey();
      // A feed request already on its way may have read the posts before this one was stored.
      await queryClient.cancelQueries({ queryKey: feed });
      // The answer is the finished post, so it shows at once, even when the refetch fails. A
      // refetch may have brought it in already.
      queryClient.setQueryData(
        feed,
        (pages) =>
          pages &&
          mapPages(pages, (posts, index) => {
            const others = posts.filter(({ id }) => id !== post.id);
            return index === 0 ? [post, ...others] : others;
          }),
      );
      // Not awaited: the refetch only brings in what other users posted meanwhile.
      void queryClient.invalidateQueries({ queryKey: feed });
      // The author's profile counts one post more.
      void queryClient.invalidateQueries({ queryKey: trpc.users.getUserProfile.queryKey() });
    },
  });

  async function share(data: CreatePostFormData): Promise<void> {
    try {
      await createPost.mutateAsync(data);
    } catch (error) {
      throw new Error(requestErrorMessage(error, CREATE_POST_FAILED_MESSAGE), { cause: error });
    }
  }

  return <CreatePostDialog onShare={share} />;
}
