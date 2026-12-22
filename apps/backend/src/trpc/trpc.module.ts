import { Module } from '@nestjs/common';
import { TRPCModule } from 'nestjs-trpc';

import { AppContext } from './app-context.js';
import { formatTrpcError } from './error-formatter.js';
import { HttpExceptionMiddleware } from './http-exception.middleware.js';
import { TrpcErrorLogger } from './trpc-error-logger.js';

/**
 * Serves tRPC (ADR 0004). Feature routers are `@Router()` classes in `<feature>/*.router.ts`,
 * provided by their feature module; the adapter collects them into one router.
 *
 * `pnpm --filter backend trpc:generate` reads the app module, finds this `forRoot` and every
 * `*.router.ts` file under `src` (statically, without starting the app), and writes the
 * `AppRouter` type to `packages/trpc/src/server/server.ts`.
 */
@Module({
  imports: [
    TRPCModule.forRoot({
      // An Express path, not a Nest route: the adapter mounts tRPC on the raw Express app, so
      // Nest's global `/api` prefix does not apply and the global AuthGuard does not run: a
      // router that needs a signed-in user says `@UseMiddlewares(TrpcAuthMiddleware)`.
      basePath: '/api/trpc',
      context: AppContext,
      onError: TrpcErrorLogger,
      // Runs around every procedure: a 4xx Nest HttpException gets its tRPC code (ADR 0005).
      globalMiddlewares: [HttpExceptionMiddleware],
      trpc: {
        // Error responses never carry `data.stack` (tRPC adds it whenever NODE_ENV is not
        // "production", so tests and staging would leak it). The stack goes to the server log
        // through TrpcErrorLogger instead.
        isDev: false,
        errorFormatter: formatTrpcError,
      },
    }),
  ],
  providers: [AppContext, TrpcErrorLogger, HttpExceptionMiddleware],
})
export class TrpcModule {}
