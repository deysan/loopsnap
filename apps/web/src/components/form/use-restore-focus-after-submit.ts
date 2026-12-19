import { useEffect, useRef, type RefObject } from 'react';
import type { FieldErrors, FieldValues } from 'react-hook-form';

type SubmitState<TValues extends FieldValues> = {
  isSubmitting: boolean;
  errors: FieldErrors<TValues>;
};

/**
 * Gives focus back after a submit that reached the handler. The forms disable a `<fieldset>` while
 * submitting, and the browser moves focus from a control that becomes disabled (the submit button,
 * or the input where the user pressed Enter) to `<body>`, so a keyboard user would start again from
 * the top of the page. When the submit settles, this focuses `target` (the submit button), but only
 * if focus is still lost: after a validation error React Hook Form focuses the first invalid field
 * itself, and focus the user moved elsewhere stays where it is.
 */
export function useRestoreFocusAfterSubmit<TValues extends FieldValues>(
  { isSubmitting, errors }: SubmitState<TValues>,
  target: RefObject<HTMLElement | null>,
) {
  const wasSubmitting = useRef(false);
  const hasFieldErrors = Object.keys(errors).some((name) => name !== 'root');

  useEffect(() => {
    const settled = wasSubmitting.current && !isSubmitting;
    wasSubmitting.current = isSubmitting;
    if (!settled || hasFieldErrors) return;

    const active = document.activeElement;
    if (active === null || active === document.body) target.current?.focus();
  }, [isSubmitting, hasFieldErrors, target]);
}
