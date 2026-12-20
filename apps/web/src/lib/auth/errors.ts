import { SUBMIT_FAILED_MESSAGE } from '@/lib/forms';

import { AuthRequestError } from './submit';

export const INVALID_CREDENTIALS_MESSAGE = 'Invalid email or password. Please try again.';
export const EMAIL_TAKEN_MESSAGE = 'An account with this email already exists.';
export const TOO_MANY_ATTEMPTS_MESSAGE = 'Too many attempts. Please wait a moment and try again.';

/**
 * Better Auth codes the forms explain. Sign-in uses one code for a wrong password and an unknown
 * email. A Map, not an object, so a code like `toString` never finds an inherited property.
 */
const MESSAGES_BY_CODE: ReadonlyMap<string, string> = new Map([
  ['INVALID_EMAIL_OR_PASSWORD', INVALID_CREDENTIALS_MESSAGE],
  ['USER_ALREADY_EXISTS', EMAIL_TAKEN_MESSAGE],
  ['USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL', EMAIL_TAKEN_MESSAGE],
]);

const TOO_MANY_REQUESTS = 429;

/**
 * The message a form shows for a failed auth request. Only refusals the user can act on get their
 * own text; everything else (server errors, a dropped connection, unknown codes) gets the generic
 * message, so an outage never looks like a wrong password. The server's own `message` is never
 * shown: it is written for developers and may change with the library.
 */
export function authErrorMessage(error: unknown): string {
  if (!(error instanceof AuthRequestError)) return SUBMIT_FAILED_MESSAGE;
  if (error.status === TOO_MANY_REQUESTS) return TOO_MANY_ATTEMPTS_MESSAGE;
  return MESSAGES_BY_CODE.get(error.code ?? '') ?? SUBMIT_FAILED_MESSAGE;
}
