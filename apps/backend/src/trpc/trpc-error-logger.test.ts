import { Logger } from '@nestjs/common';
import { TRPCError } from '@trpc/server';
import type { TRPC_ERROR_CODE_KEY } from '@trpc/server/rpc';
import type { OnErrorOptions } from 'nestjs-trpc';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';

import { TrpcErrorLogger } from './trpc-error-logger.js';

function options(error: TRPCError): OnErrorOptions {
  return {
    error,
    type: 'mutation',
    path: 'posts.create',
    input: undefined,
    ctx: undefined,
    req: {},
  };
}

describe('TrpcErrorLogger', () => {
  let error: MockInstance<Logger['error']>;

  beforeEach(() => {
    error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('logs an internal error with the path and the stack of its cause', () => {
    const cause = new Error('connection reset');
    new TrpcErrorLogger().onError(options(new TRPCError({ code: 'INTERNAL_SERVER_ERROR', cause })));

    expect(error).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalledWith(
      'mutation posts.create failed: connection reset',
      cause.stack,
    );
  });

  it.each<TRPC_ERROR_CODE_KEY>(['BAD_REQUEST', 'UNAUTHORIZED', 'FORBIDDEN', 'NOT_FOUND'])(
    'does not log a %s client error',
    (code) => {
      new TrpcErrorLogger().onError(options(new TRPCError({ code })));

      expect(error).not.toHaveBeenCalled();
    },
  );
});
