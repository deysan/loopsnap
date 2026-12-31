import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';

import { LoopMedia } from './animations/media/loop-media.js';
import { AnimationProviders } from './animations/providers/animation-providers.js';
import { AnimationProvidersModule } from './animations/providers/animation-providers.module.js';
import { createSafetyCheck, SAFETY_CHECK } from './animations/safety/create-safety-check.js';
import type { SafetyCheck } from './animations/safety/safety-check.js';
import { AnimationWorker } from './animations/worker/animation-worker.js';
import { LoopFiles } from './animations/worker/loop-files.js';
import { LoopRunner } from './animations/worker/loop-runner.js';
import { LoopStore } from './animations/worker/loop-store.js';
import { configModuleOptions, type Env } from './config/env.js';
import { DatabaseModule } from './database/database.module.js';
import { DATABASE, type Database } from './database/database.tokens.js';
import { STORAGE_PROVIDER, type StorageProvider } from './storage/storage.provider.js';
import { StorageModule } from './storage/storage.module.js';

/**
 * The worker process (`worker.ts`). Nest destroys a module before the ones it imports, so the worker
 * stops before the providers end their ffmpeg processes and before the database closes.
 */
@Module({
  imports: [
    ConfigModule.forRoot(configModuleOptions),
    DatabaseModule,
    StorageModule,
    AnimationProvidersModule,
  ],
  providers: [
    // A provider of its own, so that a test can replace it: it needs ffmpeg.
    { provide: LoopMedia, useFactory: () => new LoopMedia() },
    {
      provide: SAFETY_CHECK,
      useFactory: (config: ConfigService<Env, true>) =>
        createSafetyCheck(
          {
            ANIMATION_PROVIDER: config.get('ANIMATION_PROVIDER', { infer: true }),
            OPENAI_API_KEY: config.get('OPENAI_API_KEY', { infer: true }),
          },
          globalThis.fetch,
        ),
      inject: [ConfigService],
    },
    {
      provide: AnimationWorker,
      useFactory: (
        db: Database,
        storage: StorageProvider,
        providers: AnimationProviders,
        media: LoopMedia,
        safetyCheck: SafetyCheck,
        config: ConfigService<Env, true>,
      ) =>
        new AnimationWorker(
          db,
          new LoopRunner({
            store: new LoopStore(db),
            files: new LoopFiles(storage, media),
            storage,
            providers,
            safetyCheck,
            timeLimitMs: config.get('ANIMATION_TIME_LIMIT_SECONDS', { infer: true }) * 1_000,
          }),
        ),
      inject: [
        DATABASE,
        STORAGE_PROVIDER,
        AnimationProviders,
        LoopMedia,
        SAFETY_CHECK,
        ConfigService,
      ],
    },
  ],
})
export class WorkerModule {}
