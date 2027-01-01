'use client';

import { useId } from 'react';
import { Controller, type Control, type FieldPathByValue, type FieldValues } from 'react-hook-form';

import { Field, FieldError, FieldLabel } from '@/components/ui/field';

type CheckboxFieldProps<TValues extends FieldValues> = {
  control: Control<TValues>;
  /** Only yes-or-no fields. */
  name: FieldPathByValue<TValues, boolean | undefined>;
  label: string;
};

/**
 * A labelled checkbox bound to a React Hook Form field, the sister of `TextField`: a click on the
 * label toggles it, and the validation error is announced through `aria-describedby`.
 */
export function CheckboxField<TValues extends FieldValues>({
  control,
  name,
  label,
}: CheckboxFieldProps<TValues>) {
  const id = useId();
  const errorId = `${id}-error`;

  return (
    <Controller
      control={control}
      name={name}
      render={({ field: { value, ...field }, fieldState }) => (
        <Field data-invalid={fieldState.invalid}>
          <div className="flex items-center gap-2">
            <input
              {...field}
              type="checkbox"
              // Keeps the input controlled when the field has no default value.
              checked={value ?? false}
              id={id}
              aria-invalid={fieldState.invalid}
              // FieldError renders nothing for an error without a message; never point at a missing id.
              aria-describedby={fieldState.error?.message ? errorId : undefined}
              className="size-4 shrink-0 accent-primary"
            />
            <FieldLabel htmlFor={id} className="cursor-pointer">
              {label}
            </FieldLabel>
          </div>
          {/* Outside the label, or the error would become part of the checkbox's name. */}
          <FieldError id={errorId} errors={[fieldState.error]} />
        </Field>
      )}
    />
  );
}
