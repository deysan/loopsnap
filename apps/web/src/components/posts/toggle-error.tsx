import { FieldError } from '@/components/ui/field';
import { requestErrorMessage } from '@/lib/api-errors';

import type { ToggleKind } from './use-post-toggle';

export const LIKE_FAILED_MESSAGE = 'Your like could not be changed. Please try again.';
export const SAVE_FAILED_MESSAGE = 'Your saved posts could not be changed. Please try again.';

const MESSAGES: Record<ToggleKind, string> = {
  like: LIKE_FAILED_MESSAGE,
  save: SAVE_FAILED_MESSAGE,
};

/** Says below the buttons that the last click on one failed; the button itself has gone back. */
export function ToggleError({ kind, error }: { kind: ToggleKind; error: unknown }) {
  return error ? <FieldError>{requestErrorMessage(error, MESSAGES[kind])}</FieldError> : null;
}
