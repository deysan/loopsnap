'use client';

import { useQuery } from '@tanstack/react-query';

import { Feed } from '@/components/dashboard/feed';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useTRPC } from '@/lib/trpc/client';
import { isUnauthorized } from '@/lib/trpc/errors';

import { FeedSkeleton } from './feed-skeleton';

/** The feed with real posts: loads `posts.findAll` and shows its loading and error states. */
export function PostFeed() {
  const trpc = useTRPC();
  const { data, error, dataUpdatedAt, isFetching, refetch } = useQuery(
    trpc.posts.findAll.queryOptions(),
  );

  // Checked first: when only a later refresh fails, the posts already loaded stay on screen.
  // Ages are measured from the moment the posts were loaded.
  if (data) return <Feed posts={data} now={new Date(dataUpdatedAt)} />;

  // After a 401 the provider is already on its way to the sign-in page.
  if (!error || isUnauthorized(error)) return <FeedSkeleton />;

  return (
    <Card>
      <CardContent role="alert" className="space-y-3">
        <p>Could not load the posts.</p>
        <Button
          type="button"
          variant="outline"
          disabled={isFetching}
          onClick={() => void refetch()}
        >
          Try again
        </Button>
      </CardContent>
    </Card>
  );
}
