import type { LoggerService } from '@nestjs/common';
import { Pool, type PoolConfig } from 'pg';

import { readCertificates } from '../config/database-settings.js';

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

/** Where the database is, and whose certificate it must show. Both always, so that no caller forgets TLS. */
export interface DatabaseAddress {
  DATABASE_URL: string;
  DATABASE_CA_FILE: string | undefined;
}

/**
 * How to connect, for `pg`. With a CA file: TLS with only this CA, and without a way back to plain text.
 * `databaseSettingsSchema` refuses addresses whose parameters would replace `ssl`.
 */
export function connectionOptions({ DATABASE_URL, DATABASE_CA_FILE }: DatabaseAddress): PoolConfig {
  if (DATABASE_CA_FILE === undefined) return { connectionString: DATABASE_URL };
  return {
    connectionString: DATABASE_URL,
    // `true` is the default, but NODE_TLS_REJECT_UNAUTHORIZED=0 would change that. Written out, it stays.
    ssl: { ca: readCertificates(DATABASE_CA_FILE), rejectUnauthorized: true },
  };
}

/**
 * Creates the application's connection pool. Connections open lazily, on the first query.
 *
 * When an idle connection breaks (database restart, network cut), the pool emits `error`.
 * Without a listener Node treats that as an unhandled `error` event and the whole process
 * crashes; with one, the pool drops the broken client and opens a new one on the next query.
 */
export function createPool(address: DatabaseAddress, logger: Pick<LoggerService, 'error'>): Pool {
  const pool = new Pool({ ...connectionOptions(address), ...POOL_OPTIONS });
  pool.on('error', (error) => {
    // The message only (e.g. "terminating connection due to administrator command"):
    // never the connection string, which holds the password.
    logger.error(`Idle database connection failed: ${error.message}`);
  });
  // The pool stops listening while a client is in use, and a transaction holds one between its
  // queries. Nothing to log: the next query of the transaction fails, and its caller sees that.
  pool.on('connect', (client) => {
    client.on('error', () => undefined);
  });
  return pool;
}
