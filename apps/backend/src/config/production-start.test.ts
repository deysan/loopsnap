import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RDS_CA_FILE } from '../database/testing/rds-ca-file.js';

// Both programs read the same settings. This proves that each of them really checks them.

const KEY = 'test-key-id:0123456789abcdef';
/** Everything is right, so only what a test changes can stop the start. */
const PRODUCTION = {
  NODE_ENV: 'production',
  DATABASE_CA_FILE: RDS_CA_FILE,
  BETTER_AUTH_SECRET: 'a-real-random-production-secret-0123456789',
  BETTER_AUTH_URL: 'https://api.loopsnap.example',
  UI_URL: 'https://loopsnap.example',
  STORAGE_TYPE: 'local',
  FAL_KEY: KEY,
  OPENAI_API_KEY: 'sk-test-0123456789_abcdef',
  ANIMATION_PROVIDER: 'real',
};

const PROGRAMS = {
  API: async () => (await import('../app.module.js')).AppModule,
  worker: async () => (await import('../worker.module.js')).WorkerModule,
};

beforeEach(() => {
  // The settings are read when a module is loaded.
  vi.resetModules();
  for (const [name, value] of Object.entries(PRODUCTION)) vi.stubEnv(name, value);
});

afterEach(() => vi.unstubAllEnvs());

describe.each(['API', 'worker'] as const)('the %s in production', (program) => {
  it.each([
    ['with the mock provider', 'ANIMATION_PROVIDER', 'mock', 'must be real in production'],
    ['without the CA of the database', 'DATABASE_CA_FILE', undefined, 'is required in production'],
  ])('does not start %s', { timeout: 30_000 }, async (_name, setting, value, problem) => {
    vi.stubEnv(setting, value);
    const start = Test.createTestingModule({ imports: [await PROGRAMS[program]()] }).compile();

    const error: unknown = await start.catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(Error);
    const { message } = error as Error;
    expect(message).toContain(setting);
    expect(message).toContain(problem);
    for (const name of ['UI_URL', 'BETTER_AUTH', '_KEY', KEY]) expect(message).not.toContain(name);
  });
});
