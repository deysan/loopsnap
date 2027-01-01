'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  BIO_MAX_LENGTH,
  editableProfileSchema,
  type EditableProfile,
  type UserProfile,
} from '@repo/trpc/schemas';
import { LoaderCircle } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';

import { FormRootError } from '@/components/form/form-root-error';
import { TextField } from '@/components/form/text-field';
import { useFormSubmit } from '@/components/form/use-form-submit';
import { useRestoreFocusAfterSubmit } from '@/components/form/use-restore-focus-after-submit';
import { ConsentSettings } from '@/components/motion/consent-settings';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { requestErrorMessage } from '@/lib/api-errors';

import { useUpdateProfile } from './use-update-profile';

export const UPDATE_PROFILE_FAILED_MESSAGE = 'Your profile could not be saved. Please try again.';

type EditProfileProps = { profile: Pick<UserProfile, 'name' | 'bio' | 'website'> };

/** The "Edit profile" button on one's own profile, and its dialog. */
export function EditProfile({ profile }: EditProfileProps) {
  const [open, setOpen] = useState(false);
  const { mutateAsync: updateProfile, isPending } = useUpdateProfile();

  const handleOpenChange = (next: boolean) => {
    // Closing now would hide the result of the save that is running.
    if (next || !isPending) setOpen(next);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger render={<Button variant="outline" size="sm" />}>Edit profile</DialogTrigger>
      <DialogContent
        showCloseButton={!isPending}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle>Edit profile</DialogTitle>
        </DialogHeader>
        <EditProfileForm
          profile={profile}
          onSave={async (changed) => {
            await updateProfile(changed);
          }}
          onSaved={() => setOpen(false)}
        />
        {/* Outside of the form: it is saved at once, and never sends or resets what is typed there. */}
        {/* Its question would close together with this dialog, when the save ends. */}
        <ConsentSettings isDisabled={isPending || !open} />
      </DialogContent>
    </Dialog>
  );
}

type EditProfileFormProps = EditProfileProps & {
  onSave: (changed: EditableProfile) => Promise<void>;
  onSaved: () => void;
};

/** Lives only while the dialog is open, so every opening starts with the saved profile. */
function EditProfileForm({ profile, onSave, onSaved }: EditProfileFormProps) {
  const form = useForm<EditableProfile>({
    resolver: zodResolver(editableProfileSchema),
    defaultValues: {
      name: profile.name,
      bio: profile.bio ?? '',
      website: profile.website ?? '',
    },
  });
  const { submit, isBusy } = useFormSubmit(form, {
    onSubmit: onSave,
    onSuccess: onSaved,
    errorMessage: (error) => requestErrorMessage(error, UPDATE_PROFILE_FAILED_MESSAGE),
  });
  const { isSubmitting, errors } = form.formState;
  const saveButton = useRef<HTMLButtonElement>(null);
  useRestoreFocusAfterSubmit({ isSubmitting, errors }, saveButton);
  const bio = useWatch({ control: form.control, name: 'bio' });
  const bioId = useId();

  return (
    <form onSubmit={submit} noValidate aria-busy={isBusy}>
      <fieldset disabled={isBusy} className="grid gap-4">
        {/* No `maxLength`: a name that is cut off without a word looks like a bug. */}
        <TextField
          control={form.control}
          name="name"
          label="Name"
          type="text"
          autoComplete="name"
        />
        <Field data-invalid={errors.bio !== undefined}>
          <FieldLabel htmlFor={bioId}>Bio</FieldLabel>
          <Textarea
            id={bioId}
            placeholder="Tell people about yourself…"
            rows={4}
            maxLength={BIO_MAX_LENGTH}
            aria-invalid={errors.bio !== undefined}
            aria-describedby={`${bioId}-count${errors.bio ? ` ${bioId}-error` : ''}`}
            className="field-sizing-fixed resize-none"
            {...form.register('bio')}
          />
          <FieldDescription id={`${bioId}-count`}>
            {`${bio.length}/${BIO_MAX_LENGTH} characters`}
          </FieldDescription>
          <FieldError id={`${bioId}-error`} errors={[errors.bio]} />
        </Field>
        <TextField
          control={form.control}
          name="website"
          label="Website"
          type="url"
          autoComplete="url"
          placeholder="https://example.com"
        />
        <FormRootError error={errors.root} />
        {/* Not a `DialogFooter`, which looks like the end of the dialog: a part follows below. */}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
          <Button ref={saveButton} type="submit">
            {isBusy ? <LoaderCircle aria-hidden className="animate-spin" /> : null}
            Save
          </Button>
        </div>
      </fieldset>
    </form>
  );
}
