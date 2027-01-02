import { CLIENT_IP_HEADER } from '@repo/trpc/proxy-headers';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { createAuthMiddleware } from 'better-auth/api';

import type { Env } from '../config/env.js';
import type { Database } from '../database/database.tokens.js';
import { assertAdult } from './adult.js';
import { assertOwnAvatar } from './avatar.js';
import { checkName } from './user-name.js';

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
 *
 * The web app's proxy (`apps/web/src/proxy.ts`) finds the cookie by its default name. Setting
 * `advanced.cookiePrefix` here means passing the same prefix to `getSessionCookie` there.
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
    session: {
      // Reading a session never extends it; only `POST /api/auth/get-session` does, and it sends
      // the new cookie in the same answer (the web app's `SessionKeepAlive` calls it). Otherwise
      // the global `AuthGuard` extends the database row and drops the cookie: the next check then
      // sees nothing due, and the browser's cookie runs out under an active user.
      deferSessionRefresh: true,
    },
    // Runs before every endpoint, also before the library validates the body.
    hooks: {
      before: createAuthMiddleware((ctx) => {
        if (ctx.path === '/sign-up/email') assertAdult(ctx.body);
        return Promise.resolve();
      }),
    },
    // Runs on every write of a user through Better Auth, whichever endpoint makes it. A direct
    // database write skips it.
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            await assertOwnAvatar(db, undefined, user.image);
            return checkName(user);
          },
        },
        update: {
          before: async (user, ctx) => {
            await assertOwnAvatar(db, ctx?.context.session?.user.id, user.image);
            return checkName(user);
          },
        },
      },
    },
    advanced: {
      useSecureCookies: env.NODE_ENV === 'production',
      // Better Auth skips its origin (CSRF) check when NODE_ENV is "test" or TEST is set. Keep it
      // on everywhere, so a misconfigured environment never loses it and tests prove the real
      // behaviour: state-changing requests from an untrusted Origin get 403.
      disableOriginCheck: false,
      // For the limit of sign-in attempts. Only our own header, which `checkClientIp` lets through only from
      // the web app. Anybody can send the default, `X-Forwarded-For`, with a new IP for each attempt.
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
    },
    // Explicitly off, so a change of default in the library never starts sending data.
    telemetry: { enabled: false },
  });
}

export type Auth = ReturnType<typeof createAuth>;
