'use client';

import { HeartIcon } from 'lucide-react';

import { Button } from '@/components/ui/button';
import type { Post } from '@/lib/dashboard/types';
import { cn } from '@/lib/utils';

import { useLikePost } from './use-like-post';

/**
 * The heart under a post. Its name stays "Like" and `aria-pressed` tells the state, so a screen
 * reader hears one change, not two. It is never disabled, because that would drop the focus.
 */
export function LikeButton({ post }: { post: Pick<Post, 'id' | 'isLiked'> }) {
  const { toggleLike } = useLikePost(post.id);

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      aria-label="Like"
      aria-pressed={post.isLiked}
      onClick={toggleLike}
    >
      {/* On a layer of its own, or Chromium repaints only the heart's area with other edge pixels, and
          the icon does not look exactly as before once the like is taken back. */}
      <HeartIcon
        aria-hidden="true"
        className={cn('size-6 will-change-transform', post.isLiked && 'fill-red-500 text-red-500')}
      />
    </Button>
  );
}
