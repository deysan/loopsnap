'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { Camera, LoaderCircle } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';

import { UserAvatar } from '@/components/dashboard/user-avatar';
import { FormRootError } from '@/components/form/form-root-error';
import { useFormSubmit } from '@/components/form/use-form-submit';
import { PhotoDropZone } from '@/components/photo/photo-drop-zone';
import { PhotoPreview } from '@/components/photo/photo-preview';
import { usePhotoPicker } from '@/components/photo/use-photo-picker';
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
import { photoSchema } from '@/lib/photo/schemas';

const avatarFormSchema = z.object({ photo: photoSchema });
type AvatarFormValues = z.input<typeof avatarFormSchema>;
type AvatarFormData = z.output<typeof avatarFormSchema>;

const EMPTY: AvatarFormValues = { photo: null };

type ChangeAvatarDialogProps = {
  user: Pick<UserSummary, 'name' | 'image'>;
  /** Makes the photo the user's picture. A rejection's message is shown in the dialog, which stays open. */
  onUpdate: (photo: File) => Promise<void>;
};

/**
 * The small camera button on the user's picture and its "Update profile picture" dialog: the
 * current picture with a drop area, then a round preview of the chosen photo.
 *
 * Every opening starts empty: unlike a post's caption, a chosen photo is no work to lose. While
 * updating, the form is disabled and the dialog cannot be closed.
 */
export function ChangeAvatarDialog({ user, onUpdate }: ChangeAvatarDialogProps) {
  const [open, setOpen] = useState(false);
  const form = useForm<AvatarFormValues, unknown, AvatarFormData>({
    resolver: zodResolver(avatarFormSchema),
    defaultValues: EMPTY,
  });
  const photo = useWatch({ control: form.control, name: 'photo' });
  const picker = usePhotoPicker((next) => {
    // A failed update's message was about the old photo.
    form.clearErrors('root');
    form.setValue('photo', next);
  });
  const { submit, isBusy } = useFormSubmit(form, {
    onSubmit: (data) => onUpdate(data.photo),
    onSuccess: () => setOpen(false),
    errorMessage: (error) => (error instanceof Error ? error.message : String(error)),
  });

  const handleOpenChange = (next: boolean) => {
    // Closing now would hide the result of the update that is running.
    if (!next && form.formState.isSubmitting) return;
    if (next) {
      picker.clear();
      form.reset(EMPTY);
    }
    setOpen(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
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
            <FormRootError error={form.formState.errors.root} />

            <DialogFooter>
              <Button type="submit" disabled={!photo || isBusy}>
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
