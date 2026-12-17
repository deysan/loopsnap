'use client';

import { useId, type ComponentProps, type ReactNode } from 'react';
import {
  Controller,
  type Control,
  type FieldPath,
  type FieldPathByValue,
  type FieldValues,
} from 'react-hook-form';

import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';

type InputProps = Omit<
  ComponentProps<typeof Input>,
  // Owned by the form: value and handlers come from React Hook Form, ids and ARIA from this component.
  | 'id'
  | 'name'
  | 'value'
  | 'defaultValue'
  | 'onChange'
  | 'onBlur'
  | 'aria-invalid'
  | 'aria-describedby'
>;

export type TextFieldProps<TValues extends FieldValues> = InputProps & {
  control: Control<TValues>;
  /** Only string fields: a text input cannot hold other values. */
  name: FieldPathByValue<TValues, string | undefined>;
  label: ReactNode;
  description?: ReactNode;
  /**
   * Fields to validate again when this one changes, once the form has been submitted.
   * Example: the password re-checks its confirmation.
   */
  deps?: FieldPath<TValues> | FieldPath<TValues>[];
};

/**
 * A labelled text input bound to a React Hook Form field. Links the label to the input and
 * announces the description and the validation error through `aria-describedby`.
 */
export function TextField<TValues extends FieldValues>({
  control,
  name,
  label,
  description,
  deps,
  disabled,
  ...inputProps
}: TextFieldProps<TValues>) {
  const id = useId();
  const descriptionId = `${id}-description`;
  const errorId = `${id}-error`;

  return (
    <Controller
      control={control}
      name={name}
      // RHF owns `disabled`: it reaches the input through `field`, and disabled values are left out on submit.
      // So this is for fields that must not be sent; to block a form while it submits, use a disabled <fieldset>.
      disabled={disabled}
      // With a resolver, RHF ignores validation rules but still honours `deps`.
      rules={deps ? { deps } : undefined}
      render={({ field, fieldState }) => {
        const describedBy =
          [
            description ? descriptionId : null,
            // FieldError renders nothing for an error without a message; never point at a missing id.
            fieldState.error?.message ? errorId : null,
          ]
            .filter(Boolean)
            .join(' ') || undefined;

        return (
          <Field data-invalid={fieldState.invalid} data-disabled={field.disabled}>
            <FieldLabel htmlFor={id}>{label}</FieldLabel>
            <Input
              {...inputProps}
              {...field}
              // Keeps the input controlled when a field has no default value.
              value={field.value ?? ''}
              id={id}
              aria-invalid={fieldState.invalid}
              aria-describedby={describedBy}
            />
            {description ? (
              <FieldDescription id={descriptionId}>{description}</FieldDescription>
            ) : null}
            <FieldError id={errorId} errors={[fieldState.error]} />
          </Field>
        );
      }}
    />
  );
}
