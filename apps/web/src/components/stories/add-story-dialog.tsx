'use client';

import { LoaderCircle, Plus } from 'lucide-react';

import { FormRootError } from '@/components/form/form-root-error';
import { PhotoDropZone } from '@/components/photo/photo-drop-zone';
import { PhotoPreview } from '@/components/photo/photo-preview';
import { usePhotoDialog } from '@/components/photo/use-photo-dialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { FieldError } from '@/components/ui/field';

type AddStoryDialogProps = {
  /** Shares the photo as a story. A rejection's message is shown in the dialog, which stays open. */
  onShare: (photo: File) => Promise<void>;
};

/** The small plus button on "Your story" and its dialog: a drop area, then the chosen photo. */
export function AddStoryDialog({ onShare }: AddStoryDialogProps) {
  const { open, onOpenChange, picker, submit, isBusy, canSubmit, error, submitButton } =
    usePhotoDialog(onShare);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger
        render={
          <Button
            size="icon"
            aria-label="Add to your story"
            title="Add to your story"
            className="absolute right-0 bottom-0 size-6 rounded-full border-2 border-card"
          />
        }
      >
        <Plus aria-hidden className="size-3.5" />
      </DialogTrigger>
      <DialogContent
        showCloseButton={!isBusy}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle>Add to your story</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} noValidate aria-busy={isBusy}>
          <fieldset disabled={isBusy} className="grid gap-4">
            {picker.previewUrl ? (
              <PhotoPreview src={picker.previewUrl} onRemove={picker.clear} shape="whole" />
            ) : (
              <PhotoDropZone onSelect={picker.select} />
            )}
            {picker.error ? <FieldError>{picker.error}</FieldError> : null}
            <FormRootError error={error} />

            <DialogFooter>
              {picker.previewUrl ? (
                <Button type="button" variant="outline" onClick={picker.clear}>
                  Back
                </Button>
              ) : null}
              <Button ref={submitButton} type="submit" disabled={!canSubmit}>
                {isBusy ? <LoaderCircle aria-hidden className="animate-spin" /> : null}
                {isBusy ? 'Sharing…' : 'Share to story'}
              </Button>
            </DialogFooter>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  );
}
