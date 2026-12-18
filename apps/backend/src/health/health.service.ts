import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { sql } from 'drizzle-orm';

import { withTimeout } from '../common/with-timeout.js';
import { DATABASE, type Database } from '../database/database.tokens.js';

/** How long `GET /api/health` waits for the database before it reports it as down. */
export const HEALTH_TIMEOUT_MS = 2_000;

/** Body of `GET /api/health` with status 200. */
export interface HealthStatus {
  status: 'ok';
  database: 'up';
}

/** Body of `GET /api/health` with status 503 (`ServiceUnavailableException`). */
export interface HealthDownStatus {
  status: 'error';
  database: 'down';
}

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(@Inject(DATABASE) private readonly db: Database) {}

  async check(): Promise<HealthStatus> {
    try {
      await withTimeout(this.db.execute(sql`select 1`), HEALTH_TIMEOUT_MS);
      return { status: 'ok', database: 'up' };
    } catch (error) {
      this.logger.warn(error instanceof Error ? error.message : String(error));
      throw new ServiceUnavailableException({
        status: 'error',
        database: 'down',
      } satisfies HealthDownStatus);
    }
  }
}
