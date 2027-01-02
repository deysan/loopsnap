import { Global, Inject, Logger, Module, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';

import type { Env } from '../config/env.js';
import { createPool } from './database.pool.js';
import { DATABASE, DATABASE_POOL } from './database.tokens.js';
import * as schema from './schema.js';

/**
 * Provides the shared Drizzle instance (`DATABASE`) to every module. Global, so feature
 * modules need no import; only `DATABASE` is exported, the raw pool stays private.
 */
@Global()
@Module({
  providers: [
    {
      provide: DATABASE_POOL,
      useFactory: (config: ConfigService<Env, true>) =>
        createPool(
          {
            DATABASE_URL: config.get('DATABASE_URL', { infer: true }),
            DATABASE_CA_FILE: config.get('DATABASE_CA_FILE', { infer: true }),
          },
          new Logger('DatabasePool'),
        ),
      inject: [ConfigService],
    },
    {
      provide: DATABASE,
      useFactory: (pool: Pool) => drizzle(pool, { schema }),
      inject: [DATABASE_POOL],
    },
  ],
  exports: [DATABASE],
})
export class DatabaseModule implements OnApplicationShutdown {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  async onApplicationShutdown(): Promise<void> {
    await this.pool.end();
  }
}
