'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import type { Animation, UploadedImage } from '@repo/trpc/schemas';
import { useForm, useWatch } from 'react-hook-form';

import { useFormSubmit } from '@/components/form/use-form-submit';
import { usePhotoPicker } from '@/components/photo/use-photo-picker';
import { FIRST_STYLE } from '@/lib/motion/styles';
import {
  createPostFormSchema,
  postDraftSchema,
  type CreatePostFormData,
  type PostDraftData,
  type PostDraftValues,
} from '@/lib/posts/schemas';

const EMPTY: PostDraftValues = { photo: null, caption: '', preset: FIRST_STYLE, prompt: '' };

export type PostDraft = ReturnType<typeof usePostDraft>;

type PostDraftOptions = {
  /** A rejection's message is shown in the form. */
  onShare: (data: CreatePostFormData) => Promise<void>;
  onShared: () => void;
};

/** One post that is being written: its photo, caption, style and prompt, and how it is shared. */
export function usePostDraft({ onShare, onShared }: PostDraftOptions) {
  const form = useForm<PostDraftValues, unknown, PostDraftData>({
    resolver: zodResolver(postDraftSchema),
    defaultValues: EMPTY,
  });
  const picker = usePhotoPicker((photo) => {
    // A failed share's message was about the old photo.
    form.clearErrors('root');
    form.setValue('photo', photo, { shouldDirty: true });
  });
  const [photo, caption, preset, prompt] = useWatch({
    control: form.control,
    name: ['photo', 'caption', 'preset', 'prompt'],
  });
  const { submit, isBusy } = useFormSubmit(form, {
    onSubmit: (data) => onShare({ photo: data.photo, caption: data.caption }),
    onSuccess: onShared,
    errorMessage: (error) => (error instanceof Error ? error.message : String(error)),
  });

  return {
    form,
    picker,
    photo,
    preset,
    prompt,
    /** Address of the chosen photo, in the browser or on the server. */
    photoUrl: photo && !(photo instanceof File) ? photo.url : picker.previewUrl,
    // From the current values, not `formState.isValid`: a failed share sets a root error, which RHF
    // counts as invalid, and the user must be able to try again at once.
    canShare: createPostFormSchema.safeParse({ photo, caption }).success,
    submit,
    /** Being shared, or shared and not cleared yet. */
    isBusy,
    isSharing: form.formState.isSubmitting,
    /** Whether there is something to lose, as of the last render. */
    hasInput: photo !== null || caption !== '',
    /** Whether there is nothing to lose. Asks the form, so it is right also after a wait. */
    isEmpty: () => {
      const values = form.getValues();
      return values.photo === null && values.caption === '';
    },
    clear: () => {
      picker.clear();
      form.reset(EMPTY);
    },
    /** The photo is stored now: from here on its key is used, not the file. */
    setUploaded: (image: UploadedImage) => {
      picker.clear();
      form.setValue('photo', image, { shouldDirty: true });
    },
    /** Starts from a loop that the page did not know, for example after a reload. */
    fillFrom: ({ imageKey, image, preset, prompt }: Animation) => {
      picker.clear();
      form.reset({ ...EMPTY, photo: { key: imageKey, url: image }, preset, prompt: prompt ?? '' });
    },
  };
}
