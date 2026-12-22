import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthModule as BetterAuthModule } from '@thallesp/nestjs-better-auth';

import type { Env } from '../config/env.js';
import { DATABASE, type Database } from '../database/database.tokens.js';
import { StorageModule } from '../storage/storage.module.js';
import { createAuth } from './auth.config.js';
import { MeController } from './me.controller.js';
import { TrpcAuthMiddleware } from './trpc-auth.middleware.js';

/**
 * Mounts Better Auth on `/api/auth` and registers its `AuthGuard` as a global guard, so every
 * route needs a valid session unless it is marked `@AllowAnonymous()`. The library also re-adds
 * the JSON and form body parsers (turned off in `main.ts`) for every route outside `/api/auth`.
 */
@Module({
  imports: [
    StorageModule,
    BetterAuthModule.forRootAsync({
      useFactory: (db: Database, config: ConfigService<Env, true>) => ({
        auth: createAuth(db, {
          BETTER_AUTH_SECRET: config.get('BETTER_AUTH_SECRET', { infer: true }),
          BETTER_AUTH_URL: config.get('BETTER_AUTH_URL', { infer: true }),
          UI_URL: config.get('UI_URL', { infer: true }),
          NODE_ENV: config.get('NODE_ENV', { infer: true }),
        }),
      }),
      inject: [DATABASE, ConfigService],
    }),
  ],
  controllers: [MeController],
  // `nestjs-trpc` finds it for `@UseMiddlewares(TrpcAuthMiddleware)` in any module.
  providers: [TrpcAuthMiddleware],
})
export class AuthModule {}
