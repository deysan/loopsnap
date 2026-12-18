import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';

import type { Env } from '../config/env.js';
import type { Database } from '../database/database.tokens.js';

/** Where the auth library serves its endpoints. Kept in step with the global `/api` prefix. */
export const AUTH_BASE_PATH = '/api/auth';

export type AuthEnv = Pick<Env, 'BETTER_AUTH_SECRET' | 'BETTER_AUTH_URL' | 'UI_URL' | 'NODE_ENV'>;

/**
 * The Better Auth instance: email and password accounts, database sessions in PostgreSQL
 * through Drizzle.
 *
 * Session cookie flags: HttpOnly (the library's default, page scripts cannot read it),
 * SameSite=Lax (default, not sent on cross-site POSTs) and Secure in production (set below,
 * sent over HTTPS only). The cookie holds a signed, opaque session token, not a JWT: the
 * session itself lives in the `session` table, so deleting the row signs the user out.
 */
export function createAuth(db: Database, env: AuthEnv) {
  return betterAuth({
    database: drizzleAdapter(db, { provider: 'pg' }),
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    basePath: AUTH_BASE_PATH,
    // Browser requests that change state must come from the web app. The Nest adapter also turns
    // this list into app-wide credentialed CORS (all routes; methods GET, POST, PUT, DELETE).
    trustedOrigins: [env.UI_URL],
    emailAndPassword: { enabled: true },
    advanced: { useSecureCookies: env.NODE_ENV === 'production' },
    // Explicitly off, so a change of default in the library never starts sending data.
    telemetry: { enabled: false },
  });
}

export type Auth = ReturnType<typeof createAuth>;
