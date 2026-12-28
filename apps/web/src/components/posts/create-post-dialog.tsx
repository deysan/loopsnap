'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { CAPTION_MAX_LENGTH } from '@repo/trpc/schemas';
import { LoaderCircle, Plus } from 'lucide-react';
import { useId, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';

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
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import {
  createPostFormSchema,
  type CreatePostFormData,
  type CreatePostFormValues,
} from '@/lib/posts/schemas';

const EMPTY: CreatePostFormValues = { photo: null, caption: '' };

type CreatePostDialogProps = {
  /** Shares the post. A rejection's message is shown in the dialog, which stays open. */
  onShare: (data: CreatePostFormData) => Promise<void>;
};

/**
 * The "Create post" button (fixed at the bottom right of large screens, in the flow on smaller ones)
 * and its "Create new post" dialog: a photo picked or dropped, a preview, a caption, and "Share".
 *
 * The form lives outside the dialog's popup, so a draft survives closing the dialog with Escape;
 * "Back" clears it. While sharing, the form is disabled and the dialog cannot be closed.
 */
export function CreatePostDialog({ onShare }: CreatePostDialogProps) {
  const [open, setOpen] = useState(false);
  const captionId = useId();

  const form = useForm<CreatePostFormValues, unknown, CreatePostFormData>({
    resolver: zodResolver(createPostFormSchema),
    defaultValues: EMPTY,
  });
  const picker = usePhotoPicker((photo) => {
    // A failed share's message was about the old photo.
    form.clearErrors('root');
    form.setValue('photo', photo, { shouldDirty: true });
  });
  // Share is enabled from the current values, not `formState.isValid`: a failed share sets a root
  // error, which RHF counts as invalid, and the user must be able to try again at once.
  const values = useWatch({ control: form.control });
  const canShare = createPostFormSchema.safeParse(values).success;
  const { submit, isBusy } = useFormSubmit(form, {
    onSubmit: onShare,
    onSuccess: () => setOpen(false),
    errorMessage: (error) => (error instanceof Error ? error.message : String(error)),
  });

  const clear = () => {
    picker.clear();
    form.reset(EMPTY);
  };

  const handleOpenChange = (next: boolean) => {
    // Closing now would hide the result of the share that is running.
    if (!next && form.formState.isSubmitting) return;
    // After a successful share, the next opening starts empty. Resetting here and not on success
    // keeps the form disabled until the dialog has closed.
    if (next && form.formState.isSubmitSuccessful) clear();
    setOpen(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger
        render={
          <Button
            aria-label="Create post"
            className="size-11 rounded-full lg:fixed lg:right-6 lg:bottom-6 lg:z-40 lg:size-14 lg:shadow-lg lg:hover:shadow-xl"
          />
        }
      >
        <Plus aria-hidden className="size-6" />
      </DialogTrigger>
      <DialogContent
        // While sharing the dialog cannot close, so its close button is not offered.
        showCloseButton={!isBusy}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle>Create new post</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} noValidate aria-busy={isBusy}>
          <fieldset disabled={isBusy} className="grid gap-4">
            {picker.previewUrl ? (
              <PhotoPreview src={picker.previewUrl} onRemove={picker.clear} />
            ) : (
              <PhotoDropZone onSelect={picker.select} />
            )}
            {picker.error ? <FieldError>{picker.error}</FieldError> : null}

            <Field>
              <FieldLabel htmlFor={captionId}>Caption</FieldLabel>
              <Textarea
                id={captionId}
                placeholder="Write a caption…"
                rows={3}
                maxLength={CAPTION_MAX_LENGTH}
                className="field-sizing-fixed resize-none"
                {...form.register('caption')}
              />
            </Field>

            <FormRootError error={form.formState.errors.root} />

            <DialogFooter>
              <Button type="button" variant="outline" onClick={clear}>
                Back
              </Button>
              <Button type="submit" disabled={!canShare || isBusy}>
                {isBusy ? <LoaderCircle aria-hidden className="animate-spin" /> : null}
                Share
              </Button>
            </DialogFooter>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  );
}
