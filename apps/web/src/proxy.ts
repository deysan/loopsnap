import { getSessionCookie } from 'better-auth/cookies';
import { type NextRequest, NextResponse } from 'next/server';

import { withClientIp } from '@/lib/auth/client-ip';
import { isPublicPath, LOGIN_PATH } from '@/lib/auth/routes';

/**
 * Two jobs. For `/api/auth/*` it tells the API for whom the request is (T-13.9); a rewrite in
 * `next.config.ts` cannot add a header. For pages it checks the session, see `checkSession`.
 */
export function proxy(request: NextRequest): NextResponse {
  if (isAuthApi(request.nextUrl.pathname)) {
    // `{ request: { headers } }` goes on to the API. `{ headers }` would send the secret to the browser.
    return NextResponse.next({ request: { headers: withClientIp(request.headers, process.env) } });
  }
  return checkSession(request);
}

const isAuthApi = (pathname: string) =>
  pathname === '/api/auth' || pathname.startsWith('/api/auth/');

/**
 * Sends signed-out visitors to the sign-in page before a protected page renders.
 *
 * Optimistic check: it only looks for a cookie with the session cookie's name and never validates
 * it, so a made-up cookie gets through. That is fine because the backend validates the session on
 * every API request; this proxy exists for user experience, not to protect data. Route handlers
 * and Server Functions must check the session themselves.
 *
 * `getSessionCookie` accepts `better-auth.session_token` and its production name with the
 * `__Secure-` prefix. If the backend ever sets `advanced.cookiePrefix`, pass the same prefix here.
 */
function checkSession(request: NextRequest): NextResponse {
  if (isPublicPath(request.nextUrl.pathname)) {
    return NextResponse.next();
  }

  if (getSessionCookie(request) === null) {
    return NextResponse.redirect(new URL(LOGIN_PATH, request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    // Runs on every path except:
    // - `/api` and `/api/*`: forwarded to the backend, which checks the session itself and answers
    //   JSON. Skipping it also keeps request bodies (uploads) out of the proxy's body buffering, and out
    //   of Vercel's limit of 4 MB for them.
    // - Next.js build output and image optimisation.
    // - Root metadata files: the favicon, icon and apple-icon images (also numbered, like
    //   `icon1.png`), Open Graph and Twitter images, robots, sitemap and manifest. Only `icon.svg`
    //   exists today; the others are listed so adding one later does not redirect it.
    // Each exclusion ends at a `/` or the end of the path, so `/apiary` is still protected.
    // A file added to `public/` that signed-out visitors need must be added here too.
    '/((?!api(?:/|$)|_next/static/|_next/image(?:/|$)|favicon\\.ico$|(?:apple-)?icon\\d*\\.(?:svg|png|jpe?g|ico)$|(?:opengraph|twitter)-image\\d*\\.(?:png|jpe?g|gif)$|robots\\.txt$|sitemap\\.xml$|manifest\\.webmanifest$).*)',
    // The one part of the API that needs the client IP.
    '/api/auth/:path*',
  ],
};
