import { describe, expect, it, vi } from 'vitest';

import { fetchSessionUser } from './session';

const API = 'http://backend.test';
const user = {
  id: 'u1',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  image: '/api/uploads/ada.webp',
};

function answer(body: unknown, status = 200) {
  return vi.fn<typeof fetch>().mockResolvedValue(Response.json(body, { status }));
}

describe('fetchSessionUser', () => {
  it('returns null without asking the backend when there is no cookie', async () => {
    const fetchImpl = answer(null);

    await expect(fetchSessionUser(null, API, fetchImpl)).resolves.toBeNull();
    await expect(fetchSessionUser('', API, fetchImpl)).resolves.toBeNull();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('forwards the cookie to /api/me without caching', async () => {
    const fetchImpl = answer(user);

    await fetchSessionUser('better-auth.session_token=abc; theme=dark', API, fetchImpl);

    expect(fetchImpl).toHaveBeenCalledWith(`${API}/api/me`, {
      headers: { cookie: 'better-auth.session_token=abc; theme=dark', accept: 'application/json' },
      cache: 'no-store',
    });
  });

  it.each([
    ['with a picture', user],
    ['without a picture', { ...user, image: null }],
  ])('returns the user %s', async (_name, body) => {
    await expect(fetchSessionUser('c=1', API, answer(body))).resolves.toEqual(body);
  });

  it('returns null when the backend does not accept the session', async () => {
    const refused = answer({ message: 'Unauthorized' }, 401);
    await expect(fetchSessionUser('c=made-up', API, refused)).resolves.toBeNull();
  });

  it('throws when the backend fails', async () => {
    await expect(fetchSessionUser('c=1', API, answer({ message: 'down' }, 503))).rejects.toThrow(
      'the backend answered 503',
    );
  });

  it('throws on a body that is not a user', async () => {
    await expect(
      fetchSessionUser('c=1', API, answer({ id: 'u1', email: 'not-an-email' })),
    ).rejects.toThrow('unexpected response');
  });
});
