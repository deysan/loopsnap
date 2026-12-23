'use client';

import { Camera, LoaderCircle } from 'lucide-react';

import { UserAvatar } from '@/components/dashboard/user-avatar';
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
import type { UserSummary } from '@/lib/dashboard/types';

type ChangeAvatarDialogProps = {
  user: Pick<UserSummary, 'name' | 'image'>;
  /** Makes the photo the user's picture. A rejection's message is shown in the dialog, which stays open. */
  onUpdate: (photo: File) => Promise<void>;
};

/**
 * The small camera button on the user's picture and its "Update profile picture" dialog: the
 * current picture with a drop area, then a round preview of the chosen photo.
 */
export function ChangeAvatarDialog({ user, onUpdate }: ChangeAvatarDialogProps) {
  const { open, onOpenChange, picker, submit, isBusy, canSubmit, error, submitButton } =
    usePhotoDialog(onUpdate);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger
        render={
          <Button
            size="icon"
            aria-label="Change avatar"
            title="Change avatar"
            className="absolute -right-1 -bottom-1 size-6 rounded-full"
          />
        }
      >
        <Camera aria-hidden className="size-3.5" />
      </DialogTrigger>
      <DialogContent
        showCloseButton={!isBusy}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle>Update profile picture</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} noValidate aria-busy={isBusy}>
          <fieldset disabled={isBusy} className="grid gap-4">
            {picker.previewUrl ? (
              <PhotoPreview src={picker.previewUrl} onRemove={picker.clear} shape="circle" />
            ) : (
              <>
                <UserAvatar user={user} size={96} eager className="mx-auto" />
                <PhotoDropZone onSelect={picker.select} />
              </>
            )}
            {picker.error ? <FieldError>{picker.error}</FieldError> : null}
            <FormRootError error={error} />

            <DialogFooter>
              <Button ref={submitButton} type="submit" disabled={!canSubmit}>
                {isBusy ? <LoaderCircle aria-hidden className="animate-spin" /> : null}
                {isBusy ? 'Updating…' : 'Update avatar'}
              </Button>
            </DialogFooter>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  );
}
