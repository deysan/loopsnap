import type { INestApplication } from '@nestjs/common';

/** HTTP setup shared by `main.ts` and the HTTP tests, so tests run the same app as production. */
export function configureApp<T extends INestApplication>(app: T): T {
  // Every route lives under /api; anything else is a 404.
  app.setGlobalPrefix('api');
  // Ctrl+C or a platform SIGTERM runs Nest's shutdown hooks (e.g. closing the DB pool from T-2.3).
  app.enableShutdownHooks();
  return app;
}
