import { describe, expect, it } from 'vitest';

import { SUBMIT_FAILED_MESSAGE } from '@/lib/forms';

import {
  authErrorMessage,
  EMAIL_TAKEN_MESSAGE,
  INVALID_CREDENTIALS_MESSAGE,
  TOO_MANY_ATTEMPTS_MESSAGE,
} from './errors';
import { AuthRequestError } from './submit';

describe('authErrorMessage', () => {
  it.each([
    [401, 'INVALID_EMAIL_OR_PASSWORD', INVALID_CREDENTIALS_MESSAGE],
    [422, 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL', EMAIL_TAKEN_MESSAGE],
    [422, 'USER_ALREADY_EXISTS', EMAIL_TAKEN_MESSAGE],
    [429, undefined, TOO_MANY_ATTEMPTS_MESSAGE],
    [429, 'INVALID_EMAIL_OR_PASSWORD', TOO_MANY_ATTEMPTS_MESSAGE],
  ])('maps status %i with code %s to its message', (status, code, expected) => {
    expect(authErrorMessage(new AuthRequestError({ status, code }))).toBe(expected);
  });

  it.each([
    ['a server error', new AuthRequestError({ status: 500 })],
    [
      'a bad gateway from the rewrite',
      new AuthRequestError({ status: 502, message: 'Bad Gateway' }),
    ],
    ['an unknown code', new AuthRequestError({ status: 400, code: 'PASSWORD_TOO_SHORT' })],
    ['an empty code', new AuthRequestError({ status: 400, code: '' })],
    ['an inherited property name as code', new AuthRequestError({ status: 400, code: 'toString' })],
    ['a network failure', new TypeError('Failed to fetch')],
    ['a plain error', new Error('boom')],
    ['a thrown string', 'boom'],
    ['undefined', undefined],
  ])('falls back to the generic message for %s', (_, error) => {
    expect(authErrorMessage(error)).toBe(SUBMIT_FAILED_MESSAGE);
  });

  it('never shows the message the server sent', () => {
    const error = new AuthRequestError({
      status: 401,
      code: 'INVALID_EMAIL_OR_PASSWORD',
      message: 'Invalid email or password (internal detail)',
    });

    expect(authErrorMessage(error)).not.toContain('internal detail');
  });
});
