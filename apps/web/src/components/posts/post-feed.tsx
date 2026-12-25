'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import { useRef } from 'react';

import { Feed } from '@/components/dashboard/feed';
import { LoadError } from '@/components/load-error';
import { LoadMore } from '@/components/load-more';
import { isUnauthorized } from '@/lib/api-errors';
import { useTRPC } from '@/lib/trpc/client';
import { byCursor, itemsOf } from '@/lib/trpc/pages';

import { FeedSkeleton } from './feed-skeleton';
import { useWithPendingToggles } from './use-post-toggle';

/** The feed with real posts, page by page, with its loading and error states. */
export function PostFeed({ viewerId }: { viewerId: string }) {
  const trpc = useTRPC();
  const query = useInfiniteQuery(trpc.posts.findAll.infiniteQueryOptions(undefined, byCursor));
  const { data, error, dataUpdatedAt, isFetching, refetch } = query;
  const posts = useWithPendingToggles(data && itemsOf(data));
  const content = useRef<HTMLDivElement>(null);

  return (
    // Takes the focus when "Try again" goes away with the error.
    <div ref={content} tabIndex={-1} className="space-y-6 outline-none">
      {/* Checked first: when only a later refresh fails, the posts already loaded stay on screen.
          Ages are measured from the moment the posts were loaded. */}
      {posts ? (
        <>
          <Feed posts={posts} now={new Date(dataUpdatedAt)} viewerId={viewerId} />
          <LoadMore query={query} errorMessage="Could not load more posts." />
        </>
      ) : // After a 401 the provider is already on its way to the sign-in page.
      !error || isUnauthorized(error) ? (
        <FeedSkeleton />
      ) : (
        <LoadError
          message="Could not load the posts."
          isRetrying={isFetching}
          onRetry={() => {
            content.current?.focus();
            void refetch();
          }}
        />
      )}
    </div>
  );
}
