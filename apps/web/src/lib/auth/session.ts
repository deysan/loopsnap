import { headers } from 'next/headers';
import { cache } from 'react';
import { z } from 'zod';

import { resolveApiUrl } from '@/lib/api-url';

/** The signed-in user as the web app shows them: Better Auth's user without its internal fields. */
export const sessionUserSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  email: z.email(),
  // Better Auth sends `null` for a user without a picture; older rows may leave it out.
  image: z
    .string()
    .nullish()
    .transform((value) => value ?? null),
});

export type SessionUser = z.infer<typeof sessionUserSchema>;

/** `GET /api/auth/get-session` answers `null` without a valid session, else `{ session, user }`. */
const getSessionResponseSchema = z.object({ user: sessionUserSchema }).nullable();

/**
 * Asks the backend who owns the session in `cookie`. Returns the user, or `null` when there is no
 * cookie or the backend does not accept it (expired, signed out, made up). Any other answer is a
 * fault (backend down, unexpected body) and throws, so the page shows an error instead of an
 * empty profile.
 *
 * `disableRefresh`: answering may otherwise extend the session in the database and send a new
 * cookie, which a server render cannot pass on to the browser. The row would then outlive the
 * browser's cookie, and a later browser-side check would see a "fresh" session and never re-issue
 * the cookie. So this read only reads; refreshing stays with requests that can set cookies.
 */
export async function fetchSessionUser(
  cookie: string | null,
  apiUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SessionUser | null> {
  if (!cookie) return null;

  const response = await fetchImpl(`${apiUrl}/api/auth/get-session?disableRefresh=true`, {
    headers: { cookie, accept: 'application/json' },
    cache: 'no-store',
  });
  if (!response.ok) {
    throw new Error(`Session check failed: the backend answered ${response.status}`);
  }

  const parsed = getSessionResponseSchema.safeParse(await response.json());
  if (!parsed.success) {
    throw new Error('Session check failed: unexpected response from the backend');
  }
  return parsed.data?.user ?? null;
}

/**
 * The signed-in user for the current request, read on the server by forwarding the request's
 * cookies to the backend. Unlike the proxy's cookie check, this validates the session. Cached per
 * request, so several server components can ask without extra calls.
 */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const cookie = (await headers()).get('cookie');
  return fetchSessionUser(cookie, resolveApiUrl(process.env));
});
