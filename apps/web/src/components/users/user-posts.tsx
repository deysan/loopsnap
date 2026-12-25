'use client';

import type { UserProfile } from '@repo/trpc/schemas';
import { useQuery } from '@tanstack/react-query';
import { ImagesIcon } from 'lucide-react';

import { LoadError } from '@/components/load-error';
import { useWithPendingToggles } from '@/components/posts/use-post-toggle';
import { isUnauthorized } from '@/lib/api-errors';
import { useTRPC } from '@/lib/trpc/client';

import { EmptyState } from './empty-state';
import { GridSkeleton } from './grid-skeleton';
import { PostsGallery } from './posts-gallery';

type UserPostsProps = {
  user: Pick<UserProfile, 'id' | 'name'>;
  /** The signed-in user. */
  viewerId: string;
};

/**
 * The posts of one user: loads them, shows the loading, empty and error states, and opens a post in
 * a dialog.
 */
export function UserPosts({ user, viewerId }: UserPostsProps) {
  const trpc = useTRPC();
  const { data, error, dataUpdatedAt, isFetching, refetch } = useQuery(
    trpc.posts.findAll.queryOptions({ userId: user.id }),
  );
  const posts = useWithPendingToggles(data);

  // When only a later refresh fails, the posts already loaded stay on screen.
  if (posts) {
    return (
      <PostsGallery
        posts={posts}
        now={new Date(dataUpdatedAt)}
        viewerId={viewerId}
        empty={
          <EmptyState
            icon={ImagesIcon}
            title="No posts yet"
            description={`Photos shared by ${user.name} will appear here.`}
          />
        }
      />
    );
  }
  // After a 401 the provider is already on its way to the sign-in page.
  if (!error || isUnauthorized(error)) return <GridSkeleton label="Loading posts…" />;

  return (
    <LoadError
      message="Could not load the posts."
      isRetrying={isFetching}
      onRetry={() => void refetch()}
    />
  );
}
