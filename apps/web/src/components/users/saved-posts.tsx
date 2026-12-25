'use client';

import { useInfiniteQuery, useMutationState, useQueryClient } from '@tanstack/react-query';
import { BookmarkIcon } from 'lucide-react';
import { useState } from 'react';

import { LoadError } from '@/components/load-error';
import { LoadMore } from '@/components/load-more';
import { ToggleError } from '@/components/posts/toggle-error';
import { SAVES_KEY, useWithPendingToggles } from '@/components/posts/use-post-toggle';
import { isUnauthorized } from '@/lib/api-errors';
import { useTRPC } from '@/lib/trpc/client';
import { byCursor, itemsOf } from '@/lib/trpc/pages';

import { EmptyState } from './empty-state';
import { GridSkeleton } from './grid-skeleton';
import { PostsGallery } from './posts-gallery';

/** The posts that the signed-in user has saved. Only they can see them. */
export function SavedPosts({ viewerId }: { viewerId: string }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const list = trpc.posts.getSavedPosts.infiniteQueryOptions(undefined, byCursor);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const query = useInfiniteQuery({
    ...list,
    // A post taken out in the dialog stays in the list until it closes, so that it can be put
    // back. A new answer in between would take it away from the dialog. Once enabled again, the
    // list is read if anything has changed.
    enabled: !isDialogOpen,
  });
  const { data, error, dataUpdatedAt, isFetching, hasNextPage, refetch } = query;
  const posts = useWithPendingToggles(data && itemsOf(data));
  const saves = useMutationState({
    filters: { mutationKey: SAVES_KEY },
    select: ({ mutationId, state }) => ({
      id: mutationId,
      status: state.status,
      error: state.error,
    }),
  });
  // Saves whose dialog was closed before the answer. An open dialog says itself that one failed.
  const [lateIds, setLateIds] = useState<number[]>([]);
  const lateError = saves.find(({ id, error }) => error && lateIds.includes(id))?.error;

  // When only a later refresh fails, the posts already loaded stay on screen.
  if (posts) {
    return (
      <>
        <div className="empty:hidden mb-4">
          <ToggleError kind="save" error={lateError} />
        </div>
        <PostsGallery
          posts={posts}
          isShown={({ isSaved }) => isSaved}
          now={new Date(dataUpdatedAt)}
          viewerId={viewerId}
          onOpenChange={(isOpen) => {
            setIsDialogOpen(isOpen);
            const last = saves.at(-1);
            if (!isOpen && last?.status === 'pending') setLateIds([...lateIds, last.id]);
            // The reader has seen the message of those that have failed.
            if (isOpen) {
              const pending = saves.filter(({ status }) => status === 'pending');
              setLateIds(lateIds.filter((id) => pending.some((save) => save.id === id)));
            }
            // Also not an answer that is already on its way.
            if (isOpen) void queryClient.cancelQueries({ queryKey: list.queryKey });
          }}
          empty={
            // More may come: all loaded ones can have been taken out.
            hasNextPage ? null : (
              <EmptyState
                icon={BookmarkIcon}
                title="No saved posts"
                description="Posts you save will appear here. Only you can see them."
              />
            )
          }
        />
        {isDialogOpen ? null : (
          <LoadMore query={query} errorMessage="Could not load more saved posts." />
        )}
      </>
    );
  }
  // After a 401 the provider is already on its way to the sign-in page.
  if (!error || isUnauthorized(error)) return <GridSkeleton label="Loading saved posts…" />;

  return (
    <LoadError
      message="Could not load your saved posts."
      isRetrying={isFetching}
      onRetry={() => void refetch()}
    />
  );
}
