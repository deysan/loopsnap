import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CreateExpressContextOptions } from '@trpc/server/adapters/express';
import type { TRPCContext } from 'nestjs-trpc';

import type { Env } from '../config/env.js';
import { assertTrustedOrigin } from './origin.js';

/** The signed-in user, as procedures see it: only the fields they need. */
export type TrpcUser = {
  id: string;
  name: string;
  /** Storage key of the profile picture (`avatarUrl` makes the address); null when there is none. */
  image: string | null;
};

/** The session behind the call. Never the token: whoever holds it can act as the user. */
export type TrpcSession = {
  id: string;
  expiresAt: Date;
};

/**
 * What every procedure receives as `ctx`, public ones included. A type alias, not an interface:
 * the adapter wants a `Record<string, unknown>`, which an interface does not satisfy (no implicit
 * index signature).
 */
export type TrpcContext = {
  req: CreateExpressContextOptions['req'];
  res: CreateExpressContextOptions['res'];
};

/** `ctx` behind `TrpcAuthMiddleware`: somebody is signed in, so no procedure checks again. */
export type AuthedTrpcContext = TrpcContext & {
  user: TrpcUser;
  session: TrpcSession;
};

/**
 * Builds the tRPC context once per request, before any procedure runs, so the origin check
 * here covers every procedure. A `TRPCError` thrown here becomes a normal tRPC error response.
 */
@Injectable()
export class AppContext implements TRPCContext {
  private readonly uiUrl: string;

  constructor(config: ConfigService<Env, true>) {
    this.uiUrl = config.get('UI_URL', { infer: true });
  }

  // The app runs on the Express driver, so the adapter always passes Express options.
  create({ req, res }: CreateExpressContextOptions): TrpcContext {
    assertTrustedOrigin(req, this.uiUrl);
    // No session lookup here: public procedures (`health.ping`) must answer without the database.
    // `TrpcAuthMiddleware` adds `user` and `session` for the routers that use it.
    return { req, res };
  }
}
