// @vitest-environment node
import { getRedirectUrl, unstable_doesMiddlewareMatch } from 'next/experimental/testing/server';
import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';

import { config, proxy } from './proxy';

const ORIGIN = 'http://localhost:3000';

function request(path: string, cookie?: string): NextRequest {
  return new NextRequest(new URL(path, ORIGIN), {
    headers: cookie === undefined ? {} : { cookie },
  });
}

function isPassThrough(response: Response): boolean {
  return response.headers.get('x-middleware-next') === '1';
}

describe('proxy', () => {
  it.each(['/', '/settings', '/some/unknown/page', '/?x=1'])(
    'sends a visitor without a session cookie from %s to the sign-in page',
    (path) => {
      const response = proxy(request(path));

      expect(response.status).toBe(307);
      expect(getRedirectUrl(response)).toBe(`${ORIGIN}/login`);
    },
  );

  it('ignores cookies with other names', () => {
    const response = proxy(request('/', 'other=1; better-auth.session_data=x'));

    expect(getRedirectUrl(response)).toBe(`${ORIGIN}/login`);
  });

  it.each(['better-auth.session_token=abc.def', '__Secure-better-auth.session_token=abc.def'])(
    'lets a request with %s through without validating it',
    (cookie) => {
      const response = proxy(request('/settings', cookie));

      expect(isPassThrough(response)).toBe(true);
      expect(getRedirectUrl(response)).toBeNull();
    },
  );

  it.each([
    ['/login', undefined],
    ['/signup', undefined],
    ['/login', 'better-auth.session_token=abc'],
    ['/signup', 'better-auth.session_token=abc'],
  ])('keeps %s open (cookie: %s)', (path, cookie) => {
    const response = proxy(request(path, cookie));

    expect(isPassThrough(response)).toBe(true);
  });
});

describe('proxy matcher', () => {
  // `unstable_doesMiddlewareMatch` is experimental: after a Next.js upgrade these tests may fail
  // because the helper changed, not the matcher (see the ticket's Risks, T-4.2).
  const matches = (url: string) => unstable_doesMiddlewareMatch({ config, url });

  it.each([
    '/',
    '/settings',
    '/some/unknown/page',
    '/login',
    '/signup',
    '/apiary',
    '/api-docs',
    '/icon.svg.html',
    '/favicon.ico/x',
    '/icon.png/x',
    '/iconography',
    '/_next/staticky',
  ])('runs for %s', (url) => {
    expect(matches(url)).toBe(true);
  });

  it.each([
    '/api',
    '/api/health',
    '/api/auth/get-session',
    '/_next/static/chunks/main.js',
    '/_next/static/media/font.woff2',
    '/_next/image?url=%2Fa.png&w=64&q=75',
    '/favicon.ico',
    '/icon.svg',
    '/icon.svg?2f1e3d',
    '/icon.png',
    '/icon1.png',
    '/apple-icon.jpg',
    '/opengraph-image.png',
    '/robots.txt',
  ])('skips %s', (url) => {
    expect(matches(url)).toBe(false);
  });
});
