import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { Env } from '../config/env.js';
import { createStorage } from './create-storage.js';
import { STORAGE_PROVIDER } from './storage.provider.js';

/** Provides the `StorageProvider` that `STORAGE_TYPE` picks, for the API, the worker and the seed. */
@Module({
  providers: [
    {
      provide: STORAGE_PROVIDER,
      useFactory: (config: ConfigService<Env, true>) =>
        createStorage({
          STORAGE_TYPE: config.get('STORAGE_TYPE', { infer: true }),
          UPLOAD_DIR: config.get('UPLOAD_DIR', { infer: true }),
          AWS_S3_BUCKET: config.get('AWS_S3_BUCKET', { infer: true }),
          AWS_S3_REGION: config.get('AWS_S3_REGION', { infer: true }),
        }),
      inject: [ConfigService],
    },
  ],
  exports: [STORAGE_PROVIDER],
})
export class StorageModule {}
