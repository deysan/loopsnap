'use client';

import type { Post } from '@repo/trpc/schemas';
import { useMutation, useMutationState, useQueryClient } from '@tanstack/react-query';

import { useTRPCClient } from '@/lib/trpc/client';

import { usePostLists } from './use-post-lists';

/** What a reader can switch on and off on a post. */
export type ToggleKind = 'like' | 'save';

/** A click: what the user wants the post to be, not "the other way round". */
type Toggle = { kind: ToggleKind; postId: string; isOn: boolean };

/** Of every like and save. Each kind has its own key below it. */
export const TOGGLES_KEY = ['post-toggle'];
const keyOf = (kind: ToggleKind) => [...TOGGLES_KEY, kind];
export const SAVES_KEY = keyOf('save');

const isOnNow = (post: Pick<Post, 'isLiked' | 'isSaved'>, kind: ToggleKind): boolean =>
  kind === 'like' ? post.isLiked : post.isSaved;

/** The post after the click. Doing it twice changes nothing. */
function withToggle(post: Post, { kind, isOn }: Toggle): Post {
  if (isOnNow(post, kind) === isOn) return post;
  return kind === 'like'
    ? { ...post, isLiked: isOn, likes: post.likes + (isOn ? 1 : -1) }
    : { ...post, isSaved: isOn };
}

/**
 * The posts as the server knows them, plus the likes and saves that are still on their way.
 * Computed for each render instead of written into the cache: the posts can be read again at any
 * moment, and a click that fails has nothing to undo.
 */
export function useWithPendingToggles(posts: Post[] | undefined): Post[] | undefined {
  const pending = useMutationState({
    filters: { mutationKey: TOGGLES_KEY, status: 'pending' },
    select: (mutation) => mutation.state.variables as Toggle,
  });
  if (pending.length === 0) return posts;

  // Oldest first, so the last click on a post wins.
  return posts?.map((post) =>
    pending.filter(({ postId }) => postId === post.id).reduce(withToggle, post),
  );
}

/**
 * Likes or saves a post, or takes that back: the API has one toggle for both directions.
 * `useWithPendingToggles` shows the click at once. After the answer, every cached list of posts
 * gets it and is read again.
 */
export function usePostToggle(
  post: Pick<Post, 'id' | 'isLiked' | 'isSaved'>,
  kind: ToggleKind,
): {
  toggle: () => void;
  /** Why the last click failed. */
  error: unknown;
} {
  const client = useTRPCClient();
  const queryClient = useQueryClient();
  const lists = usePostLists();
  const mutationKey = keyOf(kind);

  const { mutate, error } = useMutation({
    mutationKey,
    // The clicks on one button are sent one after another.
    scope: { id: `${kind}-post-${post.id}` },
    mutationFn: async ({ postId, isOn }: Toggle) => {
      /** Resolves to what the server has now. */
      const send = async () =>
        kind === 'like'
          ? (await client.posts.likePost.mutate({ postId })).isLiked
          : (await client.posts.savePost.mutate({ postId })).isSaved;
      const answer = await send();
      // The toggle went the wrong way: the server did not have what this page showed. An earlier
      // click may have failed, or the post was changed in another tab. Once more makes it right.
      return answer === isOn ? answer : send();
    },
    onSuccess: async (isOn, { postId }) => {
      await lists.cancel();
      lists.update(postId, (item) => withToggle(item, { kind, postId, isOn }));
    },
    // After a failure too: the change may have arrived and its answer got lost.
    onSettled: () => {
      // The settling one still counts itself, so 1 means that no other is in flight. The last one
      // reads the posts for all of them.
      if (queryClient.isMutating({ mutationKey: TOGGLES_KEY }) === 1) lists.refresh();
    },
  });

  const toggle = () => {
    // Asks the cache, not the last render: a second click may come before it.
    const last = queryClient
      .getMutationCache()
      .findAll({ mutationKey, status: 'pending' })
      .map((mutation) => mutation.state.variables as Toggle)
      .findLast(({ postId }) => postId === post.id);
    mutate({ kind, postId: post.id, isOn: !(last?.isOn ?? isOnNow(post, kind)) });
  };

  return { toggle, error };
}
