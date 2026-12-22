import type { AppRouter } from '@repo/trpc';
import { TRPCClientError } from '@trpc/client';

import { OFFLINE_MESSAGE, SESSION_ENDED_MESSAGE } from '@/lib/api-messages';
import { UploadImageError } from '@/lib/posts/upload-image';

/** The HTTP status the backend answered a call or an upload with; `undefined` without an answer. */
function statusOf(error: unknown): number | undefined {
  if (error instanceof UploadImageError) return error.status;
  if (!(error instanceof TRPCClientError)) return undefined;
  return (error as TRPCClientError<AppRouter>).data?.httpStatus;
}

/** The backend answered that nobody is signed in: the session expired, was revoked or is made up. */
export function isUnauthorized(error: unknown): boolean {
  return statusOf(error) === 401;
}

/** The backend refused the request itself (4xx), so sending it again gives the same answer. */
export function isClientError(error: unknown): boolean {
  const status = statusOf(error);
  return status !== undefined && status >= 400 && status < 500;
}

/** What to tell the user about a failed tRPC call; `fallback` names the action that failed. */
export function trpcErrorMessage(error: unknown, fallback: string): string {
  if (isUnauthorized(error)) return SESSION_ENDED_MESSAGE;
  if (error instanceof TRPCClientError && statusOf(error) === undefined) return OFFLINE_MESSAGE;
  return fallback;
}
