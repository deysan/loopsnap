import { type INestApplication, Logger, type Provider } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { App } from 'supertest/types.js';

import { AppModule } from '../../src/app.module.js';
import { APP_OPTIONS, configureApp } from '../../src/app.setup.js';
import { createPool } from '../../src/database/database.pool.js';
import { DATABASE_POOL } from '../../src/database/database.tokens.js';
import { STORAGE_PROVIDER, type StorageProvider } from '../../src/storage/storage.provider.js';
import { plain } from './plain.js';

/**
 * The app as `main.ts` builds it, optionally with the pool or the storage swapped out and with extra
 * providers (e.g. a test-only tRPC router).
 */
export async function createApp(
  databaseUrl?: string,
  providers: Provider[] = [],
  storage?: StorageProvider,
): Promise<INestApplication<App>> {
  let builder = Test.createTestingModule({ imports: [AppModule], providers });
  if (databaseUrl !== undefined) {
    builder = builder
      .overrideProvider(DATABASE_POOL)
      .useFactory({ factory: () => createPool(plain(databaseUrl), new Logger('TestPool')) });
  }
  if (storage !== undefined) builder = builder.overrideProvider(STORAGE_PROVIDER).useValue(storage);
  const moduleRef = await builder.compile();
  const app = configureApp(
    moduleRef.createNestApplication<NestExpressApplication>({ ...APP_OPTIONS, logger: false }),
  );
  return app.init();
}
