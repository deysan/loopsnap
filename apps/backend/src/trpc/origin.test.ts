import { TRPCError } from '@trpc/server';
import { describe, expect, it } from 'vitest';

import { assertTrustedOrigin } from './origin.js';

const UI_URL = 'http://localhost:3000';

function request(method: string, origin?: string) {
  return { method, headers: origin === undefined ? {} : { origin } };
}

function forbidden(run: () => void): void {
  let caught: unknown;
  try {
    run();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(TRPCError);
  expect((caught as TRPCError).code).toBe('FORBIDDEN');
}

describe('assertTrustedOrigin', () => {
  it.each(['GET', 'HEAD', 'OPTIONS'])('lets a %s request through without an Origin', (method) => {
    expect(() => assertTrustedOrigin(request(method), UI_URL)).not.toThrow();
  });

  it('lets a GET request through from another origin (queries change nothing)', () => {
    expect(() => assertTrustedOrigin(request('GET', 'https://evil.example'), UI_URL)).not.toThrow();
  });

  it('lets a POST from the web app origin through', () => {
    expect(() => assertTrustedOrigin(request('POST', UI_URL), UI_URL)).not.toThrow();
  });

  it.each([
    ['another site', 'https://evil.example'],
    ['a lookalike host', 'http://localhost:3000.evil.example'],
    ['another port', 'http://localhost:3001'],
    ['another scheme', 'https://localhost:3000'],
    ['an opaque origin', 'null'],
    ['a trailing slash', 'http://localhost:3000/'],
  ])('refuses a POST from %s', (_, origin) => {
    forbidden(() => assertTrustedOrigin(request('POST', origin), UI_URL));
  });

  it('refuses a POST without an Origin', () => {
    forbidden(() => assertTrustedOrigin(request('POST'), UI_URL));
  });

  it.each(['PUT', 'PATCH', 'DELETE'])('refuses a %s from another origin', (method) => {
    forbidden(() => assertTrustedOrigin(request(method, 'https://evil.example'), UI_URL));
  });
});
