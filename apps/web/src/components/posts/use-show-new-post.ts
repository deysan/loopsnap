'use client';

import type { Post } from '@repo/trpc/schemas';
import { useQueryClient } from '@tanstack/react-query';

import { useTRPC } from '@/lib/trpc/client';
import { mapPages } from '@/lib/trpc/pages';

/** What the page has to do after the signed-in user has shared a photo or a loop. */
export function useShowNewPost() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const feed = trpc.posts.findAll.infiniteQueryKey();

  /** Reads the posts again, when it is only known that there is a new one. */
  const refresh = (): void => {
    // Not awaited: the page shows what it has until the answer is there.
    void queryClient.invalidateQueries({ queryKey: feed });
    // The author's profile counts one post more.
    void queryClient.invalidateQueries({ queryKey: trpc.users.getUserProfile.queryKey() });
  };

  /** Puts the new post on top of the feed. */
  const show = async (post: Post): Promise<void> => {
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
    // Brings in what other users posted meanwhile.
    refresh();
  };

  return { show, refresh };
}
