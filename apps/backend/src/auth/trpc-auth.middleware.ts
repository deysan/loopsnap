import { Injectable } from '@nestjs/common';
import { AuthService } from '@thallesp/nestjs-better-auth';
import { TRPCError } from '@trpc/server';
import type { MiddlewareOptions, MiddlewareResponse, TRPCMiddleware } from 'nestjs-trpc';

import type { TrpcContext } from '../trpc/app-context.js';
import type { Auth } from './auth.config.js';

/**
 * Lets a procedure run only for a signed-in user, and tells it who that is: `ctx` becomes an
 * `AuthedTrpcContext`. The tRPC counterpart of the global `AuthGuard`, which never sees
 * `/api/trpc`. Use it on a router with `@UseMiddlewares(TrpcAuthMiddleware)`; it runs before the
 * input is checked.
 */
@Injectable()
export class TrpcAuthMiddleware implements TRPCMiddleware {
  constructor(private readonly auth: AuthService<Auth>) {}

  // `async` stays: a refusal must be a rejected promise. The rule complains until you `await`.
  // eslint-disable-next-line @typescript-eslint/require-await -- TODO(human): delete this line
  async use({ ctx, next }: MiddlewareOptions<TrpcContext>): MiddlewareResponse {
    // TODO(human) 1: ask Better Auth (`this.auth.api`) for the session behind the request's
    // headers, without letting it extend the session. An error of the lookup itself passes through.
    // TODO(human) 2: no session: refuse with UNAUTHORIZED, before the procedure runs.
    // TODO(human) 3: run the procedure with `user` (TrpcUser) and `session` (TrpcSession) added
    // to `ctx`, only the fields those types name, and return its result.
    void [this.auth, ctx, next];
    throw new TRPCError({ code: 'NOT_IMPLEMENTED', message: 'TrpcAuthMiddleware: TODO(human)' });
  }
}
