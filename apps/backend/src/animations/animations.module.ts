import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '../config/env.js';
import { DATABASE, type Database } from '../database/database.tokens.js';
import { StorageModule } from '../storage/storage.module.js';
import { AnimationsCleanup } from './animations.cleanup.js';
import { AnimationsRouter } from './animations.router.js';
import { AnimationsService } from './animations.service.js';
import { MotionConsents } from './motion-consent.js';
import { MotionLimits } from './motion-limits.js';
import { AnimationProvidersModule } from './providers/animation-providers.module.js';
import { AnimationQueue } from './queue/animation-queue.js';

/**
 * Motion in the API: the `animations.*` tRPC procedures, the service behind them and the scheduled
 * cleanup. It only stores loops and jobs. The worker (`worker.module.ts`) is the one that asks a provider.
 */
@Module({
  imports: [StorageModule, AnimationProvidersModule],
  providers: [
    AnimationQueue,
    AnimationsCleanup,
    AnimationsRouter,
    AnimationsService,
    {
      provide: MotionConsents,
      useFactory: (db: Database) => new MotionConsents(db),
      inject: [DATABASE],
    },
    {
      provide: MotionLimits,
      useFactory: (config: ConfigService<Env, true>) =>
        new MotionLimits({
          ANIMATION_DAILY_BUDGET_USD: config.get('ANIMATION_DAILY_BUDGET_USD', { infer: true }),
          ANIMATION_FAL_ENABLED: config.get('ANIMATION_FAL_ENABLED', { infer: true }),
          ANIMATION_DAILY_LOOPS_PER_USER: config.get('ANIMATION_DAILY_LOOPS_PER_USER', {
            infer: true,
          }),
          ANIMATION_ATTEMPTS_PER_10_MINUTES: config.get('ANIMATION_ATTEMPTS_PER_10_MINUTES', {
            infer: true,
          }),
        }),
      inject: [ConfigService],
    },
  ],
})
export class AnimationsModule {}
