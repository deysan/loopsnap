'use client';

import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { isUnauthorized, requestErrorMessage } from '@/lib/api-errors';
import { useTRPC } from '@/lib/trpc/client';
import { cn } from '@/lib/utils';

import { CommentForm } from './comment-form';
import { CommentItem } from './comment-item';
import { DeleteCommentDialog } from './delete-comment-dialog';
import { useDeleteComment } from './use-comments';

export const DELETE_COMMENT_FAILED_MESSAGE = 'The comment could not be deleted. Please try again.';

type PostCommentsProps = {
  /** For the button that opens the section (`aria-controls`). */
  id: string;
  postId: string;
  /** The signed-in user, who can delete their own comments. */
  viewerId: string;
  /**
   * `card`: the list scrolls by itself. `dialog`: the parent, a column, scrolls as a whole, and the
   * form stays at its bottom.
   */
  layout?: 'card' | 'dialog';
  /** The reader goes to the profile of someone who commented. */
  onNavigate?: () => void;
};

/** The open comments of one post: the list, the form and the question before a delete. */
export function PostComments({
  id,
  postId,
  viewerId,
  layout = 'card',
  onNavigate,
}: PostCommentsProps) {
  const isInDialog = layout === 'dialog';
  const [addedId, setAddedId] = useState<string>();
  const [deletingId, setDeletingId] = useState<string>();
  const [isAsking, setIsAsking] = useState(false);
  const deleteComment = useDeleteComment(postId);
  const section = useRef<HTMLDivElement>(null);
  const usedButton = useRef<HTMLElement>(null);

  const askToDelete = (commentId: string, button: HTMLElement) => {
    usedButton.current = button;
    deleteComment.reset();
    setDeletingId(commentId);
    setIsAsking(true);
  };

  const confirmDelete = () => {
    if (deletingId === undefined) return;
    deleteComment.mutate(deletingId, { onSuccess: () => setIsAsking(false) });
  };

  // The button is gone once its comment is deleted, here or in another tab. The dialog then moves
  // the focus to the first thing in the section that takes it: the list, or the field without one.
  const returnFocus = () =>
    usedButton.current?.isConnected ? usedButton.current : section.current;

  return (
    <div
      ref={section}
      id={id}
      role="group"
      aria-label="Comments on this post"
      // Takes the focus when "Try again" goes away with the error.
      tabIndex={-1}
      className={cn(
        'border-t pt-4 outline-none',
        isInDialog ? 'flex grow flex-col gap-4' : 'space-y-4',
      )}
    >
      <CommentList
        postId={postId}
        viewerId={viewerId}
        addedId={addedId}
        scrolls={!isInDialog}
        onDelete={askToDelete}
        onNavigate={onNavigate}
        onRetry={() => section.current?.focus()}
      />
      <div className={cn(isInDialog && 'sticky bottom-0 -mx-4 mt-auto border-t bg-popover p-4')}>
        <CommentForm postId={postId} onAdded={(comment) => setAddedId(comment.id)} />
      </div>
      <DeleteCommentDialog
        open={isAsking}
        onClose={() => setIsAsking(false)}
        onConfirm={confirmDelete}
        isDeleting={deleteComment.isPending}
        error={
          deleteComment.error
            ? requestErrorMessage(deleteComment.error, DELETE_COMMENT_FAILED_MESSAGE)
            : undefined
        }
        returnFocus={returnFocus}
      />
    </div>
  );
}

type CommentListProps = Pick<PostCommentsProps, 'postId' | 'viewerId' | 'onNavigate'> & {
  /** The comment the user has just added. */
  addedId: string | undefined;
  /** The list has a height limit and scrolls by itself. */
  scrolls: boolean;
  onDelete: (commentId: string, button: HTMLElement) => void;
  /** The user loads the comments again after an error. */
  onRetry: () => void;
};

/** Loads the comments and shows them, oldest first, or why there are none to see. */
function CommentList({
  postId,
  viewerId,
  addedId,
  scrolls,
  onDelete,
  onRetry,
  onNavigate,
}: CommentListProps) {
  const trpc = useTRPC();
  const { data, error, dataUpdatedAt, refetch } = useQuery(
    trpc.comments.findByPostId.queryOptions({ postId }),
  );

  if (!data) {
    // After a 401 the provider is already on its way to the sign-in page.
    if (!error || isUnauthorized(error)) {
      return (
        <p role="status" className="text-sm text-muted-foreground">
          Loading comments…
        </p>
      );
    }
    return (
      <div role="alert" className="flex items-center justify-between gap-3 text-sm">
        <p>Could not load the comments.</p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            onRetry();
            void refetch();
          }}
        >
          Try again
        </Button>
      </div>
    );
  }

  if (data.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">No comments yet. Be the first to comment.</p>
    );
  }

  return (
    <ul
      aria-label="Comments"
      // The keyboard has to reach a list that scrolls, even without a button inside.
      tabIndex={0}
      // The padding leaves room for the focus rings of the buttons, which the list would cut off.
      className={cn(
        '-mx-1 space-y-4 rounded-lg p-1 outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
        scrolls && 'max-h-80 overflow-y-auto',
      )}
    >
      {data.map((comment) => (
        <CommentItem
          key={comment.id}
          comment={comment}
          now={new Date(dataUpdatedAt)}
          isNew={comment.id === addedId}
          onNavigate={onNavigate}
          onDelete={
            comment.user.id === viewerId ? (button) => onDelete(comment.id, button) : undefined
          }
        />
      ))}
    </ul>
  );
}
