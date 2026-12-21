import type { TRPCDefaultErrorShape } from '@trpc/server';
import { TRPC_ERROR_CODES_BY_KEY } from '@trpc/server/rpc';
import { describe, expect, it } from 'vitest';

import { formatTrpcError, INTERNAL_ERROR_MESSAGE } from './error-formatter.js';

function shape(
  code: 'INTERNAL_SERVER_ERROR' | 'BAD_REQUEST',
  message: string,
): TRPCDefaultErrorShape {
  return {
    message,
    code: TRPC_ERROR_CODES_BY_KEY[code],
    data: { code, httpStatus: code === 'BAD_REQUEST' ? 400 : 500, path: 'posts.create' },
  };
}

describe('formatTrpcError', () => {
  it('hides the message of an internal error', () => {
    const formatted = formatTrpcError({
      shape: shape('INTERNAL_SERVER_ERROR', 'relation "post" does not exist'),
    });

    expect(formatted.message).toBe(INTERNAL_ERROR_MESSAGE);
    expect(formatted.data).toEqual(shape('INTERNAL_SERVER_ERROR', '').data);
  });

  it('keeps the message of a client error', () => {
    const original = shape('BAD_REQUEST', 'Caption is required');

    expect(formatTrpcError({ shape: original })).toEqual(original);
  });
});
