'use client';

import type { UserProfile } from '@repo/trpc/schemas';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';

import { meQuery } from '@/components/avatar/use-me';
import { useTRPC } from '@/lib/trpc/client';

/** Saves the signed-in user's own profile and shows it everywhere the user appears. */
export function useUpdateProfile() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const router = useRouter();

  return useMutation(
    trpc.users.updateProfile.mutationOptions({
      onSuccess: async (saved: UserProfile) => {
        const profile = trpc.users.getUserProfile.queryKey({ userId: saved.id });
        // Requests already on their way may have read the profile before the change.
        await Promise.all([
          queryClient.cancelQueries({ queryKey: profile }),
          queryClient.cancelQueries({ queryKey: meQuery.queryKey }),
        ]);
        queryClient.setQueryData(profile, saved);
        queryClient.setQueryData(meQuery.queryKey, (me) => me && { ...me, name: saved.name });
        // Pages kept for "Back" were rendered with the old name.
        router.refresh();
        // Everything that shows the name of a user.
        for (const queryKey of [
          trpc.users.pathKey(),
          trpc.posts.pathKey(),
          trpc.comments.pathKey(),
          trpc.stories.pathKey(),
        ]) {
          void queryClient.invalidateQueries({ queryKey });
        }
      },
    }),
  );
}
