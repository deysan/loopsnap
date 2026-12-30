import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '../../config/env.js';
import { AnimationProviders } from './animation-providers.js';

/** Provides `AnimationProviders`, set up from the environment. The worker imports it (T-B.4). */
@Module({
  providers: [
    {
      provide: AnimationProviders,
      useFactory: (config: ConfigService<Env, true>) =>
        new AnimationProviders(
          {
            ANIMATION_PROVIDER: config.get('ANIMATION_PROVIDER', { infer: true }),
            ANIMATION_FAL_MODEL: config.get('ANIMATION_FAL_MODEL', { infer: true }),
            FAL_KEY: config.get('FAL_KEY', { infer: true }),
          },
          globalThis.fetch,
        ),
      inject: [ConfigService],
    },
  ],
  exports: [AnimationProviders],
})
export class AnimationProvidersModule {}
