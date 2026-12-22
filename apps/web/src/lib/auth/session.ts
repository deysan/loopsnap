import { meSchema, type Me } from '@repo/trpc/schemas';
import { headers } from 'next/headers';
import { cache } from 'react';

import { resolveApiUrl } from '@/lib/api-url';

const UNAUTHORIZED = 401;

/**
 * Asks the backend who owns the session in `cookie` (`GET /api/me`). Returns the user, or `null`
 * when there is no cookie or the backend does not accept it (expired, signed out, made up). Any
 * other answer is a fault (backend down, unexpected body) and throws, so the page shows an error
 * instead of an empty profile.
 *
 * This read never extends the session: a server render could not pass the new cookie on to the
 * browser. The backend's `deferSessionRefresh` makes it so; `SessionKeepAlive` extends the session.
 */
export async function fetchSessionUser(
  cookie: string | null,
  apiUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<Me | null> {
  if (!cookie) return null;

  const response = await fetchImpl(`${apiUrl}/api/me`, {
    headers: { cookie, accept: 'application/json' },
    cache: 'no-store',
  });
  if (response.status === UNAUTHORIZED) return null;
  if (!response.ok) {
    throw new Error(`Session check failed: the backend answered ${response.status}`);
  }

  const parsed = meSchema.safeParse(await response.json());
  if (!parsed.success) {
    throw new Error('Session check failed: unexpected response from the backend');
  }
  return parsed.data;
}

/**
 * The signed-in user for the current request, read on the server by forwarding the request's
 * cookies to the backend. Unlike the proxy's cookie check, this validates the session. Cached per
 * request, so several server components can ask without extra calls.
 */
export const getSessionUser = cache(async (): Promise<Me | null> => {
  const cookie = (await headers()).get('cookie');
  return fetchSessionUser(cookie, resolveApiUrl(process.env));
});
