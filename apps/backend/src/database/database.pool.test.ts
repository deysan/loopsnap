import { afterEach, describe, expect, it, vi } from 'vitest';

import { createPool, POOL_OPTIONS } from './database.pool.js';

const URL = 'postgresql://loopsnap:s3cret@localhost:5432/loopsnap';

describe('createPool', () => {
  const logger = { error: vi.fn() };
  let pool: ReturnType<typeof createPool> | undefined;

  afterEach(async () => {
    await pool?.end();
    vi.clearAllMocks();
  });

  it('uses the connection string and bounded timeouts', () => {
    pool = createPool({ DATABASE_URL: URL, DATABASE_CA_FILE: undefined }, logger);

    expect(pool.options).toMatchObject({ connectionString: URL, ...POOL_OPTIONS });
    expect(pool.options.connectionTimeoutMillis).toBeGreaterThan(0);
  });

  it('does not connect until the first query', () => {
    pool = createPool({ DATABASE_URL: URL, DATABASE_CA_FILE: undefined }, logger);

    expect(pool.totalCount).toBe(0);
  });

  it('logs a broken idle connection without the connection string and keeps going', () => {
    pool = createPool({ DATABASE_URL: URL, DATABASE_CA_FILE: undefined }, logger);
    const created = pool;

    // Without a listener this emit would throw (unhandled 'error' event) and crash the process.
    expect(() => created.emit('error', new Error('terminating connection'))).not.toThrow();

    expect(logger.error).toHaveBeenCalledOnce();
    const [message] = logger.error.mock.calls[0] as [string];
    expect(message).toContain('terminating connection');
    expect(message).not.toContain('s3cret');
    expect(message).not.toContain(URL);
  });
});
