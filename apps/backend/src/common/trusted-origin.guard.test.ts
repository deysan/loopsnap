import { type ExecutionContext, ForbiddenException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';

import type { Env } from '../config/env.js';
import { TrustedOriginGuard } from './trusted-origin.guard.js';

const UI_URL = 'http://localhost:3000';
const config = { get: () => UI_URL } as unknown as ConfigService<Env, true>;
const guard = new TrustedOriginGuard(config);

function context(method: string, origin?: string): ExecutionContext {
  const request = { method, headers: origin === undefined ? {} : { origin } };
  return { switchToHttp: () => ({ getRequest: () => request }) } as unknown as ExecutionContext;
}

describe('TrustedOriginGuard', () => {
  it('lets a POST from the web app through', () => {
    expect(guard.canActivate(context('POST', UI_URL))).toBe(true);
  });

  it('lets a GET through from anywhere', () => {
    expect(guard.canActivate(context('GET', 'https://evil.example'))).toBe(true);
  });

  it.each([
    ['another origin', 'https://evil.example'],
    ['no origin', undefined],
  ])('refuses a POST from %s with 403', (_name, origin) => {
    expect(() => guard.canActivate(context('POST', origin))).toThrow(ForbiddenException);
  });
});
