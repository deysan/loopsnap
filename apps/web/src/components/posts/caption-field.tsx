import { CAPTION_MAX_LENGTH } from '@repo/trpc/schemas';
import { useId } from 'react';
import type { UseFormRegisterReturn } from 'react-hook-form';

import { Field, FieldLabel } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';

/** The caption of a new post, for a photo and for a loop. */
export function CaptionField({ registration }: { registration: UseFormRegisterReturn }) {
  const id = useId();

  return (
    <Field>
      <FieldLabel htmlFor={id}>Caption</FieldLabel>
      <Textarea
        id={id}
        placeholder="Write a caption…"
        rows={3}
        maxLength={CAPTION_MAX_LENGTH}
        className="field-sizing-fixed resize-none"
        {...registration}
      />
    </Field>
  );
}
