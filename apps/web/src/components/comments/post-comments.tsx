'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type RefObject } from 'react';

import { Button } from '@/components/ui/button';
import { isUnauthorized, requestErrorMessage } from '@/lib/api-errors';
import { useTRPC } from '@/lib/trpc/client';
import { byCursor } from '@/lib/trpc/pages';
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

type CommentsQuery = {
  data?: { pages: unknown[] };
  isFetching: boolean;
  fetchNextPage: () => Promise<{
    data?: { pages: unknown[] };
    hasNextPage: boolean;
    isError: boolean;
  }>;
};

/**
 * Loads the page before the first comment on a click. Waits for a list that is being read again,
 * because the next page would cancel that, and asks once more when a change to the comments has
 * cancelled the page.
 */
function useEarlierComments(query: CommentsQuery, list: RefObject<HTMLElement | null>) {
  const { isFetching, fetchNextPage } = query;
  const pageCount = query.data?.pages.length ?? 0;
  const [isLoading, setIsLoading] = useState(false);
  const usedButton = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!isLoading || isFetching) return;
    void fetchNextPage().then(({ data, hasNextPage, isError }) => {
      const hasLoaded = (data?.pages.length ?? 0) > pageCount;
      if (hasLoaded || isError || !hasNextPage) setIsLoading(false);
      // The button goes away with the last page; its focus moves on to the list.
      const active = document.activeElement;
      const hasFocus = active === usedButton.current || active === document.body;
      if (!hasNextPage && !isError && hasFocus) list.current?.focus();
    });
  }, [isLoading, isFetching, fetchNextPage, pageCount, list]);

  const load = (button: HTMLElement) => {
    usedButton.current = button;
    setIsLoading(true);
  };
  return { isLoading, load };
}

/**
 * Loads the newest comments and shows them, oldest first, or why there are none to see. A button
 * above them loads the ones before.
 */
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
  const query = useInfiniteQuery(
    trpc.comments.findByPostId.infiniteQueryOptions({ postId }, byCursor),
  );
  const { data, error, dataUpdatedAt, refetch } = query;
  const list = useRef<HTMLUListElement>(null);
  const earlier = useEarlierComments(query, list);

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

  // The first page has the newest comments, so the pages are read from the last one.
  const comments = data.pages.toReversed().flatMap(({ items }) => items);
  if (comments.length === 0 && !query.hasNextPage) {
    return (
      <p className="text-sm text-muted-foreground">No comments yet. Be the first to comment.</p>
    );
  }

  return (
    <>
      {query.hasNextPage ? (
        <div className="space-y-2">
          {query.isFetchNextPageError && !isUnauthorized(error) ? (
            <p role="alert" className="text-sm">
              Could not load earlier comments.
            </p>
          ) : null}
          <Button
            type="button"
            variant="link"
            size="sm"
            className="px-0"
            // Not disabled while it loads, because that would drop the focus.
            onClick={({ currentTarget }) => earlier.load(currentTarget)}
          >
            {earlier.isLoading ? 'Loading earlier comments…' : 'View earlier comments'}
          </Button>
        </div>
      ) : null}
      <ul
        ref={list}
        aria-label="Comments"
        // The keyboard has to reach a list that scrolls, even without a button inside.
        tabIndex={0}
        // The padding leaves room for the focus rings of the buttons, which the list would cut off.
        className={cn(
          '-mx-1 space-y-4 rounded-lg p-1 outline-none focus-visible:ring-3 focus-visible:ring-ring/50',
          scrolls && 'max-h-80 overflow-y-auto',
        )}
      >
        {comments.map((comment) => (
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
    </>
  );
}
