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

export type ConfirmDialogProps = {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  /** The change is running: the dialog waits for its result. */
  isBusy: boolean;
  /** Why the last try failed. */
  error: string | undefined;
  /** The element that gets the focus when the dialog closes. */
  returnFocus: () => HTMLElement | null;
  title: string;
  description: string;
  /** The button that does it. */
  confirmLabel: string;
  /** The button that leaves everything as it is. */
  cancelLabel: string;
};

/** Asks before something is deleted that the user cannot get back. */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  isBusy,
  error,
  returnFocus,
  title,
  description,
  confirmLabel,
  cancelLabel,
}: ConfirmDialogProps) {
  const handleOpenChange = (next: boolean) => {
    // Closing now would hide the result of the change that is running.
    if (!next && !isBusy) onClose();
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent showCloseButton={false} finalFocus={returnFocus}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <FieldError>{error}</FieldError>
        <DialogFooter>
          <DialogClose disabled={isBusy} render={<Button variant="outline" />}>
            {cancelLabel}
          </DialogClose>
          {/* Keeps the focus while it is disabled, so a keyboard user can try again after a failure. */}
          <Button
            variant="destructive"
            disabled={isBusy}
            focusableWhenDisabled
            // Solid: the variant's red text on pale red has too little contrast.
            className="bg-destructive text-white hover:bg-destructive hover:brightness-90 data-disabled:opacity-50 dark:bg-destructive dark:text-background dark:hover:bg-destructive"
            onClick={onConfirm}
          >
            {isBusy ? (
              <LoaderCircle aria-hidden className="animate-spin motion-reduce:animate-none" />
            ) : null}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
