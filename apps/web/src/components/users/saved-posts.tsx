'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BookmarkIcon } from 'lucide-react';
import { useState } from 'react';

import { LoadError } from '@/components/load-error';
import { useWithPendingToggles } from '@/components/posts/use-post-toggle';
import { isUnauthorized } from '@/lib/api-errors';
import { useTRPC } from '@/lib/trpc/client';

import { EmptyState } from './empty-state';
import { GridSkeleton } from './grid-skeleton';
import { PostsGallery } from './posts-gallery';

/** The posts that the signed-in user has saved. Only they can see them. */
export function SavedPosts({ viewerId }: { viewerId: string }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const list = trpc.posts.getSavedPosts.queryOptions();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const { data, error, dataUpdatedAt, isFetching, refetch } = useQuery({
    ...list,
    // A post taken out in the dialog stays in the list until it closes, so that it can be put
    // back. A new answer in between would take it away from the dialog. Once enabled again, the
    // list is read if anything has changed.
    enabled: !isDialogOpen,
  });
  const posts = useWithPendingToggles(data);

  // When only a later refresh fails, the posts already loaded stay on screen.
  if (posts) {
    return (
      <PostsGallery
        posts={posts}
        isShown={({ isSaved }) => isSaved}
        now={new Date(dataUpdatedAt)}
        viewerId={viewerId}
        onOpenChange={(isOpen) => {
          setIsDialogOpen(isOpen);
          // Also not an answer that is already on its way.
          if (isOpen) void queryClient.cancelQueries({ queryKey: list.queryKey });
        }}
        empty={
          <EmptyState
            icon={BookmarkIcon}
            title="No saved posts"
            description="Posts you save will appear here. Only you can see them."
          />
        }
      />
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
