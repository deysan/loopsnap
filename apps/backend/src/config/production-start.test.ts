import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Both programs read the same settings. This proves that each of them really checks them.

const KEY = 'test-key-id:0123456789abcdef';
/** Everything else is right, so only the provider can stop the start. */
const PRODUCTION = {
  NODE_ENV: 'production',
  BETTER_AUTH_SECRET: 'a-real-random-production-secret-0123456789',
  BETTER_AUTH_URL: 'https://api.loopsnap.example',
  UI_URL: 'https://loopsnap.example',
  STORAGE_TYPE: 'local',
  FAL_KEY: KEY,
  OPENAI_API_KEY: 'sk-test-0123456789_abcdef',
  ANIMATION_PROVIDER: 'mock',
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
  it('does not start with the mock provider', { timeout: 30_000 }, async () => {
    const start = Test.createTestingModule({ imports: [await PROGRAMS[program]()] }).compile();

    const error: unknown = await start.catch((reason: unknown) => reason);

    expect(error).toBeInstanceOf(Error);
    const { message } = error as Error;
    expect(message).toContain('ANIMATION_PROVIDER');
    expect(message).toContain('must be real in production');
    for (const name of ['UI_URL', 'BETTER_AUTH', '_KEY', KEY]) expect(message).not.toContain(name);
  });
});
