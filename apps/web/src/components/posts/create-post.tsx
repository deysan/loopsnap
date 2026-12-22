'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';

import type { CreatePostFormData } from '@/lib/posts/schemas';
import { uploadImage } from '@/lib/posts/upload-image';
import { useTRPC } from '@/lib/trpc/client';
import { trpcErrorMessage } from '@/lib/trpc/errors';

import { CreatePostDialog } from './create-post-dialog';

export const CREATE_POST_FAILED_MESSAGE = 'The post could not be shared. Please try again.';

/**
 * Creating a post from the dashboard: upload the photo, create the post with the stored photo's
 * key, and show it on top of the feed.
 */
export function CreatePost() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const createPost = useMutation(
    trpc.posts.create.mutationOptions({
      onSuccess: (post) => {
        const feed = trpc.posts.findAll.queryKey();
        // The answer is the finished post, so it shows at once, even when the refetch fails.
        queryClient.setQueryData(feed, (posts) => posts && [post, ...posts]);
        // Not awaited: the refetch only brings in what other users posted meanwhile.
        void queryClient.invalidateQueries({ queryKey: feed });
      },
    }),
  );

  async function share({ photo, caption }: CreatePostFormData): Promise<void> {
    // Its errors already carry a message for the user.
    const { key } = await uploadImage(photo);
    try {
      await createPost.mutateAsync({ image: key, caption });
    } catch (error) {
      throw new Error(trpcErrorMessage(error, CREATE_POST_FAILED_MESSAGE), { cause: error });
    }
  }

  return <CreatePostDialog onShare={share} />;
}
