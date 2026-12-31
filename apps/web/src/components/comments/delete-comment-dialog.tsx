import { ConfirmDialog, type ConfirmDialogProps } from '@/components/confirm-dialog';

type DeleteCommentDialogProps = Pick<
  ConfirmDialogProps,
  'open' | 'onClose' | 'onConfirm' | 'error' | 'returnFocus'
> & {
  /** The delete is running: the dialog waits for its result. */
  isDeleting: boolean;
};

/** Asks before a comment is deleted, because that cannot be undone. */
export function DeleteCommentDialog({ isDeleting, ...props }: DeleteCommentDialogProps) {
  return (
    <ConfirmDialog
      {...props}
      isBusy={isDeleting}
      title="Delete comment?"
      description="This cannot be undone."
      confirmLabel="Delete"
      cancelLabel="Cancel"
    />
  );
}
