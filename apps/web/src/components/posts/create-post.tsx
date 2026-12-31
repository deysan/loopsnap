'use client';

import { useMutation } from '@tanstack/react-query';

import { requestErrorMessage } from '@/lib/api-errors';
import { uploadImage } from '@/lib/photo/upload-image';
import type { CreatePostFormData } from '@/lib/posts/schemas';
import { useTRPCClient } from '@/lib/trpc/client';

import { CreatePostDialog } from './create-post-dialog';
import { useShowNewPost } from './use-show-new-post';

export const CREATE_POST_FAILED_MESSAGE = 'The post could not be shared. Please try again.';

/**
 * Creating a post from the dashboard: upload the photo unless Motion has done it already, create the
 * post with the stored photo's key, and show it on top of the feed.
 */
export function CreatePost() {
  const client = useTRPCClient();
  const newPost = useShowNewPost();
  // Both requests in one mutation, so an ended session is handled the same for either.
  const createPost = useMutation({
    mutationFn: async ({ photo, caption }: CreatePostFormData) => {
      const { key } = photo instanceof File ? await uploadImage(photo) : photo;
      return client.posts.create.mutate({ image: key, caption });
    },
    onSuccess: newPost.show,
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
