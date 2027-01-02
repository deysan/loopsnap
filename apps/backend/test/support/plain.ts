import type { DatabaseAddress } from '../../src/database/database.pool.js';

/** The address of a test database without TLS, like the one of `pnpm dev`. */
export const plain = (url: string): DatabaseAddress => ({
  DATABASE_URL: url,
  DATABASE_CA_FILE: undefined,
});
