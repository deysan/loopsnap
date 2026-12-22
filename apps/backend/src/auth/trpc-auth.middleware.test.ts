import type { AuthService } from '@thallesp/nestjs-better-auth';
import type { MiddlewareOptions } from 'nestjs-trpc';
import { describe, expect, it, vi } from 'vitest';

import type { TrpcContext } from '../trpc/app-context.js';
import type { Auth } from './auth.config.js';
import { TrpcAuthMiddleware } from './trpc-auth.middleware.js';

const expiresAt = new Date('2027-01-01T00:00:00.000Z');

/** What Better Auth finds for a valid cookie: more than procedures may see. */
const found = {
  user: {
    id: 'u1',
    name: 'Ada',
    email: 'ada@example.com',
    emailVerified: false,
    image: '/api/uploads/ada.webp' as string | null | undefined,
  },
  session: { id: 's1', userId: 'u1', token: 'secret-token', expiresAt, ipAddress: '127.0.0.1' },
};

const ctx = {
  req: { headers: { cookie: 'better-auth.session_token=abc', 'x-many': ['a', 'b'] } },
  res: {},
} as unknown as TrpcContext;

/** Runs the middleware with a session lookup that answers `lookup`. */
function run(lookup: () => Promise<unknown>) {
  const getSession = vi.fn<(options: { headers: Headers }) => Promise<unknown>>(lookup);
  const next = vi.fn(() => Promise.resolve({ ok: true as const, data: 'procedure result' }));
  const auth = { api: { getSession } } as unknown as AuthService<Auth>;
  const options = { ctx, next } as unknown as MiddlewareOptions<TrpcContext>;
  // Inside a promise, so a middleware that throws before its first await is a rejection too.
  const result = Promise.resolve().then(() => new TrpcAuthMiddleware(auth).use(options));
  return { result, next, getSession };
}

describe('TrpcAuthMiddleware', () => {
  it('looks the session up with the cookie of the request', async () => {
    const { result, getSession } = run(() => Promise.resolve(found));
    await result;

    expect(getSession).toHaveBeenCalledOnce();
    const headers = getSession.mock.calls[0]?.[0].headers;
    expect(headers).toBeInstanceOf(Headers);
    expect(headers?.get('cookie')).toBe('better-auth.session_token=abc');
  });

  it('runs the procedure and returns its result', async () => {
    const { result, next } = run(() => Promise.resolve(found));

    await expect(result).resolves.toEqual({ ok: true, data: 'procedure result' });
    expect(next).toHaveBeenCalledOnce();
  });

  it('adds only the public user fields and the session id and expiry to the context', async () => {
    const { result, next } = run(() => Promise.resolve(found));
    await result;

    // Exact: no email, no session token, and `req` and `res` are still there.
    expect(next).toHaveBeenCalledWith({
      ctx: {
        req: ctx.req,
        res: ctx.res,
        user: { id: 'u1', name: 'Ada', image: '/api/uploads/ada.webp' },
        session: { id: 's1', expiresAt },
      },
    });
  });

  it('gives a user without a picture `image: null`', async () => {
    const { result, next } = run(() =>
      Promise.resolve({ ...found, user: { ...found.user, image: undefined } }),
    );
    await result;

    // toHaveBeenCalledWith treats a missing key and `undefined` alike, so look at the value.
    const [call] = next.mock.calls as unknown as [[{ ctx: { user: { image: unknown } } }]];
    expect(call[0].ctx.user.image).toBeNull();
  });

  it('refuses a request without a session with UNAUTHORIZED, before the procedure runs', async () => {
    const { result, next } = run(() => Promise.resolve(null));

    await expect(result).rejects.toMatchObject({ name: 'TRPCError', code: 'UNAUTHORIZED' });
    expect(next).not.toHaveBeenCalled();
  });

  it('does not call a failed lookup UNAUTHORIZED: a database outage is not a sign-out', async () => {
    const failure = new Error('database down');
    const { result, next } = run(() => Promise.reject(failure));

    await expect(result).rejects.toBe(failure);
    expect(next).not.toHaveBeenCalled();
  });
});
