import { createServer } from 'node:net';

import { type INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { createPool } from '../src/database/database.pool.js';
import { DATABASE_POOL } from '../src/database/database.tokens.js';

/** The app as `main.ts` builds it, optionally with the pool swapped out. */
async function createApp(databaseUrl?: string): Promise<INestApplication<App>> {
  let builder = Test.createTestingModule({ imports: [AppModule] });
  if (databaseUrl !== undefined) {
    builder = builder
      .overrideProvider(DATABASE_POOL)
      .useFactory({ factory: () => createPool(databaseUrl, new Logger('TestPool')) });
  }
  const moduleRef = await builder.compile();
  const app = configureApp(
    moduleRef.createNestApplication<INestApplication<App>>({ logger: false }),
  );
  return app.init();
}

/** A localhost port with nothing listening on it: connections are refused at once. */
async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (address === null || typeof address === 'string') throw new Error('no TCP address');
  return address.port;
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
    expect(response.body).toEqual({ status: 'ok', database: 'up' });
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
    expect(response.body).toEqual({ status: 'error', database: 'down' });
    expect(response.text).not.toContain(password);
    expect(response.text).not.toContain('postgresql://');
  });

  it('keeps running and still serves other routes', async () => {
    const response = await request(app.getHttpServer()).get('/api/does-not-exist');

    expect(response.status).toBe(404);
  });
});
