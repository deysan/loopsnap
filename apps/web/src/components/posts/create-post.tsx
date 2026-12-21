'use client';

import { uploadImage } from '@/lib/posts/upload-image';

import { CreatePostDialog } from './create-post-dialog';

/**
 * Creating a post from the dashboard. For now "Share" uploads the photo only; T-6.6 adds the
 * `posts.create` mutation with the returned key and refreshes the feed.
 */
export function CreatePost() {
  return (
    <CreatePostDialog
      onShare={async ({ photo }) => {
        await uploadImage(photo);
      }}
    />
  );
}
