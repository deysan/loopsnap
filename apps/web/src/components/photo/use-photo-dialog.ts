'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';

import { useFormSubmit } from '@/components/form/use-form-submit';
import { useRestoreFocusAfterSubmit } from '@/components/form/use-restore-focus-after-submit';
import { photoSchema } from '@/lib/photo/schemas';

import { usePhotoPicker } from './use-photo-picker';

const photoFormSchema = z.object({ photo: photoSchema });
type PhotoFormValues = z.input<typeof photoFormSchema>;
type PhotoFormData = z.output<typeof photoFormSchema>;

const EMPTY: PhotoFormValues = { photo: null };

/**
 * The state of a dialog whose whole form is one photo: pick it, see it, send it.
 *
 * Every opening starts empty: a chosen photo is no work to lose. While sending, `isBusy` is true
 * and the dialog cannot be closed. A rejection of `onSend` shows its message and keeps the dialog
 * and the photo.
 */
export function usePhotoDialog(onSend: (photo: File) => Promise<void>) {
  const [open, setOpen] = useState(false);
  const submitButton = useRef<HTMLButtonElement>(null);
  const form = useForm<PhotoFormValues, unknown, PhotoFormData>({
    resolver: zodResolver(photoFormSchema),
    defaultValues: EMPTY,
  });
  const photo = useWatch({ control: form.control, name: 'photo' });
  const picker = usePhotoPicker((next) => {
    // A failed send's message was about the old photo.
    form.clearErrors('root');
    form.setValue('photo', next);
  });
  const { submit, isBusy } = useFormSubmit(form, {
    onSubmit: (data) => onSend(data.photo),
    onSuccess: () => setOpen(false),
    errorMessage: (error) => (error instanceof Error ? error.message : String(error)),
  });
  const { isSubmitting, errors } = form.formState;
  useRestoreFocusAfterSubmit({ isSubmitting, errors }, submitButton);

  const onOpenChange = (next: boolean) => {
    // Closing now would hide the result of the request that is running.
    if (!next && isSubmitting) return;
    if (next) {
      picker.clear();
      form.reset(EMPTY);
    }
    setOpen(next);
  };

  return {
    open,
    onOpenChange,
    picker,
    submit,
    isBusy,
    canSubmit: photo !== null && !isBusy,
    error: errors.root,
    submitButton,
  };
}
