'use client';

import type { Post } from '@repo/trpc/schemas';
import Image from 'next/image';
import { useId, useRef } from 'react';

import { PostComments } from '@/components/comments/post-comments';
import { POST_AVATAR_SIZE, UserAvatar } from '@/components/dashboard/user-avatar';
import { LoopDetails } from '@/components/motion/loop-details';
import { LoopPlayer } from '@/components/motion/loop-player';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { UserLink } from '@/components/users/user-link';
import { formatCount, formatRelativeTime } from '@/lib/format';

import { LikeButton } from './like-button';
import { SaveButton } from './save-button';
import { ToggleError } from './toggle-error';
import { usePostToggle } from './use-post-toggle';

type PostDetailsProps = {
  post: Post;
  /** The moment the post's age is measured from (when the posts were loaded). */
  now: Date;
  /** The signed-in user. */
  viewerId: string;
};

type PostDialogProps = PostDetailsProps & {
  open: boolean;
  onClose: () => void;
  /** The element that gets the focus when the dialog closes. */
  returnFocus: () => HTMLElement | null;
};

/** One post on top of the page: the photo or loop beside its author, caption, likes and comments. */
export function PostDialog({ open, onClose, returnFocus, ...details }: PostDialogProps) {
  const popup = useRef<HTMLDivElement>(null);

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        ref={popup}
        // Not the heart, which comes first: a held Enter key would like the post.
        initialFocus={popup}
        finalFocus={returnFocus}
        className="h-[calc(100dvh-2rem)] grid-cols-[minmax(0,1fr)] grid-rows-[auto_35dvh_minmax(0,1fr)] gap-0 overflow-hidden p-0 sm:max-w-5xl md:h-[min(90dvh,48rem)] md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] md:grid-rows-[auto_minmax(0,1fr)]"
      >
        {/* A key, because the popup is still there while it fades out and another post is opened. */}
        <PostDetails key={details.post.id} {...details} onNavigate={onClose} />
      </DialogContent>
    </Dialog>
  );
}

/** Lives only while the dialog is open, so an error or a draft does not wait for the next post. */
function PostDetails({
  post,
  now,
  viewerId,
  onNavigate,
}: PostDetailsProps & {
  /** The reader goes to a profile. It may be the one behind the dialog, so the page may stay. */
  onNavigate: () => void;
}) {
  const like = usePostToggle(post, 'like');
  const save = usePostToggle(post, 'save');
  const commentsId = useId();
  const { user } = post;

  return (
    <>
      {/* The padding on the right leaves room for the close button. */}
      <header className="flex items-center gap-3 border-b p-4 pr-12 md:col-start-2">
        <DialogTitle className="sr-only">{`Post by ${user.name}`}</DialogTitle>
        <UserLink
          user={user}
          onNavigate={onNavigate}
          className="flex min-w-0 items-center gap-3 font-semibold"
        >
          <UserAvatar user={user} size={POST_AVATAR_SIZE} />
          <span className="min-w-0 wrap-anywhere">{user.name}</span>
        </UserLink>
      </header>

      <div className="relative bg-black md:col-start-1 md:row-span-2 md:row-start-1">
        {post.animation ? (
          <LoopPlayer files={post.animation} label={`Loop by ${user.name}`} fit="contain" />
        ) : (
          <Image
            src={post.image}
            alt={`Photo by ${user.name}`}
            fill
            sizes="(min-width: 1056px) 615px, (min-width: 768px) 60vw, 100vw"
            className="object-contain"
          />
        )}
      </div>

      {/* The bottom padding for scrolling keeps comments out from under the field. */}
      <div className="flex scroll-pb-24 flex-col gap-3 overflow-y-auto px-4 pt-4 md:col-start-2">
        {post.animation && <LoopDetails post={post} files={post.animation} viewerId={viewerId} />}
        {post.caption && <p className="wrap-anywhere whitespace-pre-line">{post.caption}</p>}
        <time dateTime={post.createdAt} className="text-xs text-muted-foreground">
          {formatRelativeTime(new Date(post.createdAt), now)}
        </time>
        <div>
          <div className="-mx-2 flex items-center gap-1">
            <LikeButton isLiked={post.isLiked} onToggle={like.toggle} />
            <p className="font-semibold">{formatCount(post.likes, 'like', 'likes')}</p>
            <div className="ml-auto">
              <SaveButton isSaved={post.isSaved} onToggle={save.toggle} />
            </div>
          </div>
          <ToggleError kind="like" error={like.error} />
          <ToggleError kind="save" error={save.error} />
        </div>
        <PostComments
          id={commentsId}
          postId={post.id}
          viewerId={viewerId}
          layout="dialog"
          onNavigate={onNavigate}
        />
      </div>
    </>
  );
}
