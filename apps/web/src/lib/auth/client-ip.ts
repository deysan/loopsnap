import {
  CLIENT_IP_HEADER,
  PROXY_SECRET_HEADER,
  PROXY_SECRET_PATTERN,
} from '@repo/trpc/proxy-headers';

/**
 * The headers of a request to the API, with the secret of the web app and the IP of the user. What the
 * browser sent under these two names is always removed.
 *
 * The IP is sent only on Vercel, which overwrites an `X-Forwarded-For` of the browser. Next.js itself keeps
 * one, so elsewhere anybody could choose their IP. Without the IP all users share one limit.
 *
 * A secret of a wrong form counts as none: `Headers` would throw an error with the value in its text. The
 * API logs a warning when the secret does not arrive.
 */
export function withClientIp(incoming: Headers, env: Record<string, string | undefined>): Headers {
  const headers = new Headers(incoming);
  headers.delete(PROXY_SECRET_HEADER);
  headers.delete(CLIENT_IP_HEADER);

  const secret = env.PROXY_SECRET ?? '';
  if (!PROXY_SECRET_PATTERN.test(secret)) return headers;
  headers.set(PROXY_SECRET_HEADER, secret);

  const ip = env.VERCEL === '1' ? incoming.get('x-forwarded-for') : null;
  if (ip) headers.set(CLIENT_IP_HEADER, ip);
  return headers;
}
