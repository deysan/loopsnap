/** Where sign-in and sign-up land. */
export const HOME_PATH = '/';
/** Where signed-out visitors are sent, and where sign-out lands. */
export const LOGIN_PATH = '/login';
export const SIGNUP_PATH = '/signup';
/** Where a user's profile is. */
export const profilePath = (userId: string) => `/users/${encodeURIComponent(userId)}` as const;

/** Pages that render without a session. Every other page needs the session cookie. */
const PUBLIC_PATHS: ReadonlySet<string> = new Set([LOGIN_PATH, SIGNUP_PATH]);

/**
 * Exact match on purpose: `/login/extra` or `/loginx` are not public. A trailing slash never gets
 * here, because Next.js redirects `/login/` to `/login` before the proxy runs.
 */
export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.has(pathname);
}
