'use client';

import { useQuery } from '@tanstack/react-query';

import { Feed } from '@/components/dashboard/feed';
import { LoadError } from '@/components/load-error';
import { isUnauthorized } from '@/lib/api-errors';
import { useTRPC } from '@/lib/trpc/client';

import { FeedSkeleton } from './feed-skeleton';
import { useWithPendingToggles } from './use-post-toggle';

/** The feed with real posts: loads `posts.findAll` and shows its loading and error states. */
export function PostFeed({ viewerId }: { viewerId: string }) {
  const trpc = useTRPC();
  const { data, error, dataUpdatedAt, isFetching, refetch } = useQuery(
    trpc.posts.findAll.queryOptions(),
  );
  const posts = useWithPendingToggles(data);

  // Checked first: when only a later refresh fails, the posts already loaded stay on screen.
  // Ages are measured from the moment the posts were loaded.
  if (posts) {
    return <Feed posts={posts} now={new Date(dataUpdatedAt)} viewerId={viewerId} />;
  }

  // After a 401 the provider is already on its way to the sign-in page.
  if (!error || isUnauthorized(error)) return <FeedSkeleton />;

  return (
    <LoadError
      message="Could not load the posts."
      isRetrying={isFetching}
      onRetry={() => void refetch()}
    />
  );
}
