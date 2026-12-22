import { HeartIcon, MessageCircleIcon } from 'lucide-react';
import Image from 'next/image';

import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import type { Post } from '@/lib/dashboard/types';
import { formatCount, formatNumber, formatRelativeTime } from '@/lib/format';

import { POST_AVATAR_SIZE, UserAvatar } from './user-avatar';

type PostCardProps = {
  post: Post;
  /** The moment the post's age is measured from (when the feed was loaded). */
  now: Date;
  /** Load the pictures at once: true for the first post, which is on screen when the page opens. */
  priority?: boolean;
};

/**
 * One post in the feed: author, photo, actions, likes, caption, comment count and age. Liking and
 * commenting get their behaviour in T-8.2 and T-9.3; the buttons are inert until then.
 */
export function PostCard({ post, now, priority = false }: PostCardProps) {
  const createdAt = new Date(post.createdAt);

  return (
    <article aria-label={`Post by ${post.user.name}`}>
      <Card className="gap-0 py-0">
        <header className="flex items-center gap-3 p-4">
          <UserAvatar user={post.user} size={POST_AVATAR_SIZE} eager={priority} />
          <span className="text-sm font-semibold">{post.user.name}</span>
        </header>

        <div className="relative aspect-square bg-muted">
          <Image
            src={post.image}
            alt={`Photo by ${post.user.name}`}
            fill
            sizes="(min-width: 1024px) 720px, 100vw"
            preload={priority}
            className="object-cover"
          />
        </div>

        <div className="space-y-2 p-4">
          <div className="-ml-2 flex items-center gap-1">
            <Button type="button" variant="ghost" size="icon" aria-label="Like">
              <HeartIcon aria-hidden="true" className="size-6" />
            </Button>
            <Button type="button" variant="ghost" size="icon" aria-label="Comment">
              <MessageCircleIcon aria-hidden="true" className="size-6" />
            </Button>
          </div>

          <p className="text-sm font-semibold">{formatCount(post.likes, 'like', 'likes')}</p>

          <p className="text-sm break-words">
            <span className="font-semibold">{post.user.name}</span> {post.caption}
          </p>

          {post.comments > 0 && (
            <p className="text-sm text-muted-foreground">
              {post.comments === 1
                ? 'View 1 comment'
                : `View all ${formatNumber(post.comments)} comments`}
            </p>
          )}

          <time dateTime={post.createdAt} className="block text-xs text-muted-foreground">
            {formatRelativeTime(createdAt, now)}
          </time>
        </div>
      </Card>
    </article>
  );
}
