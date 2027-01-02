import { createHmac } from 'node:crypto';
import { createServer } from 'node:net';

import { type INestApplication, Logger } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { LocalStorageProvider } from '../src/storage/local-storage.provider.js';
import { STORAGE_PROVIDER } from '../src/storage/storage.provider.js';
import { createApp } from './support/app.js';

/** A localhost port with nothing listening on it: connections are refused at once. */
async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (address === null || typeof address === 'string') throw new Error('no TCP address');
  return address.port;
}

/**
 * A session cookie with a right signature, as Better Auth makes it. It refuses any other one without a
 * look into the database, so only with this one a test sees whether a route asks the database.
 */
function signedCookie(): string {
  const token = 'some-session-token';
  const signature = createHmac('sha256', process.env.BETTER_AUTH_SECRET ?? '')
    .update(token)
    .digest('base64');
  return `better-auth.session_token=${encodeURIComponent(`${token}.${signature}`)}`;
}

describe('HTTP API', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    app = await createApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/health answers 200 with the database up, without any credentials', async () => {
    const response = await request(app.getHttpServer()).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.type).toBe('application/json');
    expect(response.body).toEqual({ status: 'ok', database: 'up', version: 'unknown' });
  });

  it('keeps files in a folder, never in the bucket of a developer', () => {
    // Set by `setup/database-url.ts`, whatever the shell or the root env file says.
    expect(process.env.STORAGE_TYPE).toBe('local');
    expect(app.get(STORAGE_PROVIDER)).toBeInstanceOf(LocalStorageProvider);
  });

  it('GET /api/live answers 200 without any credentials, and only at its own address', async () => {
    const response = await request(app.getHttpServer()).get('/api/live');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
    expect((await request(app.getHttpServer()).get('/api/live/x')).status).toBe(404);
  });

  it('an unknown /api route is a short JSON 404 without internals', async () => {
    const response = await request(app.getHttpServer()).get('/api/does-not-exist');

    expect(response.status).toBe(404);
    expect(response.type).toBe('application/json');
    expect(response.body).toMatchObject({ statusCode: 404 });
    expect(response.body).not.toHaveProperty('stack');
    expect(response.text).not.toMatch(/node_modules|\/src\/|\.ts\b|at \w+ \(/);
  });

  it.each(['/health', '/'])('%s outside /api is a 404', async (path) => {
    const response = await request(app.getHttpServer()).get(path);

    expect(response.status).toBe(404);
  });

  it('keeps answering /api/health after 404s', async () => {
    await request(app.getHttpServer()).get('/api/does-not-exist');
    const response = await request(app.getHttpServer()).get('/api/health');

    expect(response.status).toBe(200);
  });
});

describe('HTTP API with the database unreachable', () => {
  const password = 'never-show-this';
  let app: INestApplication<App>;

  beforeAll(async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    app = await createApp(`postgresql://loopsnap:${password}@127.0.0.1:${await closedPort()}/x`);
  });

  afterAll(async () => {
    await app.close();
    vi.restoreAllMocks();
  });

  it('GET /api/health answers 503 quickly, without the connection string', async () => {
    const started = Date.now();
    const response = await request(app.getHttpServer()).get('/api/health');

    expect(Date.now() - started).toBeLessThan(3_000);
    expect(response.status).toBe(503);
    expect(response.type).toBe('application/json');
    expect(response.body).toEqual({ status: 'error', database: 'down', version: 'unknown' });
    expect(response.text).not.toContain(password);
    expect(response.text).not.toContain('postgresql://');
  });

  it('the signed cookie really makes other routes ask the database', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/health')
      .set('cookie', signedCookie());

    // From the session check, before the health check could say 503.
    expect(response.status).toBe(500);
  });

  it.each([
    ['without a cookie', {}],
    ['with a session cookie', { cookie: signedCookie() }],
  ])('GET /api/live still answers 200 %s', async (_name, headers) => {
    const response = await request(app.getHttpServer()).get('/api/live').set(headers);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ status: 'ok' });
  });

  it('keeps running and still serves other routes', async () => {
    const response = await request(app.getHttpServer()).get('/api/does-not-exist');

    expect(response.status).toBe(404);
  });
});
