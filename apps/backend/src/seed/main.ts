// `pnpm db:seed`: fills the local database with demo data. See `seed.ts` for what a second run does
// and `production-guard.ts` for where it refuses to run.
import { Logger, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';

import { configModuleOptions, type Env } from '../config/env.js';
import { DatabaseModule } from '../database/database.module.js';
import { DATABASE, type Database } from '../database/database.tokens.js';
import { STORAGE_PROVIDER, type StorageProvider } from '../storage/storage.provider.js';
import { StorageModule } from '../storage/storage.module.js';
import { createDemoData, DEMO_PASSWORD } from './demo-data.js';
import { drawPicture } from './pictures.js';
import { seed } from './seed.js';

/** The app's own settings, database and storage, without its routes and scheduled jobs. */
@Module({ imports: [ConfigModule.forRoot(configModuleOptions), DatabaseModule, StorageModule] })
class SeedModule {}

const logger = new Logger('Seed');

try {
  const app = await NestFactory.createApplicationContext(SeedModule, {
    logger: ['error', 'warn', 'log'],
    abortOnError: false,
  });
  try {
    const config = app.get<ConfigService<Env, true>>(ConfigService);
    const target = {
      NODE_ENV: config.get('NODE_ENV', { infer: true }),
      DATABASE_URL: config.get('DATABASE_URL', { infer: true }),
      UI_URL: config.get('UI_URL', { infer: true }),
      BETTER_AUTH_URL: config.get('BETTER_AUTH_URL', { infer: true }),
      STORAGE_TYPE: config.get('STORAGE_TYPE', { infer: true }),
    };

    const storage = app.get<StorageProvider>(STORAGE_PROVIDER);
    const added = await seed(target, app.get<Database>(DATABASE), async (picture) =>
      storage.save(picture.key, await drawPicture(picture), 'image/webp'),
    );

    const summary = Object.entries(added)
      .filter(([, count]) => count > 0)
      .map(([what, count]) => `${count} ${what}`);
    logger.log(
      summary.length > 0
        ? `Added ${summary.join(', ')}.`
        : 'The demo data is already there. Nothing was changed.',
    );
    const emails = createDemoData().users.map(({ email }) => email);
    logger.log(`Sign in as ${emails[0]} with the password "${DEMO_PASSWORD}".`);
    logger.log(`The same password works for ${emails.slice(1).join(', ')}.`);
  } finally {
    await app.close();
  }
} catch (error) {
  logger.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
