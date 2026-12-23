'use client';

import type { Comment } from '@repo/trpc/schemas';
import { Trash2Icon } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { UserAvatar } from '@/components/dashboard/user-avatar';
import { Button } from '@/components/ui/button';
import { formatRelativeTime } from '@/lib/format';

const COMMENT_AVATAR_SIZE = 32;

type CommentItemProps = {
  comment: Comment;
  /** The moment the comment's age is measured from (when the comments were loaded). */
  now: Date;
  /** The user has just written it: the list scrolls to it. */
  isNew: boolean;
  /** Asks to delete the comment; left out when the reader may not. Gets the button that was used. */
  onDelete?: (button: HTMLElement) => void;
};

/** One comment: author, text, age and, for its author, the delete button. */
export function CommentItem({ comment, now, isNew, onDelete }: CommentItemProps) {
  const item = useRef<HTMLLIElement>(null);
  const author = { name: comment.user.username, image: comment.user.avatar };

  useEffect(() => {
    if (isNew) item.current?.scrollIntoView({ block: 'nearest' });
  }, [isNew]);

  return (
    <li ref={item} className="flex items-start gap-3">
      <UserAvatar user={author} size={COMMENT_AVATAR_SIZE} />
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-semibold break-words">{author.name}</p>
        <p className="break-words whitespace-pre-line">{comment.text}</p>
        <time dateTime={comment.createdAt} className="text-xs text-muted-foreground">
          {formatRelativeTime(new Date(comment.createdAt), now)}
        </time>
      </div>
      {onDelete ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Delete comment"
          title="Delete comment"
          className="text-muted-foreground"
          onClick={(event) => onDelete(event.currentTarget)}
        >
          <Trash2Icon aria-hidden />
        </Button>
      ) : null}
    </li>
  );
}
