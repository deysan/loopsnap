import { TRPCClientError } from '@trpc/client';
import { describe, expect, it } from 'vitest';

import { OFFLINE_MESSAGE, SESSION_ENDED_MESSAGE } from '@/lib/api-messages';

import {
  isBadRequest,
  isClientError,
  isConflict,
  isConsentMissing,
  isNotFound,
  isRefusal,
  isUnanswered,
  isUnauthorized,
  refusalMessage,
  requestErrorMessage,
} from './api-errors';
import { AuthRequestError } from './auth/submit';
import { UploadImageError } from './photo/upload-image';

function answered(httpStatus: number, code: string) {
  return TRPCClientError.from({
    error: { message: 'server text', code: -32000, data: { httpStatus, code } },
  });
}

const noAnswer = TRPCClientError.from(new TypeError('Failed to fetch'));

describe('API errors', () => {
  it.each([
    ['401', answered(401, 'UNAUTHORIZED'), true, true],
    ['400', answered(400, 'BAD_REQUEST'), false, true],
    ['500', answered(500, 'INTERNAL_SERVER_ERROR'), false, false],
    ['an auth 401', new AuthRequestError({ status: 401 }), true, true],
    ['an auth 400', new AuthRequestError({ status: 400 }), false, true],
    ['an upload 401', new UploadImageError('text', 401), true, true],
    ['no answer', noAnswer, false, false],
    ['another kind of error', new Error('bug'), false, false],
  ])('classifies %s', (_name, error, unauthorized, client) => {
    expect(isUnauthorized(error)).toBe(unauthorized);
    expect(isClientError(error)).toBe(client);
  });

  it('knows a request without an answer', () => {
    expect(isUnanswered(noAnswer)).toBe(true);
    expect(isUnanswered(new UploadImageError('text'))).toBe(true);
    expect(isUnanswered(answered(500, 'INTERNAL_SERVER_ERROR'))).toBe(false);
    expect(isUnanswered(new Error('bug'))).toBe(false);
  });

  it('knows an answer about something that does not exist', () => {
    expect(isNotFound(answered(404, 'NOT_FOUND'))).toBe(true);
    expect(isNotFound(answered(400, 'BAD_REQUEST'))).toBe(false);
    expect(isNotFound(noAnswer)).toBe(false);
  });

  it('knows an answer about a request that makes no sense', () => {
    expect(isBadRequest(answered(400, 'BAD_REQUEST'))).toBe(true);
    expect(isBadRequest(answered(404, 'NOT_FOUND'))).toBe(false);
  });

  it('knows an answer about a change that was made already', () => {
    expect(isConflict(answered(409, 'CONFLICT'))).toBe(true);
    expect(isConflict(answered(404, 'NOT_FOUND'))).toBe(false);
  });

  it.each([
    ['an ended session', answered(401, 'UNAUTHORIZED'), SESSION_ENDED_MESSAGE],
    [
      'an ended session on an auth call',
      new AuthRequestError({ status: 401 }),
      SESSION_ENDED_MESSAGE,
    ],
    ['a refused auth call', new AuthRequestError({ status: 400, message: 'x' }), 'Not shared.'],
    ['an upload, in its own words', new UploadImageError('Too large', 413), 'Too large'],
    ['no answer', noAnswer, OFFLINE_MESSAGE],
    ['a refusal, without the server text', answered(400, 'BAD_REQUEST'), 'Not shared.'],
    ['a server failure', answered(500, 'INTERNAL_SERVER_ERROR'), 'Not shared.'],
    ['a bug', new Error('internal detail'), 'Not shared.'],
  ])('explains %s', (_name, error, message) => {
    expect(requestErrorMessage(error, 'Not shared.')).toBe(message);
  });
});

describe('refusalMessage', () => {
  it.each([
    [409, 'CONFLICT'],
    [412, 'PRECONDITION_FAILED'],
    [428, 'PRECONDITION_REQUIRED'],
    [429, 'TOO_MANY_REQUESTS'],
  ])('shows the words of the server for %i', (status, code) => {
    expect(isRefusal(answered(status, code))).toBe(true);
    expect(refusalMessage(answered(status, code), 'fallback')).toBe('server text');
    expect(isConsentMissing(answered(status, code))).toBe(status === 428);
  });

  it.each([
    ['a request that makes no sense', answered(400, 'BAD_REQUEST'), 'fallback'],
    ['a server failure', answered(500, 'INTERNAL_SERVER_ERROR'), 'fallback'],
    ['an ended session', answered(401, 'UNAUTHORIZED'), SESSION_ENDED_MESSAGE],
    ['no answer', noAnswer, OFFLINE_MESSAGE],
  ])('keeps the general text for %s', (_name, error, message) => {
    expect(isRefusal(error)).toBe(false);
    expect(refusalMessage(error, 'fallback')).toBe(message);
  });
});
