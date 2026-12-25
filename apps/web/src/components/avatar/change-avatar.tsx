'use client';

import type { Me } from '@repo/trpc/schemas';
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { POST_AVATAR_SIZE } from '@/components/dashboard/user-avatar';
import { requestErrorMessage } from '@/lib/api-errors';
import { updateAvatar } from '@/lib/auth/submit';
import { uploadImage } from '@/lib/photo/upload-image';
import { useTRPC } from '@/lib/trpc/client';

import { ChangeAvatarDialog } from './change-avatar-dialog';
import { preloadAvatar } from './preload-avatar';
import { meQuery, useMe } from './use-me';

export const UPDATE_AVATAR_FAILED_MESSAGE =
  'The profile picture could not be updated. Please try again.';

type ChangeAvatarProps = {
  /** The signed-in user as the server rendered them. */
  user: Me;
  /** Size of the picture next to the button, to load the new one in. */
  size: number;
};

/**
 * Changing the user's own picture: upload the photo, store its key on the user, then show it in
 * every place.
 */
export function ChangeAvatar({ user, size }: ChangeAvatarProps) {
  const me = useMe(user);
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  // Both requests in one mutation, so an ended session is handled the same for either.
  const changeAvatar = useMutation({
    mutationFn: async (photo: File) => {
      const { key, url } = await uploadImage(photo);
      await updateAvatar(key);
      // "Your story" is close enough in size to load the same file as the card.
      await Promise.all([preloadAvatar(url, size), preloadAvatar(url, POST_AVATAR_SIZE)]);
      return url;
    },
    onSuccess: async (image) => {
      // The feed, the posts of every user, and the saved ones.
      const posts = trpc.posts.pathKey();
      // Of every post.
      const comments = trpc.comments.findByPostId.queryKey();
      // Requests already on their way may have read the old picture.
      await Promise.all([
        queryClient.cancelQueries({ queryKey: meQuery.queryKey }),
        queryClient.cancelQueries({ queryKey: posts }),
        queryClient.cancelQueries({ queryKey: comments }),
      ]);
      queryClient.setQueryData(meQuery.queryKey, (current) => current && { ...current, image });
      void queryClient.invalidateQueries({ queryKey: posts });
      void queryClient.invalidateQueries({ queryKey: comments });
      void queryClient.invalidateQueries({ queryKey: trpc.users.pathKey() });
    },
  });

  async function update(photo: File): Promise<void> {
    try {
      await changeAvatar.mutateAsync(photo);
    } catch (error) {
      throw new Error(requestErrorMessage(error, UPDATE_AVATAR_FAILED_MESSAGE), { cause: error });
    }
  }

  return <ChangeAvatarDialog user={me} onUpdate={update} />;
}
