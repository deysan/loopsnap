import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { ConfigModule } from '@nestjs/config';
import { describe, expect, it } from 'vitest';

import { configModuleOptions, envSchema, ROOT_ENV_FILE } from './env.js';

const valid = { DATABASE_URL: 'postgresql://loopsnap:loopsnap@localhost:5432/loopsnap' };

function issuePaths(input: Record<string, unknown>): string[] {
  const result = envSchema.safeParse(input);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join('.'));
}

describe('envSchema', () => {
  it('accepts the example values and fills in defaults', () => {
    expect(envSchema.parse(valid)).toEqual({ ...valid, PORT: 3001, NODE_ENV: 'development' });
  });

  it('accepts the short postgres:// scheme and coerces PORT from a string', () => {
    const parsed = envSchema.parse({ DATABASE_URL: 'postgres://u:p@db:5432/app', PORT: '4000', NODE_ENV: 'production' });
    expect(parsed.PORT).toBe(4000);
  });

  it.each([
    ['missing', {}],
    ['not a URL', { DATABASE_URL: 'not-a-url' }],
    ['another database', { DATABASE_URL: 'mysql://u:p@localhost:3306/app' }],
  ])('rejects DATABASE_URL: %s', (_name, input) => {
    expect(issuePaths(input)).toEqual(['DATABASE_URL']);
  });

  it.each(['abc', '0', '70000', '3001.5'])('rejects PORT=%s', (port) => {
    expect(issuePaths({ ...valid, PORT: port })).toEqual(['PORT']);
  });

  it('rejects an unknown NODE_ENV', () => {
    expect(issuePaths({ ...valid, NODE_ENV: 'staging' })).toEqual(['NODE_ENV']);
  });
});

describe('configModuleOptions', () => {
  it('points at the env file in the repo root', () => {
    const root = dirname(ROOT_ENV_FILE);
    expect(ROOT_ENV_FILE).toBe(join(root, '.env'));
    expect(existsSync(join(root, 'pnpm-workspace.yaml'))).toBe(true);
  });

  it('stops startup with a message that names the setting and hides its value', async () => {
    const secret = 'sup3r-s3cret-password';
    const previous = process.env.DATABASE_URL;
    process.env.DATABASE_URL = `mysql://admin:${secret}@localhost/app`;
    try {
      const startup = ConfigModule.forRoot({ ...configModuleOptions, cache: false, ignoreEnvFile: true });
      await expect(startup).rejects.toThrow(/DATABASE_URL/);
      await expect(startup).rejects.not.toThrow(new RegExp(secret));
    } finally {
      process.env.DATABASE_URL = previous;
    }
  });
});
