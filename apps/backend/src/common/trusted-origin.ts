import type { IncomingMessage } from 'node:http';

/**
 * Methods that must not change state, so a cross-site request to them is harmless. In tRPC 11
 * these are queries and subscriptions (both GET, subscriptions as server-sent events): both must
 * stay side-effect free, like every GET route.
 */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF protection for state-changing requests outside `/api/auth` (follow-up of T-3.2), shared by
 * tRPC (`trpc/origin.ts`) and Nest routes (`TrustedOriginGuard`). Better Auth checks the `Origin`
 * only on its own routes. The `SameSite=Lax` session cookie alone is not enough: a page on another
 * subdomain of the same site still sends it, and `multipart/form-data` (uploads, tRPC form-data
 * mutations) and `application/octet-stream` requests go cross-origin without a CORS preflight.
 * So every state-changing request must come from the web app's origin.
 *
 * A missing `Origin` is refused too: browsers always send it on non-GET requests, so only
 * non-browser clients omit it, and none of them is meant to change state.
 *
 * @param uiUrl the web app's origin (`UI_URL`, already normalised to an origin by `envSchema`).
 */
export function isTrustedOrigin(
  req: Pick<IncomingMessage, 'method' | 'headers'>,
  uiUrl: string,
): boolean {
  return SAFE_METHODS.has(req.method ?? '') || req.headers.origin === uiUrl;
}
