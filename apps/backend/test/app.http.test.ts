import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';

describe('HTTP API', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configureApp(moduleRef.createNestApplication<INestApplication<App>>({ logger: false }));
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/health answers 200 with JSON, without any credentials', async () => {
    const response = await request(app.getHttpServer()).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.type).toBe('application/json');
    expect(response.body).toEqual({ status: 'ok' });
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
