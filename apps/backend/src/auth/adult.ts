import { isAdultSchema } from '@repo/trpc/schemas';
import { APIError } from 'better-auth/api';

/**
 * The app is for people who are 18 or older (ADR 0014), so a sign-up must say so with
 * `isAdult: true`. The answer is not stored.
 *
 * It looks at the request and not at the new user, as `checkName` does: Better Auth drops fields it
 * does not know before its `databaseHooks` run.
 *
 * @param body the body of the sign-up request, not validated yet.
 * @throws APIError (400) for anything but the boolean `true`, also for the text "true".
 */
export function assertAdult(body: unknown): void {
  const answer =
    typeof body === 'object' && body !== null && 'isAdult' in body ? body.isAdult : undefined;
  const isAdult = isAdultSchema.safeParse(answer);
  if (isAdult.success) return;

  throw new APIError('BAD_REQUEST', {
    message: isAdult.error.issues[0]?.message ?? 'Invalid isAdult',
    code: 'ADULT_CONFIRMATION_REQUIRED',
  });
}
