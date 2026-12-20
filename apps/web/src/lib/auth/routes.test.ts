import { describe, expect, it } from 'vitest';

import { isPublicPath, LOGIN_PATH, SIGNUP_PATH } from './routes';

describe('isPublicPath', () => {
  it.each([LOGIN_PATH, SIGNUP_PATH])('treats %s as public', (path) => {
    expect(isPublicPath(path)).toBe(true);
  });

  it.each(['/', '/settings', '/some/unknown/page', '/loginx', '/login/extra', '/signup/x', ''])(
    'treats %o as protected',
    (path) => {
      expect(isPublicPath(path)).toBe(false);
    },
  );
});
