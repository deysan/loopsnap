import {
  ConflictException,
  type INestApplication,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Input, Mutation, Query, Router } from 'nestjs-trpc';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { INTERNAL_ERROR_MESSAGE } from '../src/trpc/error-formatter.js';
import { createApp } from './support/app.js';
import { TRUSTED_ORIGIN, UNTRUSTED_ORIGIN } from './support/auth.js';

const addInput = z.object({ a: z.number().int(), b: z.number().int() });

/** Counts how often the mutation body really ran, to prove refused requests never reach it. */
const mutationCalls = vi.fn();

// Test-only router: lives in this file, not in a `*.router.ts` file, so the type generator never
// picks it up. The adapter finds it because it is a provider of the app under test.
@Router({ alias: 'test' })
class TestRouter {
  @Query({ output: z.object({ ok: z.literal(true) }) })
  ping() {
    return { ok: true as const };
  }

  @Mutation({ input: addInput, output: z.object({ sum: z.number() }) })
  add(@Input() input: z.infer<typeof addInput>) {
    mutationCalls();
    return { sum: input.a + input.b };
  }

  @Query()
  boom(): never {
    throw new Error('secret detail from /src/database/thing.ts');
  }

  // Nest exceptions, as a service shared with a controller throws them (ADR 0005).
  @Query()
  missing(): never {
    throw new NotFoundException('Post not found');
  }

  @Mutation()
  duplicate(): never {
    throw new ConflictException('Already saved');
  }

  @Query()
  unavailable(): never {
    throw new ServiceUnavailableException('database down at 10.0.0.5');
  }
}

/** The response carries no stack trace, file paths or other internals. */
function expectNoInternals(text: string): void {
  expect(text).not.toMatch(/node_modules|\/src\/|\.ts\b|at \w+ \(|stack|secret detail/);
}

describe('tRPC over HTTP', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    app = await createApp(undefined, [TestRouter]);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    mutationCalls.mockClear();
  });

  const post = (path: string) => request(app.getHttpServer()).post(`/api/trpc/${path}`);

  it('answers a query on GET /api/trpc/<path> in the tRPC format', async () => {
    const response = await request(app.getHttpServer()).get('/api/trpc/test.ping');

    expect(response.status).toBe(200);
    expect(response.type).toBe('application/json');
    expect(response.body).toEqual({ result: { data: { ok: true } } });
  });

  it('answers health.ping without a session', async () => {
    const response = await request(app.getHttpServer()).get('/api/trpc/health.ping');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ result: { data: { ok: true } } });
  });

  it('is not served outside /api', async () => {
    const response = await request(app.getHttpServer()).get('/trpc/test.ping');

    expect(response.status).toBe(404);
  });

  it('runs a mutation sent from the web app origin, reading the JSON body', async () => {
    const response = await post('test.add').set('Origin', TRUSTED_ORIGIN).send({ a: 2, b: 3 });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ result: { data: { sum: 5 } } });
    expect(mutationCalls).toHaveBeenCalledOnce();
  });

  it('refuses a mutation from another origin with 403 before it runs', async () => {
    const response = await post('test.add').set('Origin', UNTRUSTED_ORIGIN).send({ a: 2, b: 3 });

    expect(response.status).toBe(403);
    expect(response.body).toMatchObject({ error: { data: { code: 'FORBIDDEN' } } });
    expect(mutationCalls).not.toHaveBeenCalled();
  });

  it('refuses a mutation without an Origin header', async () => {
    const response = await post('test.add').send({ a: 2, b: 3 });

    expect(response.status).toBe(403);
    expect(mutationCalls).not.toHaveBeenCalled();
  });

  it('refuses every call of a batched mutation from another origin', async () => {
    const response = await post('test.add,test.add?batch=1')
      .set('Origin', UNTRUSTED_ORIGIN)
      .send({ 0: { a: 1, b: 2 }, 1: { a: 3, b: 4 } });

    expect(response.status).toBe(403);
    const codes = (response.body as { error: { data: { code: string } } }[]).map(
      (item) => item.error.data.code,
    );
    expect(codes).toEqual(['FORBIDDEN', 'FORBIDDEN']);
    expect(mutationCalls).not.toHaveBeenCalled();
  });

  it('refuses a mutation sent as GET (GET skips the origin check, so it must never mutate)', async () => {
    const input = encodeURIComponent(JSON.stringify({ a: 2, b: 3 }));
    const response = await request(app.getHttpServer()).get(`/api/trpc/test.add?input=${input}`);

    expect(response.status).toBe(405);
    expect(response.body).toMatchObject({ error: { data: { code: 'METHOD_NOT_SUPPORTED' } } });
    expect(mutationCalls).not.toHaveBeenCalled();
  });

  it('refuses a form-data mutation from another origin (no CORS preflight for it)', async () => {
    const response = await post('test.add')
      .set('Origin', UNTRUSTED_ORIGIN)
      .field('a', '2')
      .field('b', '3');

    expect(response.status).toBe(403);
    expect(mutationCalls).not.toHaveBeenCalled();
  });

  it('answers invalid input with 400 BAD_REQUEST', async () => {
    const response = await post('test.add').set('Origin', TRUSTED_ORIGIN).send({ a: 'two' });

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ error: { data: { code: 'BAD_REQUEST' } } });
    expect(mutationCalls).not.toHaveBeenCalled();
  });

  it('answers an unknown procedure with 404 NOT_FOUND', async () => {
    const response = await request(app.getHttpServer()).get('/api/trpc/test.nothing');

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({ error: { data: { code: 'NOT_FOUND' } } });
  });

  it('turns an unexpected error into a generic 500 without internals', async () => {
    const response = await request(app.getHttpServer()).get('/api/trpc/test.boom');

    expect(response.status).toBe(500);
    expect(response.body).toMatchObject({
      error: { message: INTERNAL_ERROR_MESSAGE, data: { code: 'INTERNAL_SERVER_ERROR' } },
    });
    expect(response.body).not.toHaveProperty('error.data.stack');
    expectNoInternals(response.text);
  });

  it('answers a Nest NotFoundException with 404 NOT_FOUND and its message', async () => {
    const response = await request(app.getHttpServer()).get('/api/trpc/test.missing');

    expect(response.status).toBe(404);
    expect(response.body).toMatchObject({
      error: { message: 'Post not found', data: { code: 'NOT_FOUND', httpStatus: 404 } },
    });
    expectNoInternals(response.text);
  });

  it('answers a Nest ConflictException in a mutation with 409 CONFLICT', async () => {
    const response = await post('test.duplicate').set('Origin', TRUSTED_ORIGIN).send({});

    expect(response.status).toBe(409);
    expect(response.body).toMatchObject({
      error: { message: 'Already saved', data: { code: 'CONFLICT' } },
    });
  });

  it('keeps a Nest server error a generic 500 without its message', async () => {
    const response = await request(app.getHttpServer()).get('/api/trpc/test.unavailable');

    expect(response.status).toBe(500);
    expect(response.body).toMatchObject({
      error: { message: INTERNAL_ERROR_MESSAGE, data: { code: 'INTERNAL_SERVER_ERROR' } },
    });
    expect(response.text).not.toContain('10.0.0.5');
  });

  it('leaves the other routes as they were', async () => {
    const health = await request(app.getHttpServer()).get('/api/health');
    const me = await request(app.getHttpServer()).get('/api/me');

    expect(health.status).toBe(200);
    expect(me.status).toBe(401);
  });
});
