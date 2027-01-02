import { z } from 'zod';

/** Where `pnpm dev` runs the backend (`apps/backend`, default `PORT`). */
export const DEFAULT_API_URL = 'http://localhost:4000';

const apiUrlSchema = z
  .url({
    protocol: /^https?$/,
    error: 'must be an http(s) address without /api, like http://localhost:4000',
  })
  .refine((value) => {
    // Zod 4 checks do not abort by default, so this runs on invalid URLs too; that issue is already reported.
    if (!URL.canParse(value)) return true;
    const url = new URL(value);
    return !url.search && !url.hash;
  }, 'must not have a query string or a #fragment')
  // The rewrite adds `/api` itself; `.../api` would send every call to `/api/api/...` (404s).
  .refine(
    (value) => !URL.canParse(value) || !/\/api\/*$/.test(new URL(value).pathname),
    'must not end with /api: the rewrite adds it',
  )
  // Keeps a path prefix (a backend behind a reverse proxy) but drops trailing slashes, so the
  // rewrite never builds `//api`.
  .transform((value) => {
    const url = new URL(value);
    return `${url.origin}${url.pathname}`.replace(/\/+$/, '');
  });

/**
 * The backend's base URL for the `/api/*` rewrite, from `API_URL`. Unset or empty means the local
 * backend. Next.js resolves rewrites at startup and bakes them into `next build`, so this value
 * must be set when the app is built, not only when it runs.
 *
 * On Vercel it must be https: passwords, cookies and the secret of the web app (T-13.9) cross the internet,
 * and a redirect to https would come after they were sent.
 */
export function resolveApiUrl(env: Record<string, string | undefined>): string {
  const raw = env.API_URL?.trim();
  if (!raw) return DEFAULT_API_URL;

  const result = apiUrlSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(`Invalid API_URL: ${result.error.issues[0]?.message ?? 'not a valid URL'}`);
  }
  const { protocol, hostname } = new URL(result.data);
  if (env.VERCEL === '1' && protocol !== 'https:' && hostname !== 'localhost') {
    throw new Error('Invalid API_URL: must use https:// on Vercel');
  }
  return result.data;
}
