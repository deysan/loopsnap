import type { IncomingMessage } from 'node:http';

import { TRPCError } from '@trpc/server';

/**
 * Methods that must not change state, so a cross-site request to them is harmless. In tRPC 11
 * these are queries and subscriptions (both GET, subscriptions as server-sent events): both must
 * stay side-effect free. Check the origin in a subscription that ever needs to change state.
 */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF protection for tRPC (follow-up of T-3.2). Better Auth checks the `Origin` only on
 * `/api/auth/*`. The `SameSite=Lax` session cookie alone is not enough here: a page on another
 * subdomain of the same site still sends it, and tRPC accepts `multipart/form-data` and
 * `application/octet-stream` mutations, which a browser sends cross-origin without a CORS
 * preflight. So every state-changing request must come from the web app's origin.
 *
 * A missing `Origin` is refused too: browsers always send it on non-GET requests, so only
 * non-browser clients omit it, and none of them is meant to call tRPC mutations.
 *
 * @param uiUrl the web app's origin (`UI_URL`, already normalised to an origin by `envSchema`).
 * @throws TRPCError FORBIDDEN (HTTP 403) for an untrusted request.
 */
export function assertTrustedOrigin(
  req: Pick<IncomingMessage, 'method' | 'headers'>,
  uiUrl: string,
): void {
  if (SAFE_METHODS.has(req.method ?? '')) return;
  if (req.headers.origin === uiUrl) return;
  throw new TRPCError({ code: 'FORBIDDEN', message: 'Untrusted origin' });
}
