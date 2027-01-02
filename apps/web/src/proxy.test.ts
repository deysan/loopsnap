// @vitest-environment node
import { getRedirectUrl, unstable_doesMiddlewareMatch } from 'next/experimental/testing/server';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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

describe('proxy for /api/auth/*', () => {
  const SECRET = 'made-up-proxy-secret-0123456789abcdef';
  const SECRET_HEADER = 'x-loopsnap-proxy-secret';
  const IP_HEADER = 'x-loopsnap-client-ip';

  beforeEach(() => {
    vi.stubEnv('PROXY_SECRET', SECRET);
    vi.stubEnv('VERCEL', '1');
  });
  afterEach(() => vi.unstubAllEnvs());

  function send(headers: Record<string, string> = {}, path = '/api/auth/sign-in/email') {
    const sent = { 'x-forwarded-for': '203.0.113.7', ...headers };
    return proxy(new NextRequest(new URL(path, ORIGIN), { method: 'POST', headers: sent }));
  }

  /** What the API gets. Next.js takes these off the answer and puts them on the request. */
  function forwarded(response: Response): Record<string, string | null> {
    const names = response.headers.get('x-middleware-override-headers')?.split(',') ?? [];
    return Object.fromEntries(
      names.map((name) => [name, response.headers.get(`x-middleware-request-${name}`)]),
    );
  }

  it('sends the secret and the IP of the user to the API', () => {
    expect(forwarded(send())).toMatchObject({
      [SECRET_HEADER]: SECRET,
      [IP_HEADER]: '203.0.113.7',
    });
  });

  it('sends neither to the browser', () => {
    // With `NextResponse.next({ headers })` they would be here under their own names.
    const { headers } = send();
    expect(headers.has(SECRET_HEADER)).toBe(false);
    expect(headers.has(IP_HEADER)).toBe(false);
  });

  it.each([undefined, '', '0', 'true'])('sends no IP when VERCEL is %j', (vercel) => {
    vi.stubEnv('VERCEL', vercel);
    const headers = forwarded(send({ [IP_HEADER]: '198.51.100.1' }));
    expect(headers).toMatchObject({ [SECRET_HEADER]: SECRET });
    expect(headers).not.toHaveProperty(IP_HEADER);
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['too short', 'short'],
    ['two lines', `${SECRET}\n${SECRET}`],
  ])('sends nothing when the secret is %s', (_name, secret) => {
    vi.stubEnv('PROXY_SECRET', secret);
    const headers = forwarded(send({ [SECRET_HEADER]: SECRET, [IP_HEADER]: '198.51.100.1' }));
    expect(headers).not.toHaveProperty(SECRET_HEADER);
    expect(headers).not.toHaveProperty(IP_HEADER);
  });

  it('overwrites what the browser sent under our names', () => {
    const response = send({ 'X-Loopsnap-Proxy-Secret': 'forged', [IP_HEADER]: '198.51.100.1' });
    expect(forwarded(response)).toMatchObject({
      [SECRET_HEADER]: SECRET,
      [IP_HEADER]: '203.0.113.7',
    });
  });

  it('removes an IP of the browser when Vercel sends none', () => {
    const response = send({ 'x-forwarded-for': '', [IP_HEADER]: '198.51.100.1' });
    expect(forwarded(response)).not.toHaveProperty(IP_HEADER);
  });

  it('passes every other header on', () => {
    const headers = { cookie: 'a=1; b=2', origin: ORIGIN, 'content-type': 'application/json' };
    expect(forwarded(send(headers))).toMatchObject(headers);
  });

  it.each(['/api/auth', '/api/auth/sign-up/email', '/api/auth/get-session'])(
    'never sends a signed-out visitor of %s to the sign-in page',
    (path) => {
      const response = send({}, path);

      expect(isPassThrough(response)).toBe(true);
      expect(getRedirectUrl(response)).toBeNull();
    },
  );

  it.each(['/login', '/settings', '/api/authors'])('does not touch a request for %s', (path) => {
    const all = JSON.stringify([...send({}, path).headers]);
    expect(all).not.toContain(SECRET);
    expect(all).not.toContain('x-middleware-override-headers');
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
    '/api/auth',
    '/api/auth/get-session',
    '/api/auth/sign-in/email',
  ])('runs for %s', (url) => {
    expect(matches(url)).toBe(true);
  });

  it.each([
    '/api',
    '/api/health',
    '/api/authors',
    '/api/upload/image',
    '/api/uploads/images/a.webp',
    '/api/trpc/posts.findAll',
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
