import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '../config/env.js';
import { LocalStorageProvider } from './local-storage.provider.js';
import { STORAGE_PROVIDER } from './storage.provider.js';

/**
 * Provides the `StorageProvider`. Local disk for now; T-14.1 adds S3 and the setting that picks
 * one, here and nowhere else.
 */
@Module({
  providers: [
    {
      provide: STORAGE_PROVIDER,
      useFactory: (config: ConfigService<Env, true>) =>
        new LocalStorageProvider(config.get('UPLOAD_DIR', { infer: true })),
      inject: [ConfigService],
    },
  ],
  exports: [STORAGE_PROVIDER],
})
export class StorageModule {}
