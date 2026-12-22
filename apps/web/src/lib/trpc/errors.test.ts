import { TRPCClientError } from '@trpc/client';
import { describe, expect, it } from 'vitest';

import { OFFLINE_MESSAGE, SESSION_ENDED_MESSAGE } from '@/lib/api-messages';

import { isClientError, isUnauthorized, trpcErrorMessage } from './errors';

function answered(httpStatus: number, code: string) {
  return TRPCClientError.from({
    error: { message: 'server text', code: -32000, data: { httpStatus, code } },
  });
}

const noAnswer = TRPCClientError.from(new TypeError('Failed to fetch'));

describe('tRPC errors', () => {
  it.each([
    ['401', answered(401, 'UNAUTHORIZED'), true, true],
    ['400', answered(400, 'BAD_REQUEST'), false, true],
    ['500', answered(500, 'INTERNAL_SERVER_ERROR'), false, false],
    ['no answer', noAnswer, false, false],
    ['another kind of error', new Error('bug'), false, false],
  ])('classifies %s', (_name, error, unauthorized, client) => {
    expect(isUnauthorized(error)).toBe(unauthorized);
    expect(isClientError(error)).toBe(client);
  });

  it.each([
    ['an ended session', answered(401, 'UNAUTHORIZED'), SESSION_ENDED_MESSAGE],
    ['no answer', noAnswer, OFFLINE_MESSAGE],
    ['a refusal, without the server text', answered(400, 'BAD_REQUEST'), 'Not shared.'],
    ['a server failure', answered(500, 'INTERNAL_SERVER_ERROR'), 'Not shared.'],
    ['a bug', new Error('internal detail'), 'Not shared.'],
  ])('explains %s', (_name, error, message) => {
    expect(trpcErrorMessage(error, 'Not shared.')).toBe(message);
  });
});
