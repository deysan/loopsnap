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
  /** URL of the profile picture; null when the user has none. */
  image: string | null;
};

/**
 * What every procedure receives as `ctx`. A type alias,
 * not an interface: the adapter wants a `Record<string, unknown>`, which an interface does not
 * satisfy (no implicit index signature).
 */
export type TrpcContext = {
  req: CreateExpressContextOptions['req'];
  res: CreateExpressContextOptions['res'];
  /** Who sent the request; null when nobody is signed in. */
  user: TrpcUser | null;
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
    // T-7.2 resolves the Better Auth session here. Until then nobody counts as signed in, so
    // procedures that need a user refuse every call with UNAUTHORIZED (never a stand-in user).
    return { req, res, user: null };
  }
}
