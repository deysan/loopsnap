import type { INestApplication, NestApplicationOptions } from '@nestjs/common';

/** Options for creating the app, shared by `main.ts` and the HTTP tests. */
export const APP_OPTIONS = {
  // A failed start throws in main.ts instead of calling process.abort().
  abortOnError: false,
  // Better Auth reads the raw request body on /api/auth itself; the auth module re-adds the
  // JSON and form parsers for every other route.
  bodyParser: false,
} satisfies NestApplicationOptions;

/** HTTP setup shared by `main.ts` and the HTTP tests, so tests run the same app as production. */
export function configureApp<T extends INestApplication>(app: T): T {
  // Every route lives under /api; anything else is a 404.
  app.setGlobalPrefix('api');
  // Ctrl+C or a platform SIGTERM runs Nest's shutdown hooks (e.g. closing the DB pool from T-2.3).
  app.enableShutdownHooks();
  return app;
}
