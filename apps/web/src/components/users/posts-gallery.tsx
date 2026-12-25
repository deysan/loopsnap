'use client';

import type { Post } from '@repo/trpc/schemas';
import { useRef, useState, type ReactNode } from 'react';

import { PostDialog } from '@/components/posts/post-dialog';

import { PostsGrid } from './posts-grid';

type PostsGalleryProps = {
  posts: readonly Post[];
  /** Which of the posts have a tile; all of them by default. */
  isShown?: (post: Post) => boolean;
  /** The moment the posts were loaded. */
  now: Date;
  /** The signed-in user. */
  viewerId: string;
  /** Instead of the grid when no post is shown. */
  empty: ReactNode;
  onOpenChange?: (isOpen: boolean) => void;
};

/** A grid of posts. A click opens a post in a dialog, which shows it from the same list. */
export function PostsGallery({
  posts,
  isShown = () => true,
  now,
  viewerId,
  empty,
  onOpenChange,
}: PostsGalleryProps) {
  const container = useRef<HTMLDivElement>(null);
  // Kept after closing, so the dialog does not go empty while it fades out.
  const [opened, setOpened] = useState<{ post: Post; tile: HTMLElement }>();
  const [isOpen, setIsOpen] = useState(false);
  const shown = posts.filter(isShown);
  // From the list, which has the likes and comments made since it was opened.
  const post = posts.find(({ id }) => id === opened?.post.id) ?? opened?.post;

  const changeOpen = (next: boolean) => {
    setIsOpen(next);
    onOpenChange?.(next);
  };

  return (
    <div ref={container} tabIndex={-1} className="outline-none">
      {shown.length > 0 ? (
        <PostsGrid
          posts={shown}
          onOpen={(next, tile) => {
            setOpened({ post: next, tile });
            changeOpen(true);
          }}
        />
      ) : (
        empty
      )}
      {opened && post ? (
        <PostDialog
          post={post}
          now={now}
          viewerId={viewerId}
          open={isOpen}
          onClose={() => {
            // The list may lose the post now, while the dialog fades out.
            setOpened({ ...opened, post });
            changeOpen(false);
          }}
          // The tile is gone when its post was taken out of the list in the dialog.
          returnFocus={() => (opened.tile.isConnected ? opened.tile : container.current)}
        />
      ) : null}
    </div>
  );
}
