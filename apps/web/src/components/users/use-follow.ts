'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';

import { isConflict, isNotFound } from '@/lib/api-errors';
import { useTRPC, useTRPCClient } from '@/lib/trpc/client';

/** Follows a user or stops following them. It shows once the server has stored it. */
export function useFollow(userId: string) {
  const trpc = useTRPC();
  const client = useTRPCClient();
  const queryClient = useQueryClient();
  const profile = trpc.users.getUserProfile.queryKey({ userId });
  const mutationKey = ['follow', userId];

  const { mutate, error } = useMutation({
    mutationKey,
    mutationFn: async (follow: boolean) => {
      try {
        await (follow ? client.users.follow : client.users.unfollow).mutate({ userId });
        return true;
      } catch (error) {
        // Already so, for example from another tab, or the user is gone. Reading again tells.
        if (isConflict(error) || isNotFound(error)) return false;
        throw error;
      }
    },
    onSuccess: async (isChanged, follow) => {
      if (!isChanged) return;
      // A request already on its way may have read the profile before the change.
      await queryClient.cancelQueries({ queryKey: profile });
      queryClient.setQueryData(profile, (current) =>
        current && current.isFollowing !== follow
          ? {
              ...current,
              isFollowing: follow,
              followerCount: current.followerCount + (follow ? 1 : -1),
            }
          : current,
      );
    },
    // Everything about users: a follow changes the numbers of two of them. After a failure too, as
    // the change may have been made and its answer lost.
    onSettled: () => void queryClient.invalidateQueries({ queryKey: trpc.users.pathKey() }),
  });

  return {
    error,
    /** Does nothing while a change is on its way, so a double click counts once. */
    setFollowing: (follow: boolean) => {
      // Asks the cache, not the last render: the second click may come before it.
      if (queryClient.isMutating({ mutationKey }) === 0) mutate(follow);
    },
  };
}
