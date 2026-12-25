'use client';

import type { Post } from '@repo/trpc/schemas';
import { useQueryClient } from '@tanstack/react-query';

import { useTRPC } from '@/lib/trpc/client';
import { mapPages, type Pages } from '@/lib/trpc/pages';

/** Every cached list of posts: the feed, the posts of each user, and the reader's saved ones. */
export function usePostLists() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const saved = trpc.posts.getSavedPosts.infiniteQueryKey();
  // The first one covers the feed and all users.
  const lists = [trpc.posts.findAll.infiniteQueryKey(), saved];

  return {
    /** Stops requests that may have read the posts before a change. Call `refresh` afterwards. */
    cancel: async (): Promise<void> => {
      await Promise.all(lists.map((queryKey) => queryClient.cancelQueries({ queryKey })));
    },
    /** Changes one post wherever it is listed. */
    update: (postId: string, change: (post: Post) => Post): void => {
      for (const queryKey of lists) {
        queryClient.setQueriesData<Pages<Post>>(
          { queryKey },
          (pages) =>
            pages &&
            mapPages(pages, (posts) =>
              posts.map((post) => (post.id === postId ? change(post) : post)),
            ),
        );
      }
    },
    /** Reads the lists again after a change to a post. */
    refresh: (): void => {
      // Gone, not only stale, when it is not on screen: it would first show without a new post.
      // Asks for observers, not for `inactive`: under an open dialog the list is only paused.
      queryClient.removeQueries({
        queryKey: saved,
        predicate: (query) => query.getObserversCount() === 0,
      });
      for (const queryKey of lists) void queryClient.invalidateQueries({ queryKey });
    },
  };
}
