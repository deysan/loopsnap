import { describe, expect, it } from 'vitest';

import { DEFAULT_API_URL, resolveApiUrl } from './api-url';

describe('resolveApiUrl', () => {
  it.each([{}, { API_URL: '' }, { API_URL: '   ' }])(
    'defaults to the local backend for %o',
    (env) => {
      expect(resolveApiUrl(env)).toBe(DEFAULT_API_URL);
    },
  );

  it('uses the given address', () => {
    expect(resolveApiUrl({ API_URL: 'https://backend.example.com' })).toBe(
      'https://backend.example.com',
    );
  });

  it('drops trailing slashes but keeps a path prefix', () => {
    expect(resolveApiUrl({ API_URL: 'http://localhost:4001/' })).toBe('http://localhost:4001');
    expect(resolveApiUrl({ API_URL: 'https://example.com/backend//' })).toBe(
      'https://example.com/backend',
    );
  });

  it.each([
    'localhost:4000',
    'not a url',
    'ftp://example.com',
    'http://localhost:4000/?a=1',
    'http://localhost:4000/api',
    'http://localhost:4000/api/',
  ])('rejects %s with a message that names API_URL', (value) => {
    expect(() => resolveApiUrl({ API_URL: value })).toThrow(/^Invalid API_URL: /);
  });

  it('takes only https on Vercel, or the secret of the web app would travel in plain text', () => {
    const resolve = (API_URL: string | undefined, VERCEL = '1') =>
      resolveApiUrl({ API_URL, VERCEL });

    expect(() => resolve('http://api.example.com')).toThrow('must use https:// on Vercel');
    expect(resolve('https://api.example.com')).toBe('https://api.example.com');
    // Elsewhere, like between the containers of `pnpm stack:up`.
    expect(resolve('http://api:4000', '')).toBe('http://api:4000');
    // Without a backend, as in a preview: nothing leaves the machine.
    expect(resolve(undefined)).toBe('http://localhost:4000');
  });
});
