import { inspect } from 'node:util';

import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { runMigrations } from '../database/migrate.js';
import { RDS_CA_FILE } from '../database/testing/rds-ca-file.js';

// All programs read the same settings. This proves that each of them really checks them.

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

describe('without PROXY_SECRET in production', { timeout: 30_000 }, () => {
  beforeEach(() => vi.stubEnv('PROXY_SECRET', undefined));

  /** As in main.ts, without the database. */
  async function configureApi() {
    const module = await Test.createTestingModule({ imports: [await PROGRAMS.API()] }).compile();
    const { APP_OPTIONS, configureApp } = await import('../app.setup.js');
    const options = { ...APP_OPTIONS, logger: false } as const;
    configureApp(module.createNestApplication<NestExpressApplication>(options));
  }

  it('the API does not start, and names the setting', async () => {
    await expect(configureApi()).rejects.toThrow(/^PROXY_SECRET is required in production/);
  });

  it('the API does not start with only the previous one', async () => {
    vi.stubEnv('PROXY_SECRET_PREVIOUS', 'made-up-previous-secret-0123456789abcdef');
    await expect(configureApi()).rejects.toThrow(/^PROXY_SECRET is required in production/);
  });

  it('the API starts with it', async () => {
    vi.stubEnv('PROXY_SECRET', 'made-up-proxy-secret-0123456789abcdef');
    await expect(configureApi()).resolves.toBeUndefined();
  });

  it('the worker starts', async () => {
    const module = Test.createTestingModule({ imports: [await PROGRAMS.worker()] });
    await expect(module.compile()).resolves.toBeDefined();
  });
});

/** Passwords with characters that should be percent-encoded. The second address still parses. */
describe.each(['pa/ssSECRET', 'pa@ssSECRET/x'])(
  'with the password %s in DATABASE_URL',
  (password) => {
    const url = `postgresql://loopsnap:${password}@db.example:5432/app`;

    function expectOnlyTheHint(output: string) {
      expect(output).toMatch(/DATABASE_URL:? must be a PostgreSQL connection string/);
      expect(output).toContain('percent-encoded');
      // Any case: a URL can turn a host name into small letters.
      expect(output).not.toMatch(/ssSECRET/i);
      expect(output).not.toContain('db.example');
    }

    it.each(['API', 'worker'] as const)(
      'the %s does not start',
      { timeout: 30_000 },
      async (program) => {
        vi.stubEnv('DATABASE_URL', url);
        const error: unknown = await PROGRAMS[program]()
          .then((module) => Test.createTestingModule({ imports: [module] }).compile())
          .catch((reason: unknown) => reason);

        expect(error).toBeInstanceOf(Error);
        // All of the error, as Nest logs it: `new URL` keeps the address in the property `input`.
        expectOnlyTheHint(inspect(error, { depth: null, showHidden: true }));
      },
    );

    it('the migrations do not start', async () => {
      const logger = { log: vi.fn(), error: vi.fn() };
      const result: unknown = await runMigrations(
        { ...PRODUCTION, DATABASE_URL: url },
        logger,
      ).catch((reason: unknown) => reason);

      expectOnlyTheHint(
        inspect([result, logger.log.mock.calls, logger.error.mock.calls], { depth: null }),
      );
      expect(result).toBe(1);
    });
  },
);
