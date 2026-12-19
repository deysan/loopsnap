import { describe, expect, it } from 'vitest';

import type { Database } from '../database/database.tokens.js';
import { AUTH_BASE_PATH, type AuthEnv, createAuth } from './auth.config.js';

const env: AuthEnv = {
  BETTER_AUTH_SECRET: 'test-only-secret-0123456789abcdef',
  BETTER_AUTH_URL: 'http://localhost:4000',
  UI_URL: 'http://localhost:3000',
  NODE_ENV: 'development',
};

// The adapter only touches the database when a request needs it.
const db = {} as Database;

describe('createAuth', () => {
  it('serves email and password auth under /api/auth for the configured origin', () => {
    const { options } = createAuth(db, env);

    expect(options.basePath).toBe(AUTH_BASE_PATH);
    expect(AUTH_BASE_PATH).toBe('/api/auth');
    expect(options.baseURL).toBe('http://localhost:4000');
    expect(options.secret).toBe(env.BETTER_AUTH_SECRET);
    expect(options.trustedOrigins).toEqual(['http://localhost:3000']);
    expect(options.emailAndPassword?.enabled).toBe(true);
    expect(options.telemetry?.enabled).toBe(false);
  });

  it('uses Secure cookies in production only', () => {
    expect(createAuth(db, env).options.advanced?.useSecureCookies).toBe(false);
    expect(
      createAuth(db, { ...env, NODE_ENV: 'production' }).options.advanced?.useSecureCookies,
    ).toBe(true);
  });

  it.each(['development', 'test', 'production'] as const)(
    'keeps the origin check on when NODE_ENV is %s',
    (NODE_ENV) => {
      expect(createAuth(db, { ...env, NODE_ENV }).options.advanced?.disableOriginCheck).toBe(false);
    },
  );
});
