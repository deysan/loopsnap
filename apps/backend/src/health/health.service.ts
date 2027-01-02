import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { sql } from 'drizzle-orm';

import { withTimeout } from '../common/with-timeout.js';
import type { Env } from '../config/env.js';
import { DATABASE, type Database } from '../database/database.tokens.js';

/** How long `GET /api/health` waits for the database before it reports it as down. */
export const HEALTH_TIMEOUT_MS = 2_000;

/** Body of `GET /api/health` with status 200. */
export interface HealthStatus {
  status: 'ok';
  database: 'up';
  /** The commit that runs (`APP_VERSION`). */
  version: string;
}

/** Body of `GET /api/health` with status 503 (`ServiceUnavailableException`). */
export interface HealthDownStatus {
  status: 'error';
  database: 'down';
  version: string;
}

/**
 * A log-safe reason for a failed check. Drizzle wraps driver errors in `DrizzleQueryError`,
 * whose message is only the SQL; the `pg` error sits in `cause`. For `localhost` that cause can
 * be an `AggregateError` with an empty message (IPv6 and IPv4 both refused), so the `code`
 * (`ECONNREFUSED`, `28P01`, …) is added. `pg` messages name host and port, never the password.
 */
function failureReason(error: unknown): string {
  let root = error;
  while (root instanceof Error && root.cause instanceof Error) {
    root = root.cause;
  }
  if (!(root instanceof Error)) return String(root);
  const code = 'code' in root && typeof root.code === 'string' ? root.code : undefined;
  return [root.message || root.name, code && `(${code})`].filter(Boolean).join(' ');
}

@Injectable()
export class HealthService {
  private readonly logger = new Logger(HealthService.name);

  constructor(
    @Inject(DATABASE) private readonly db: Database,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async check(): Promise<HealthStatus> {
    const version = this.config.get('APP_VERSION', { infer: true });
    try {
      await withTimeout(this.db.execute(sql`select 1`), HEALTH_TIMEOUT_MS);
      return { status: 'ok', database: 'up', version };
    } catch (error) {
      this.logger.warn(`Database check failed: ${failureReason(error)}`);
      throw new ServiceUnavailableException({
        status: 'error',
        database: 'down',
        version,
      } satisfies HealthDownStatus);
    }
  }
}
