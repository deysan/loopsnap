import { Injectable } from '@nestjs/common';
import { AuthService } from '@thallesp/nestjs-better-auth';
import { TRPCError } from '@trpc/server';
import { fromNodeHeaders } from 'better-auth/node';
import type { MiddlewareOptions, MiddlewareResponse, TRPCMiddleware } from 'nestjs-trpc';

import type { AuthedTrpcContext, TrpcContext } from '../trpc/app-context.js';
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

  async use({ ctx, next }: MiddlewareOptions<TrpcContext>): MiddlewareResponse {
    // Only reads: extending the session is left to a request that can send the new cookie
    // (`deferSessionRefresh` in auth.config.ts). No try/catch either: a failed lookup is a server
    // error, not a missing session.
    const found = await this.auth.api.getSession({
      headers: fromNodeHeaders(ctx.req.headers),
      query: { disableRefresh: true },
    });

    if (!found) {
      throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Sign in to continue' });
    }

    // Field by field: the rows also hold the email and the session token.
    const { user, session } = found;
    const authedCtx: AuthedTrpcContext = {
      ...ctx,
      user: { id: user.id, name: user.name, image: user.image ?? null },
      session: { id: session.id, expiresAt: session.expiresAt },
    };
    return next({ ctx: authedCtx });
  }
}
