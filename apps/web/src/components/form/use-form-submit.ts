import type { FormEvent } from 'react';
import type { FieldValues, UseFormReturn } from 'react-hook-form';

import { SUBMIT_FAILED_MESSAGE } from '@/lib/forms';

type FormSubmitOptions<TData> = {
  /** Receives the validated data. A rejection becomes the form-level (root) error. */
  onSubmit: (data: TData) => Promise<void>;
  /** Runs once after `onSubmit` resolved, for example to navigate away. */
  onSuccess?: () => void;
  /** Turns a rejection into the message shown above the submit button. */
  errorMessage?: (error: unknown) => string;
};

const genericMessage = () => SUBMIT_FAILED_MESSAGE;

/**
 * The one submit path of our forms: validate with the form's resolver, call `onSubmit`, show a
 * failure as the root error, and call `onSuccess` when it worked.
 *
 * `isBusy` stays true after a successful submit, not only while it runs: a form that navigates
 * away on success would otherwise come back to life for the moment the navigation takes, and a
 * second click would send the request again. A failed submit (root error set) or a validation
 * error leaves `isSubmitSuccessful` false, so the form is usable again.
 */
export function useFormSubmit<TValues extends FieldValues, TContext, TData>(
  form: UseFormReturn<TValues, TContext, TData>,
  { onSubmit, onSuccess, errorMessage = genericMessage }: FormSubmitOptions<TData>,
) {
  const { isSubmitting, isSubmitSuccessful } = form.formState;

  const handle = form.handleSubmit(async (data) => {
    try {
      await onSubmit(data);
    } catch (error) {
      form.setError('root', { message: errorMessage(error) });
      return;
    }
    onSuccess?.();
  });

  return {
    submit: (event: FormEvent<HTMLFormElement>) => void handle(event),
    isBusy: isSubmitting || isSubmitSuccessful,
  };
}
