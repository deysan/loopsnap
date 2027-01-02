import type { ServerResponse } from 'node:http';

import type { NestApplicationOptions } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';

import { checkClientIp } from './auth/client-ip.js';
import type { Env } from './config/env.js';
import { serveLiveness } from './health/liveness.js';
import { S3StorageProvider } from './storage/s3-storage.provider.js';
import { serveS3Files } from './storage/serve-s3-files.js';
import {
  STORAGE_PROVIDER,
  type StorageProvider,
  UPLOADS_ROUTE,
} from './storage/storage.provider.js';

/** Options for creating the app, shared by `main.ts` and the HTTP tests. */
export const APP_OPTIONS = {
  // A failed start throws in main.ts instead of calling process.abort().
  abortOnError: false,
  // Better Auth reads the raw request body on /api/auth itself; the auth module re-adds the
  // JSON and form parsers for every other route.
  bodyParser: false,
} satisfies NestApplicationOptions;

/** HTTP setup shared by `main.ts` and the HTTP tests, so tests run the same app as production. */
export function configureApp<T extends NestExpressApplication>(app: T): T {
  // Every route lives under /api; anything else is a 404.
  app.setGlobalPrefix('api');
  // Ctrl+C or a platform SIGTERM runs Nest's shutdown hooks (e.g. closing the DB pool from T-2.3).
  app.enableShutdownHooks();
  serveLiveness(app);
  // After the liveness check, which needs no secret, and before everything else.
  checkClientIp(app);
  serveUploads(app);
  return app;
}

/**
 * Serves the stored files at `/api/uploads/<key>`, from the local folder (T-6.4) or from the private
 * S3 bucket (T-14.1, ADR 0018). Under `/api` because the web
 * app forwards only `/api/*` to the backend, so the browser loads images from its own origin.
 * Express serves the files before Nest's router, so no auth guard applies: post images are
 * public until private media (T-16.4). An unknown key falls through to Nest's JSON 404.
 */
function serveUploads(app: NestExpressApplication): void {
  const storage = app.get<StorageProvider>(STORAGE_PROVIDER);
  if (storage instanceof S3StorageProvider) {
    app.use(UPLOADS_ROUTE, serveS3Files(storage));
    return;
  }
  const dir = app.get(ConfigService<Env, true>).get('UPLOAD_DIR', { infer: true });
  app.useStaticAssets(dir, {
    prefix: `${UPLOADS_ROUTE}/`,
    index: false,
    redirect: false,
    // Temp files of an upload in progress start with a dot (LocalStorageProvider).
    dotfiles: 'ignore',
    // A key never changes its content, so browsers and CDNs may keep it for a year.
    immutable: true,
    maxAge: '365d',
    setHeaders: (res: ServerResponse) => {
      // The type comes from the extension of a file we encoded; never let a browser guess.
      res.setHeader('X-Content-Type-Options', 'nosniff');
    },
  });
}
