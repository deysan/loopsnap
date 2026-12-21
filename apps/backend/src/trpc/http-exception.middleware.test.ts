import {
  ConflictException,
  HttpException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { TRPCError } from '@trpc/server';
import type { MiddlewareOptions } from 'nestjs-trpc';
import { describe, expect, it } from 'vitest';

import { HttpExceptionMiddleware, trpcCodeForStatus } from './http-exception.middleware.js';

describe('trpcCodeForStatus', () => {
  it.each([
    [400, 'BAD_REQUEST'],
    [401, 'UNAUTHORIZED'],
    [403, 'FORBIDDEN'],
    [404, 'NOT_FOUND'],
    [409, 'CONFLICT'],
    [413, 'PAYLOAD_TOO_LARGE'],
    [415, 'UNSUPPORTED_MEDIA_TYPE'],
    [422, 'UNPROCESSABLE_CONTENT'],
    [429, 'TOO_MANY_REQUESTS'],
  ])('maps %i to %s', (status, code) => {
    expect(trpcCodeForStatus(status)).toBe(code);
  });

  it('maps a client error tRPC has no code for to BAD_REQUEST', () => {
    expect(trpcCodeForStatus(418)).toBe('BAD_REQUEST');
    expect(trpcCodeForStatus(451)).toBe('BAD_REQUEST');
  });

  it.each([200, 302, 399, 500, 503, 600, 404.5])('leaves %s unmapped', (status) => {
    expect(trpcCodeForStatus(status)).toBeUndefined();
  });
});

describe('HttpExceptionMiddleware', () => {
  const middleware = new HttpExceptionMiddleware();

  /** Runs the middleware around a procedure whose result is `result`. */
  function run(result: Awaited<ReturnType<MiddlewareOptions['next']>>) {
    return middleware.use({ next: () => Promise.resolve(result) } as unknown as MiddlewareOptions);
  }

  /** A procedure failure as tRPC hands it to middlewares: wrapped, with the original as cause. */
  function failure(cause: unknown) {
    return { ok: false as const, error: new TRPCError({ code: 'INTERNAL_SERVER_ERROR', cause }) };
  }

  it('passes a successful result through', async () => {
    const result = { ok: true as const, data: { id: 1 } };
    await expect(run(result)).resolves.toBe(result);
  });

  it('turns a NotFoundException into NOT_FOUND with its message', async () => {
    const cause = new NotFoundException('Post not found');
    const error = await run(failure(cause)).catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(TRPCError);
    expect(error).toMatchObject({ code: 'NOT_FOUND', message: 'Post not found', cause });
  });

  it('also maps an exception that was not wrapped', async () => {
    const error = await run({ ok: false, error: new ConflictException('Already saved') }).catch(
      (thrown: unknown) => thrown,
    );
    expect(error).toMatchObject({ code: 'CONFLICT', message: 'Already saved' });
  });

  it('unwraps a TRPCError from another copy of @trpc/server (CommonJS vs ESM build)', async () => {
    const cause = new NotFoundException('Post not found');
    const foreign = Object.assign(new Error('Post not found', { cause }), { name: 'TRPCError' });
    const error = await run({ ok: false, error: foreign }).catch((thrown: unknown) => thrown);
    expect(error).toMatchObject({ code: 'NOT_FOUND', message: 'Post not found' });
  });

  it('leaves a server-error HttpException as it is', async () => {
    const result = failure(new ServiceUnavailableException('database down at 10.0.0.5'));
    await expect(run(result)).resolves.toBe(result);
  });

  it('leaves a TRPCError and a plain Error as they are', async () => {
    const trpcError = { ok: false as const, error: new TRPCError({ code: 'UNAUTHORIZED' }) };
    await expect(run(trpcError)).resolves.toBe(trpcError);
    const plain = failure(new Error('boom'));
    await expect(run(plain)).resolves.toBe(plain);
  });

  it('maps a custom HttpException by its status', async () => {
    const error = await run(failure(new HttpException('Slow down', 429))).catch(
      (thrown: unknown) => thrown,
    );
    expect(error).toMatchObject({ code: 'TOO_MANY_REQUESTS', message: 'Slow down' });
  });
});
