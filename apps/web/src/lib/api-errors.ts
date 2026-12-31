import type { AppRouter } from '@repo/trpc';
import { TRPCClientError } from '@trpc/client';

import { OFFLINE_MESSAGE, OfflineError, SESSION_ENDED_MESSAGE } from './api-messages';
import { AuthRequestError } from './auth/submit';
import { UploadImageError } from './photo/upload-image';

/** The HTTP status the backend answered a tRPC, upload or auth request with; `undefined` without an answer. */
function statusOf(error: unknown): number | undefined {
  if (error instanceof UploadImageError || error instanceof AuthRequestError) return error.status;
  if (!(error instanceof TRPCClientError)) return undefined;
  return (error as TRPCClientError<AppRouter>).data?.httpStatus;
}

/** The request got no answer: nobody knows whether the backend has received it. */
export function isUnanswered(error: unknown): boolean {
  const isRequest = error instanceof TRPCClientError || error instanceof UploadImageError;
  return isRequest && statusOf(error) === undefined;
}

/** The backend answered that nobody is signed in: the session expired, was revoked or is made up. */
export function isUnauthorized(error: unknown): boolean {
  return statusOf(error) === 401;
}

/** The backend could not make sense of what was sent. */
export function isBadRequest(error: unknown): boolean {
  return statusOf(error) === 400;
}

/** What the request was about does not exist (any more). */
export function isNotFound(error: unknown): boolean {
  return statusOf(error) === 404;
}

/** The change does not fit what is stored: it has been made already, for example in another tab. */
export function isConflict(error: unknown): boolean {
  return statusOf(error) === 409;
}

/** Motion only: the user has not agreed yet that photos go to other companies. */
export function isConsentMissing(error: unknown): boolean {
  return statusOf(error) === 428;
}

/** The user has used something up, or was too fast. */
export function isOverLimit(error: unknown): boolean {
  return statusOf(error) === 429;
}

/** The backend refused the request itself (4xx), so sending it again gives the same answer. */
export function isClientError(error: unknown): boolean {
  const status = statusOf(error);
  return status !== undefined && status >= 400 && status < 500;
}

/** What to tell the user about a failed request; `fallback` names the action that failed. */
export function requestErrorMessage(error: unknown, fallback: string): string {
  // An upload error already carries a message for the user.
  if (error instanceof UploadImageError) return error.message;
  if (error instanceof OfflineError) return OFFLINE_MESSAGE;
  if (isUnauthorized(error)) return SESSION_ENDED_MESSAGE;
  if (error instanceof TRPCClientError && statusOf(error) === undefined) return OFFLINE_MESSAGE;
  return fallback;
}

/** Refusals whose text the backend writes for the user: conflict, switched off, consent, limit. */
const REFUSALS: ReadonlySet<number | undefined> = new Set([409, 412, 428, 429]);

/** The request was fine, but the rules of the app do not allow it now. */
export function isRefusal(error: unknown): boolean {
  return REFUSALS.has(statusOf(error));
}

/** As `requestErrorMessage`, but a refusal is explained in the words of the backend. */
export function refusalMessage(error: unknown, fallback: string): string {
  return isRefusal(error) && error instanceof Error
    ? error.message
    : requestErrorMessage(error, fallback);
}
