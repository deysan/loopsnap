import { Module } from '@nestjs/common';
import { TRPCModule } from 'nestjs-trpc';

import { AppContext } from './app-context.js';
import { formatTrpcError } from './error-formatter.js';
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
      // Nest's global `/api` prefix does not apply and the global AuthGuard does not run (T-7.2
      // adds authentication as a tRPC middleware).
      basePath: '/api/trpc',
      context: AppContext,
      onError: TrpcErrorLogger,
      trpc: {
        // Error responses never carry `data.stack` (tRPC adds it whenever NODE_ENV is not
        // "production", so tests and staging would leak it). The stack goes to the server log
        // through TrpcErrorLogger instead.
        isDev: false,
        errorFormatter: formatTrpcError,
      },
    }),
  ],
  providers: [AppContext, TrpcErrorLogger],
})
export class TrpcModule {}
