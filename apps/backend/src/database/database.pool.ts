import type { LoggerService } from '@nestjs/common';
import { Pool } from 'pg';

/**
 * Pool settings. `connectionTimeoutMillis` matters most: the `pg` default (0) waits forever for
 * a connection, so a request would hang while the database is down instead of failing.
 */
export const POOL_OPTIONS = {
  max: 10,
  connectionTimeoutMillis: 5_000,
  idleTimeoutMillis: 30_000,
  keepAlive: true,
} as const;

/**
 * Creates the application's connection pool. Connections open lazily, on the first query.
 *
 * When an idle connection breaks (database restart, network cut), the pool emits `error`.
 * Without a listener Node treats that as an unhandled `error` event and the whole process
 * crashes; with one, the pool drops the broken client and opens a new one on the next query.
 */
export function createPool(connectionString: string, logger: Pick<LoggerService, 'error'>): Pool {
  const pool = new Pool({ connectionString, ...POOL_OPTIONS });
  pool.on('error', (error) => {
    // The message only (e.g. "terminating connection due to administrator command"):
    // never the connection string, which holds the password.
    logger.error(`Idle database connection failed: ${error.message}`);
  });
  return pool;
}
