import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { ConfigModule } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { RDS_CA_FILE } from '../database/testing/rds-ca-file.js';
import { configModuleOptions, DEFAULT_UPLOAD_DIR, envSchema, ROOT_ENV_FILE } from './env.js';

const valid = {
  DATABASE_URL: 'postgresql://loopsnap:loopsnap@localhost:5432/loopsnap',
  BETTER_AUTH_SECRET: 'test-only-secret-0123456789abcdef',
  UI_URL: 'http://localhost:3000',
};

/** What the real providers need. Made-up keys: nothing is sent here. */
const realMotion = {
  ANIMATION_PROVIDER: 'real',
  FAL_KEY: 'test-key-id:0123456789abcdef',
  OPENAI_API_KEY: 'sk-test-0123456789_abcdef',
};

function issuePaths(input: Record<string, unknown>): string[] {
  const result = envSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
}

describe('envSchema', () => {
  it('accepts the example values and fills in defaults', () => {
    expect(envSchema.parse(valid)).toEqual({
      ...valid,
      PORT: 4000,
      NODE_ENV: 'development',
      APP_VERSION: 'unknown',
      BETTER_AUTH_URL: 'http://localhost:4000',
      STORAGE_TYPE: 'local',
      UPLOAD_DIR: DEFAULT_UPLOAD_DIR,
      ANIMATION_PROVIDER: 'mock',
      ANIMATION_FAL_MODEL: 'gemini-omni-flash-1.2',
      ANIMATION_TIME_LIMIT_SECONDS: 300,
      ANIMATION_DAILY_BUDGET_USD: 1,
      ANIMATION_FAL_ENABLED: true,
      ANIMATION_DAILY_LOOPS_PER_USER: 3,
      ANIMATION_ATTEMPTS_PER_10_MINUTES: 10,
    });
  });

  it('accepts the short postgres:// scheme and coerces PORT from a string', () => {
    const parsed = envSchema.parse({
      ...valid,
      ...realMotion,
      DATABASE_URL: 'postgres://u:p@db:5432/app',
      DATABASE_CA_FILE: RDS_CA_FILE,
      PORT: '4000',
      NODE_ENV: 'production',
      BETTER_AUTH_URL: 'https://api.example.com',
      BETTER_AUTH_SECRET: 'a-real-random-production-secret-0123456789',
      UI_URL: 'https://loopsnap.example',
    });
    expect(parsed.PORT).toBe(4000);
  });

  it.each([
    ['missing', { ...valid, DATABASE_URL: undefined }],
    ['not a URL', { ...valid, DATABASE_URL: 'not-a-url' }],
    ['another database', { ...valid, DATABASE_URL: 'mysql://u:p@localhost:3306/app' }],
  ])('rejects DATABASE_URL: %s', (_name, input) => {
    expect(issuePaths(input)).toEqual(['DATABASE_URL']);
  });

  it.each(['abc', '0', '70000', '4000.5'])('rejects PORT=%s', (port) => {
    expect(issuePaths({ ...valid, PORT: port })).toEqual(['PORT']);
  });

  it('takes a time limit for a loop from 5 seconds to an hour', () => {
    const parse = (limit: string) => ({ ...valid, ANIMATION_TIME_LIMIT_SECONDS: limit });

    for (const limit of ['5', '3600']) {
      const parsed = envSchema.parse(parse(limit));
      expect(parsed.ANIMATION_TIME_LIMIT_SECONDS).toBe(Number(limit));
    }
    for (const limit of ['', '4', '3601', '30.5', '5m']) {
      expect(issuePaths(parse(limit))).toEqual(['ANIMATION_TIME_LIMIT_SECONDS']);
    }
  });

  it.each(['', 'a b', 'x'.repeat(65)])('rejects APP_VERSION="%s"', (version) => {
    expect(issuePaths({ ...valid, APP_VERSION: version })).toEqual(['APP_VERSION']);
  });

  it('rejects an unknown NODE_ENV', () => {
    expect(issuePaths({ ...valid, NODE_ENV: 'staging' })).toEqual(['NODE_ENV']);
  });

  it.each([
    ['missing', undefined],
    ['31 characters', 'x'.repeat(31)],
  ])('rejects BETTER_AUTH_SECRET: %s', (_name, secret) => {
    expect(issuePaths({ ...valid, BETTER_AUTH_SECRET: secret })).toEqual(['BETTER_AUTH_SECRET']);
  });

  describe.each(['PROXY_SECRET', 'PROXY_SECRET_PREVIOUS'])('%s', (name) => {
    it('is optional, and takes what openssl makes', () => {
      const secret = 'q83vEjRWeJCrze8SNFZ4kKvN7xI0VniQq83vEjRWeJA=';
      expect(envSchema.parse(valid)).not.toHaveProperty(name);
      expect(envSchema.parse({ ...valid, [name]: secret })).toMatchObject({ [name]: secret });
    });

    it.each([
      ['empty', ''],
      ['31 characters', 'x'.repeat(31)],
      ['a comma', `${'x'.repeat(32)},y`],
      ['a space', `${'x'.repeat(32)} y`],
      ['a line break', `${'x'.repeat(32)}\n`],
      ['not ASCII', 'é'.repeat(32)],
    ])('is rejected, and not printed: %s', (_name, secret) => {
      const { error } = envSchema.safeParse({ ...valid, [name]: secret });
      expect(error?.issues.map((issue) => issue.path)).toEqual([[name]]);
      if (secret) expect(JSON.stringify(error?.issues)).not.toContain(secret.trim());
    });
  });

  it.each([
    ['missing', undefined],
    ['not a URL', 'not-a-url'],
    ['not http(s)', 'ftp://localhost:3000'],
  ])('rejects UI_URL: %s', (_name, url) => {
    expect(issuePaths({ ...valid, UI_URL: url })).toEqual(['UI_URL']);
  });

  it('keeps only the origin of UI_URL, so it matches a browser Origin header', () => {
    expect(envSchema.parse({ ...valid, UI_URL: 'https://Loopsnap.example/app/' }).UI_URL).toBe(
      'https://loopsnap.example',
    );
  });

  it('defaults BETTER_AUTH_URL to localhost on PORT outside production', () => {
    expect(envSchema.parse({ ...valid, PORT: '4100' }).BETTER_AUTH_URL).toBe(
      'http://localhost:4100',
    );
    expect(
      envSchema.parse({ ...valid, BETTER_AUTH_URL: 'http://127.0.0.1:4000' }).BETTER_AUTH_URL,
    ).toBe('http://127.0.0.1:4000');
  });

  describe('in production', () => {
    const production = {
      ...valid,
      ...realMotion,
      NODE_ENV: 'production',
      DATABASE_CA_FILE: RDS_CA_FILE,
      BETTER_AUTH_SECRET: 'a-real-random-production-secret-0123456789',
      BETTER_AUTH_URL: 'https://api.loopsnap.example',
      UI_URL: 'https://loopsnap.example',
    };

    it('accepts https addresses, a private secret and the real providers of Motion', () => {
      expect(issuePaths(production)).toEqual([]);
    });

    it.each([
      ['not set', undefined],
      ['set to mock', 'mock'],
    ])('refuses the mock provider of Motion when it is %s', (_name, provider) => {
      const result = envSchema.safeParse({ ...production, ANIMATION_PROVIDER: provider });
      expect(result.error?.issues).toMatchObject([
        {
          path: ['ANIMATION_PROVIDER'],
          message: 'must be real in production: mock gives every user the same test clip',
        },
      ]);
    });

    it.each(['development', 'test'])('allows the mock provider in %s', (mode) => {
      const settings = { ...production, NODE_ENV: mode, ANIMATION_PROVIDER: undefined };
      expect(issuePaths(settings)).toEqual([]);
    });

    it('requires the CA of the database', () => {
      expect(issuePaths({ ...production, DATABASE_CA_FILE: undefined })).toEqual([
        'DATABASE_CA_FILE',
      ]);
    });

    it.each(['PROXY_SECRET', 'PROXY_SECRET_PREVIOUS'])('refuses a public example as %s', (name) => {
      const file = join(dirname(ROOT_ENV_FILE), '.env.example');
      const example = /^# PROXY_SECRET=(.+)$/m.exec(readFileSync(file, 'utf8'))?.[1];
      expect(example).toBeDefined();
      for (const secret of [example, `test-only-${'x'.repeat(32)}`]) {
        expect(issuePaths({ ...valid, [name]: secret })).toEqual([]);
        expect(issuePaths({ ...production, [name]: secret })).toEqual([name]);
      }
    });

    it('requires BETTER_AUTH_URL', () => {
      expect(issuePaths({ ...production, BETTER_AUTH_URL: undefined })).toEqual([
        'BETTER_AUTH_URL',
      ]);
    });

    it.each(['BETTER_AUTH_URL', 'UI_URL'])('requires https for %s', (key) => {
      expect(issuePaths({ ...production, [key]: 'http://loopsnap.example' })).toEqual([key]);
    });

    it.each(['dev-only-secret-change-me-0123456789abcdef', 'test-only-secret-0123456789abcdef'])(
      'rejects the public example secret %s without echoing it',
      (secret) => {
        const result = envSchema.safeParse({ ...production, BETTER_AUTH_SECRET: secret });
        expect(result.success).toBe(false);
        expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual([
          'BETTER_AUTH_SECRET',
        ]);
        expect(JSON.stringify(result.error?.issues)).not.toContain(secret);
      },
    );
  });

  it('keeps uploads in the git-ignored uploads/ folder of the repo root by default', () => {
    expect(envSchema.parse(valid).UPLOAD_DIR).toBe(join(dirname(ROOT_ENV_FILE), 'uploads'));
  });

  it.each([
    ['an absolute path as is', '/var/lib/loopsnap/uploads', '/var/lib/loopsnap/uploads'],
    ['a relative path from the repo root', 'tmp/up', join(dirname(ROOT_ENV_FILE), 'tmp/up')],
  ])('takes UPLOAD_DIR: %s', (_name, input, expected) => {
    expect(envSchema.parse({ ...valid, UPLOAD_DIR: input }).UPLOAD_DIR).toBe(expected);
  });

  it('rejects a blank UPLOAD_DIR', () => {
    expect(issuePaths({ ...valid, UPLOAD_DIR: '  ' })).toEqual(['UPLOAD_DIR']);
  });

  describe('for S3', () => {
    const s3 = {
      ...valid,
      STORAGE_TYPE: 's3',
      AWS_S3_BUCKET: 'loopsnap-media',
      AWS_S3_REGION: 'eu-central-1',
    };

    it('takes a bucket and its region', () => {
      expect(envSchema.parse(s3)).toMatchObject(s3);
    });

    it('requires both, and only for s3', () => {
      expect(issuePaths({ ...valid, STORAGE_TYPE: 's3' })).toEqual([
        'AWS_S3_BUCKET',
        'AWS_S3_REGION',
      ]);
      expect(issuePaths({ ...valid, STORAGE_TYPE: 'local' })).toEqual([]);
    });

    it.each([
      ['STORAGE_TYPE', 'S3'],
      ['STORAGE_TYPE', ''],
      ['AWS_S3_BUCKET', ''],
      ['AWS_S3_BUCKET', 's3://loopsnap-media'],
      ['AWS_S3_BUCKET', 'loopsnap-media/images'],
      ['AWS_S3_REGION', ''],
      ['AWS_S3_REGION', 'Frankfurt'],
    ])('rejects %s=%j', (name, value) => {
      expect(issuePaths({ ...s3, [name]: value })).toEqual([name]);
    });

    it('has no setting for an access key', () => {
      const keys = { AWS_ACCESS_KEY_ID: 'test-only', AWS_SECRET_ACCESS_KEY: 'test-only' };
      expect(envSchema.parse({ ...s3, ...keys })).not.toMatchObject(keys);
    });
  });

  describe('for Motion', () => {
    const real = { ...valid, ...realMotion };

    it.each(['gemini-omni-flash-1.2', 'h3-max-turbo'])('takes the model %s', (model) => {
      expect(envSchema.parse({ ...real, ANIMATION_FAL_MODEL: model })).toMatchObject({
        ANIMATION_PROVIDER: 'real',
        ANIMATION_FAL_MODEL: model,
        FAL_KEY: real.FAL_KEY,
        OPENAI_API_KEY: real.OPENAI_API_KEY,
      });
    });

    it.each(['FAL_KEY', 'OPENAI_API_KEY'])('needs %s for the real providers only', (key) => {
      expect(issuePaths({ ...real, [key]: undefined })).toEqual([key]);
      expect(issuePaths({ ...real, ANIMATION_PROVIDER: 'mock', [key]: undefined })).toEqual([]);
    });

    it.each([
      ['ANIMATION_PROVIDER', 'fal'],
      ['ANIMATION_FAL_MODEL', 'kling'],
    ])('rejects an unknown %s', (key, value) => {
      expect(issuePaths({ ...real, [key]: value })).toEqual([key]);
    });

    it.each(['', 'too-short', 'two keys-0123456789-0123456789', 'key-0123456789-0123456789\n'])(
      'rejects the key %j, also when it is not used',
      (key) => {
        expect(issuePaths({ ...real, FAL_KEY: key })).toEqual(['FAL_KEY']);
        expect(issuePaths({ ...valid, FAL_KEY: key })).toEqual(['FAL_KEY']);
      },
    );

    it.each(['', 'sk-short', 'sk-two keys-0123456789-0123456789', 'sk-0123456789-0123456789\n'])(
      'rejects the key %j of OpenAI, also when it is not used',
      (key) => {
        expect(issuePaths({ ...real, OPENAI_API_KEY: key })).toEqual(['OPENAI_API_KEY']);
        expect(issuePaths({ ...valid, OPENAI_API_KEY: key })).toEqual(['OPENAI_API_KEY']);
      },
    );
  });

  it('rejects a BETTER_AUTH_URL that is not http(s)', () => {
    expect(issuePaths({ ...valid, BETTER_AUTH_URL: 'localhost:4000' })).toEqual([
      'BETTER_AUTH_URL',
    ]);
  });
});

describe('the limits of Motion', () => {
  it.each([
    ['ANIMATION_DAILY_BUDGET_USD', '0', 0],
    ['ANIMATION_DAILY_BUDGET_USD', '0.60', 0.6],
    ['ANIMATION_DAILY_BUDGET_USD', '1', 1],
    ['ANIMATION_DAILY_BUDGET_USD', '100', 100],
    ['ANIMATION_DAILY_BUDGET_USD', '1000', 1000],
    ['ANIMATION_DAILY_BUDGET_USD', '0.000001', 0.000001],
    ['ANIMATION_FAL_ENABLED', 'true', true],
    ['ANIMATION_FAL_ENABLED', 'false', false],
    ['ANIMATION_DAILY_LOOPS_PER_USER', '1', 1],
    ['ANIMATION_DAILY_LOOPS_PER_USER', '1000', 1000],
    ['ANIMATION_ATTEMPTS_PER_10_MINUTES', '1', 1],
    ['ANIMATION_ATTEMPTS_PER_10_MINUTES', '1000', 1000],
  ])('takes %s=%s', (name, text, value) => {
    expect(envSchema.parse({ ...valid, [name]: text })).toMatchObject({ [name]: value });
  });

  it.each([
    ...['', ' ', ' 1', '1 ', '-1', '+1', '1e3', 'NaN', 'Infinity', '0x10', '1,5', '.5', '1.'].map(
      (text) => ['ANIMATION_DAILY_BUDGET_USD', text],
    ),
    ['ANIMATION_DAILY_BUDGET_USD', '0.0000001'],
    ['ANIMATION_DAILY_BUDGET_USD', '1000000'],
    ...['', '0', '1', 'TRUE', 'False', 'yes', 'false '].map((text) => [
      'ANIMATION_FAL_ENABLED',
      text,
    ]),
    ...['ANIMATION_DAILY_LOOPS_PER_USER', 'ANIMATION_ATTEMPTS_PER_10_MINUTES'].flatMap((name) =>
      ['', '0', '1.5', '-3', '1001', '10000', '1e2', 'three'].map((text) => [name, text]),
    ),
  ] as [string, string][])('refuses %s="%s"', (name, text) => {
    expect(issuePaths({ ...valid, [name]: text })).toEqual([name]);
  });
});

describe('configModuleOptions', () => {
  it('points at the env file in the repo root', () => {
    const root = dirname(ROOT_ENV_FILE);
    expect(ROOT_ENV_FILE).toBe(join(root, '.env'));
    expect(existsSync(join(root, 'pnpm-workspace.yaml'))).toBe(true);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('stops startup with a message that names the setting and hides its value', async () => {
    const secret = 'sup3r-s3cret-password';
    vi.stubEnv('DATABASE_URL', `mysql://admin:${secret}@localhost/app`);

    const startup = ConfigModule.forRoot({
      ...configModuleOptions,
      cache: false,
      ignoreEnvFile: true,
    });

    await expect(startup).rejects.toThrow(/DATABASE_URL/);
    await expect(startup).rejects.not.toThrow(new RegExp(secret));
  });

  it('stops startup on a short auth secret without printing it', async () => {
    const secret = 'short-secret-value';
    vi.stubEnv('BETTER_AUTH_SECRET', secret);

    const startup = ConfigModule.forRoot({
      ...configModuleOptions,
      cache: false,
      ignoreEnvFile: true,
    });

    await expect(startup).rejects.toThrow(/BETTER_AUTH_SECRET/);
    await expect(startup).rejects.not.toThrow(new RegExp(secret));
  });

  it.each(['FAL_KEY', 'OPENAI_API_KEY'])('stops startup on a bad %s, not printed', async (name) => {
    const secret = 'my key with spaces';
    vi.stubEnv(name, secret);

    const startup = ConfigModule.forRoot({
      ...configModuleOptions,
      cache: false,
      ignoreEnvFile: true,
    });

    await expect(startup).rejects.toThrow(new RegExp(name));
    await expect(startup).rejects.not.toThrow(new RegExp(secret));
  });
});
