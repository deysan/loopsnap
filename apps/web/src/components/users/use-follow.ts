'use client';

import type { ListedUser } from '@repo/trpc/schemas';
import { useMutation, useQueryClient, type QueryFilters } from '@tanstack/react-query';

import { isConflict, isNotFound } from '@/lib/api-errors';
import { useTRPC, useTRPCClient } from '@/lib/trpc/client';
import { itemsOf, mapPages, type Pages } from '@/lib/trpc/pages';

/** Follows a user or stops following them. It shows once the server has stored it. */
export function useFollow(userId: string) {
  const trpc = useTRPC();
  const client = useTRPCClient();
  const queryClient = useQueryClient();
  const profile = trpc.users.getUserProfile.queryKey({ userId });
  // Of every user whose lists were opened.
  const lists = [
    trpc.users.getFollowers.infiniteQueryKey(),
    trpc.users.getFollowing.infiniteQueryKey(),
  ];
  const suggestions = trpc.users.getSuggestedUsers.queryKey();
  // What the reader sees of the users they follow, and whom they could follow.
  const homePage: QueryFilters[] = [
    // Exact: below this key are the posts of single users, which a follow does not change.
    { queryKey: trpc.posts.findAll.infiniteQueryKey(), exact: true },
    { queryKey: trpc.stories.getStories.queryKey() },
    { queryKey: suggestions },
  ];
  const mutationKey = ['follow', userId];

  const { mutate, error, isPending } = useMutation({
    mutationKey,
    mutationFn: async (follow: boolean) => {
      try {
        await (follow ? client.users.follow : client.users.unfollow).mutate({ userId });
        return 'changed';
      } catch (error) {
        // Already so, for example from another tab: that is what the user wants.
        if (follow ? isConflict(error) : isNotFound(error)) return 'was-so';
        // Nobody to follow any more. Reading the profile again says so.
        if (isNotFound(error)) return 'gone';
        throw error;
      }
    },
    onSuccess: async (result, follow) => {
      if (result === 'gone') return;
      // Requests already on their way may have read the user before the change. An open list among
      // them has to ask again, or it would wait for an answer that never comes. Not one that shows
      // the user already: it gets the change below, and a new answer could take the entry away.
      const interrupted = lists.flatMap((queryKey) =>
        queryClient
          .getQueryCache()
          .findAll({ queryKey, type: 'active', fetchStatus: 'fetching' })
          .filter(({ state }) => {
            const pages = state.data as Pages<ListedUser> | undefined;
            return !pages || !itemsOf(pages).some((user) => user.id === userId);
          })
          .map((query) => query.queryKey),
      );
      await Promise.all(
        [profile, suggestions, ...lists].map((queryKey) => queryClient.cancelQueries({ queryKey })),
      );
      if (follow) {
        queryClient.setQueryData(suggestions, (users) => users?.filter(({ id }) => id !== userId));
      }
      for (const queryKey of lists) {
        queryClient.setQueriesData<Pages<ListedUser>>(
          { queryKey },
          (pages) =>
            pages &&
            mapPages(pages, (users) =>
              users.map((user) => (user.id === userId ? { ...user, isFollowing: follow } : user)),
            ),
        );
      }
      queryClient.setQueryData(profile, (current) =>
        current && current.isFollowing !== follow
          ? {
              ...current,
              isFollowing: follow,
              // Without a change of ours, only the server knows the number.
              followerCount:
                result === 'changed'
                  ? current.followerCount + (follow ? 1 : -1)
                  : current.followerCount,
            }
          : current,
      );
      for (const queryKey of interrupted) {
        void queryClient.refetchQueries({ queryKey, exact: true });
      }
    },
    // After a failure too, as the change may have been made and its answer lost.
    onSettled: (result) => {
      // Of every user: a follow changes the numbers of two of them.
      void queryClient.invalidateQueries({ queryKey: trpc.users.getUserProfile.queryKey() });
      // An open list is up to date after a success. Reading it again would take a user who was just
      // unfollowed away, with the focus and the way back; the next opening does it.
      const refetchType = result === 'changed' || result === 'was-so' ? 'none' : 'active';
      for (const queryKey of lists) void queryClient.invalidateQueries({ queryKey, refetchType });
      for (const query of homePage) {
        // Gone, not only stale, when the home page is not open: it would first show the old feed
        // again, such as "No posts yet" after the first follow.
        queryClient.removeQueries({ ...query, type: 'inactive' });
        void queryClient.invalidateQueries(query);
      }
    },
  });

  return {
    error,
    isPending,
    /** Does nothing while a change is on its way, so a double click counts once. */
    setFollowing: (follow: boolean) => {
      // Asks the cache, not the last render: the second click may come before it.
      if (queryClient.isMutating({ mutationKey }) === 0) mutate(follow);
    },
  };
}
