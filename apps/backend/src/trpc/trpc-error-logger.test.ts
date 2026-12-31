import { Logger } from '@nestjs/common';
import { TRPCError } from '@trpc/server';
import type { TRPC_ERROR_CODE_KEY } from '@trpc/server/rpc';
import { DrizzleQueryError } from 'drizzle-orm';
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
    expect(cause.stack).toContain('connection reset');
    expect(error).toHaveBeenCalledWith(`mutation posts.create failed: ${cause.stack}`);
  });

  it('logs a failed query without its text and its parameters', () => {
    const cause = new DrizzleQueryError(
      'insert into "animation" ("prompt") values ($1)',
      ['my secret garden'],
      Object.assign(new Error('my secret garden is too long'), {
        code: '23514',
        constraint: 'animation_prompt_matches_preset',
        detail: 'Failing row contains (my secret garden)',
      }),
    );
    new TrpcErrorLogger().onError(options(new TRPCError({ code: 'INTERNAL_SERVER_ERROR', cause })));

    expect(error).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalledWith(
      expect.stringMatching(
        /^mutation posts\.create failed: Failed query: 23514 \(animation_prompt_matches_preset\)\n {4}at /,
      ),
    );
    expect(JSON.stringify(error.mock.calls)).not.toMatch(/secret|insert into/);
  });

  it.each<TRPC_ERROR_CODE_KEY>(['BAD_REQUEST', 'UNAUTHORIZED', 'FORBIDDEN', 'NOT_FOUND'])(
    'does not log a %s client error',
    (code) => {
      new TrpcErrorLogger().onError(options(new TRPCError({ code })));

      expect(error).not.toHaveBeenCalled();
    },
  );
});
