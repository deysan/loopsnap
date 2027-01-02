import { type INestApplication, Logger } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createApp } from './support/app.js';
import {
  PASSWORD,
  TRUSTED_ORIGIN,
  UNTRUSTED_ORIGIN,
  sessionSetCookie,
  signUp,
} from './support/auth.js';

/** The response carries no stack trace, file paths or other internals. */
function expectNoInternals(text: string): void {
  expect(text).not.toMatch(/node_modules|\/src\/|\.ts\b|at \w+ \(|stack/);
}

describe('auth over HTTP', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    app = await createApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/auth/ok reports that auth is up, without any cookie', async () => {
    const response = await request(app.getHttpServer()).get('/api/auth/ok');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ok: true });
  });

  it('GET /api/health stays public', async () => {
    const response = await request(app.getHttpServer()).get('/api/health');

    expect(response.status).toBe(200);
  });

  it('GET /api/me without a session cookie is a short JSON 401', async () => {
    const response = await request(app.getHttpServer()).get('/api/me');

    expect(response.status).toBe(401);
    expect(response.type).toBe('application/json');
    expect(response.body).toMatchObject({ statusCode: 401 });
    expectNoInternals(response.text);
  });

  it.each([
    ['a made-up token', 'better-auth.session_token=made-up-token'],
    ['a made-up signed token', 'better-auth.session_token=abc.c2lnbmF0dXJl'],
    ['the secure cookie name over plain HTTP', '__Secure-better-auth.session_token=abc.def'],
  ])(
    'GET /api/me with %s is 401: the cookie is checked, not only looked for',
    async (_n, cookie) => {
      const response = await request(app.getHttpServer()).get('/api/me').set('Cookie', cookie);

      expect(response.status).toBe(401);
      expect(response.type).toBe('application/json');
      expectNoInternals(response.text);
    },
  );

  it('an unknown /api route is still 404, not 401', async () => {
    const response = await request(app.getHttpServer()).get('/api/does-not-exist');

    expect(response.status).toBe(404);
  });

  it('an unknown route under /api/auth is a 404 from the auth library', async () => {
    const response = await request(app.getHttpServer()).get('/api/auth/does-not-exist');

    expect(response.status).toBe(404);
  });
});

describe('auth with a real session', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    app = await createApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('a session cookie from sign-up opens GET /api/me with only the public profile', async () => {
    const { response, email, cookie } = await signUp(app);

    expect(response.status).toBe(200);
    const session = sessionSetCookie(response);
    expect(session).toMatch(/HttpOnly/i);
    expect(session).toMatch(/SameSite=Lax/i);

    const me = await request(app.getHttpServer()).get('/api/me').set('Cookie', cookie);

    expect(me.status).toBe(200);
    const { user } = response.body as { user: { id: string } };
    expect(me.body).toStrictEqual({ id: user.id, name: 'Ada Lovelace', email, image: null });
  });

  it('without PROXY_SECRET, as in development, sign-in has no limit and nobody is warned', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const warn = vi.spyOn(Logger.prototype, 'warn');
    try {
      for (let attempt = 1; attempt <= 5; attempt += 1) {
        const response = await request(app.getHttpServer())
          .post('/api/auth/sign-in/email')
          .set('Origin', TRUSTED_ORIGIN)
          .send({ email: 'nobody@example.com', password: PASSWORD });
        expect(response.status).toBe(401);
      }
      vi.advanceTimersByTime(60_000);
      expect(warn).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
      warn.mockRestore();
    }
  });

  it('allows credentialed CORS from the web app only', async () => {
    const allowed = await request(app.getHttpServer())
      .options('/api/me')
      .set('Origin', TRUSTED_ORIGIN)
      .set('Access-Control-Request-Method', 'GET');
    expect(allowed.headers['access-control-allow-origin']).toBe(TRUSTED_ORIGIN);
    expect(allowed.headers['access-control-allow-credentials']).toBe('true');

    const refused = await request(app.getHttpServer())
      .options('/api/me')
      .set('Origin', UNTRUSTED_ORIGIN)
      .set('Access-Control-Request-Method', 'GET');
    expect(refused.headers['access-control-allow-origin']).toBeUndefined();
  });
});
