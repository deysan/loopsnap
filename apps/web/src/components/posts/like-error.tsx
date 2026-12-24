import { FieldError } from '@/components/ui/field';
import { requestErrorMessage } from '@/lib/api-errors';

export const LIKE_FAILED_MESSAGE = 'Your like could not be changed. Please try again.';

/** Says below the heart that the last click on it failed; the heart itself has gone back. */
export function LikeError({ error }: { error: unknown }) {
  return error ? <FieldError>{requestErrorMessage(error, LIKE_FAILED_MESSAGE)}</FieldError> : null;
}
