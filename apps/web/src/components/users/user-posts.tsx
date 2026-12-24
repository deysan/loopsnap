'use client';

import type { Post, UserProfile } from '@repo/trpc/schemas';
import { useQuery } from '@tanstack/react-query';
import { ImagesIcon } from 'lucide-react';
import { useState } from 'react';

import { LoadError } from '@/components/load-error';
import { PostDialog } from '@/components/posts/post-dialog';
import { useWithPendingLikes } from '@/components/posts/use-like-post';
import { isUnauthorized } from '@/lib/api-errors';
import { useTRPC } from '@/lib/trpc/client';

import { EmptyState } from './empty-state';
import { PostsGrid } from './posts-grid';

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
  const posts = useWithPendingLikes(data);
  // Kept after closing, so the dialog does not go empty while it fades out.
  const [opened, setOpened] = useState<{ post: Post; tile: HTMLElement }>();
  const [isOpen, setIsOpen] = useState(false);

  // When only a later refresh fails, the posts already loaded stay on screen.
  if (posts) {
    return (
      <>
        {posts.length > 0 ? (
          <PostsGrid
            posts={posts}
            onOpen={(post, tile) => {
              setOpened({ post, tile });
              setIsOpen(true);
            }}
          />
        ) : (
          <EmptyState
            icon={ImagesIcon}
            title="No posts yet"
            description={`Photos shared by ${user.name} will appear here.`}
          />
        )}
        {opened ? (
          <PostDialog
            // From the list, which has the likes and comments made since it was opened.
            post={posts.find(({ id }) => id === opened.post.id) ?? opened.post}
            now={new Date(dataUpdatedAt)}
            viewerId={viewerId}
            open={isOpen}
            onClose={() => setIsOpen(false)}
            returnFocus={() => opened.tile}
          />
        ) : null}
      </>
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
