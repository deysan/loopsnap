'use client';

import { LoaderCircle } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { FieldError } from '@/components/ui/field';

type DeleteCommentDialogProps = {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  /** The delete is running: the dialog waits for its result. */
  isDeleting: boolean;
  /** Why the last try failed. */
  error: string | undefined;
  /** The element that gets the focus when the dialog closes. */
  returnFocus: () => HTMLElement | null;
};

/** Asks before a comment is deleted, because that cannot be undone. */
export function DeleteCommentDialog({
  open,
  onClose,
  onConfirm,
  isDeleting,
  error,
  returnFocus,
}: DeleteCommentDialogProps) {
  const handleOpenChange = (next: boolean) => {
    // Closing now would hide the result of the delete that is running.
    if (!next && !isDeleting) onClose();
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent showCloseButton={false} finalFocus={returnFocus}>
        <DialogHeader>
          <DialogTitle>Delete comment?</DialogTitle>
          <DialogDescription>This cannot be undone.</DialogDescription>
        </DialogHeader>
        <FieldError>{error}</FieldError>
        <DialogFooter>
          <DialogClose disabled={isDeleting} render={<Button variant="outline" />}>
            Cancel
          </DialogClose>
          {/* Keeps the focus while it is disabled, so a keyboard user can try again after a failure. */}
          <Button
            variant="destructive"
            disabled={isDeleting}
            focusableWhenDisabled
            // Solid: the variant's red text on pale red has too little contrast.
            className="bg-destructive text-white hover:bg-destructive hover:brightness-90 data-disabled:opacity-50 dark:bg-destructive dark:text-background dark:hover:bg-destructive"
            onClick={onConfirm}
          >
            {isDeleting ? <LoaderCircle aria-hidden className="animate-spin" /> : null}
            Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
