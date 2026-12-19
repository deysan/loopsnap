import { createAuthClient } from 'better-auth/react';

/**
 * The app's only Better Auth client. It has no `baseURL`, so it calls the page's own origin, and
 * Next.js forwards `/api/*` to the backend (rewrites in `next.config.ts`). Same origin means the
 * session cookie works without CORS. `basePath` must match where the backend mounts Better Auth.
 */
export const authClient = createAuthClient({ basePath: '/api/auth' });
