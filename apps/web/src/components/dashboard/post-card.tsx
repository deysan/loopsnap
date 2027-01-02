'use client';

import { MessageCircleIcon } from 'lucide-react';
import Image from 'next/image';
import { useId, useState } from 'react';

import { PostComments } from '@/components/comments/post-comments';
import { LoopDetails } from '@/components/motion/loop-details';
import { LoopPlayer } from '@/components/motion/loop-player';
import { LikeButton } from '@/components/posts/like-button';
import { SaveButton } from '@/components/posts/save-button';
import { ToggleError } from '@/components/posts/toggle-error';
import { usePostToggle } from '@/components/posts/use-post-toggle';
import { UserLink } from '@/components/users/user-link';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import type { Post } from '@/lib/dashboard/types';
import { formatCount, formatNumber, formatRelativeTime } from '@/lib/format';
import { cn } from '@/lib/utils';

import { POST_AVATAR_SIZE, UserAvatar } from './user-avatar';

type PostCardProps = {
  post: Post;
  /** The moment the post's age is measured from (when the feed was loaded). */
  now: Date;
  /** The signed-in user. */
  viewerId: string;
  /** Load the pictures at once: true for the first post, which is on screen when the page opens. */
  priority?: boolean;
};

/**
 * One post in the feed: author, photo or loop, actions, likes, caption, comment count and age. The
 * comment button and the comment count open and close the comments below.
 */
export function PostCard({ post, now, viewerId, priority = false }: PostCardProps) {
  const [isCommentsOpen, setIsCommentsOpen] = useState(false);
  const commentsId = useId();
  const like = usePostToggle(post, 'like');
  const save = usePostToggle(post, 'save');
  const createdAt = new Date(post.createdAt);
  const comments = {
    'aria-expanded': isCommentsOpen,
    'aria-controls': isCommentsOpen ? commentsId : undefined,
    onClick: () => setIsCommentsOpen((isOpen) => !isOpen),
  };

  return (
    <article aria-label={`Post by ${post.user.name}`}>
      <Card className="gap-0 py-0">
        <header className="flex items-center gap-3 p-4">
          <UserLink
            user={post.user}
            className="flex min-w-0 items-center gap-3 text-sm font-semibold"
          >
            <UserAvatar user={post.user} size={POST_AVATAR_SIZE} eager={priority} />
            <span className="min-w-0 wrap-anywhere">{post.user.name}</span>
          </UserLink>
        </header>

        <div className="relative aspect-square bg-muted">
          {post.animation ? (
            <LoopPlayer files={post.animation} label={`Loop by ${post.user.name}`} fit="cover" />
          ) : (
            <Image
              src={post.image}
              alt={`Photo by ${post.user.name}`}
              fill
              sizes="(min-width: 1024px) 720px, 100vw"
              preload={priority}
              className="object-cover"
            />
          )}
        </div>

        <div className="space-y-2 p-4">
          {post.animation && <LoopDetails post={post} files={post.animation} viewerId={viewerId} />}
          <div className="-mx-2 flex items-center gap-1">
            <LikeButton isLiked={post.isLiked} onToggle={like.toggle} />
            <Button type="button" variant="ghost" size="icon" aria-label="Comment" {...comments}>
              <MessageCircleIcon
                aria-hidden="true"
                className={cn('size-6', isCommentsOpen && 'fill-current')}
              />
            </Button>
            <div className="ml-auto">
              <SaveButton isSaved={post.isSaved} onToggle={save.toggle} />
            </div>
          </div>

          <ToggleError kind="like" error={like.error} />
          <ToggleError kind="save" error={save.error} />

          <p className="text-sm font-semibold">{formatCount(post.likes, 'like', 'likes')}</p>

          {post.caption && (
            <p className="text-sm break-words">
              <UserLink user={post.user} className="font-semibold" /> {post.caption}
            </p>
          )}

          {post.comments > 0 && (
            <button
              type="button"
              {...comments}
              className="block cursor-pointer rounded-sm text-sm text-muted-foreground outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              {post.comments === 1
                ? 'View 1 comment'
                : `View all ${formatNumber(post.comments)} comments`}
            </button>
          )}

          <time dateTime={post.createdAt} className="block text-xs text-muted-foreground">
            {formatRelativeTime(createdAt, now)}
          </time>

          {isCommentsOpen && <PostComments id={commentsId} postId={post.id} viewerId={viewerId} />}
        </div>
      </Card>
    </article>
  );
}
