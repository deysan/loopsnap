'use client';

import type { UserProfile } from '@repo/trpc/schemas';
import { useQuery } from '@tanstack/react-query';
import { ImagesIcon } from 'lucide-react';

import { LoadError } from '@/components/load-error';
import { isUnauthorized } from '@/lib/api-errors';
import { useTRPC } from '@/lib/trpc/client';

import { EmptyState } from './empty-state';
import { PostsGrid } from './posts-grid';

/** The posts of one user: loads them and shows the loading, empty and error states. */
export function UserPosts({ user }: { user: Pick<UserProfile, 'id' | 'name'> }) {
  const trpc = useTRPC();
  const { data, error, isFetching, refetch } = useQuery(
    trpc.posts.findAll.queryOptions({ userId: user.id }),
  );

  // When only a later refresh fails, the posts already loaded stay on screen.
  if (data) {
    return data.length > 0 ? (
      <PostsGrid posts={data} />
    ) : (
      <EmptyState
        icon={ImagesIcon}
        title="No posts yet"
        description={`Photos shared by ${user.name} will appear here.`}
      />
    );
  }
  // After a 401 the provider is already on its way to the sign-in page.
  if (!error || isUnauthorized(error)) return <GridSkeleton />;

  return (
    <LoadError
      message="Could not load the posts."
      isRetrying={isFetching}
      onRetry={() => void refetch()}
    />
  );
}

function GridSkeleton() {
  return (
    <div role="status">
      <span className="sr-only">Loading posts…</span>
      <div aria-hidden className="grid grid-cols-3 gap-1 motion-safe:animate-pulse sm:gap-4">
        <div className="aspect-square rounded-sm bg-muted" />
        <div className="aspect-square rounded-sm bg-muted" />
        <div className="aspect-square rounded-sm bg-muted" />
      </div>
    </div>
  );
}
