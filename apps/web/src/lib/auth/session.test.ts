import { describe, expect, it, vi } from 'vitest';

import { fetchSessionUser } from './session';

const API = 'http://backend.test';
const user = {
  id: 'u1',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  image: null,
  emailVerified: false,
  createdAt: '2026-12-20T10:00:00.000Z',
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

  it('forwards the cookie to the session endpoint without caching or refreshing', async () => {
    const fetchImpl = answer({ session: { id: 's1' }, user });

    await fetchSessionUser('better-auth.session_token=abc; theme=dark', API, fetchImpl);

    expect(fetchImpl).toHaveBeenCalledWith(`${API}/api/auth/get-session?disableRefresh=true`, {
      headers: { cookie: 'better-auth.session_token=abc; theme=dark', accept: 'application/json' },
      cache: 'no-store',
    });
  });

  it('returns only the public fields of the user', async () => {
    const result = await fetchSessionUser('c=1', API, answer({ session: { id: 's1' }, user }));

    expect(result).toEqual({
      id: 'u1',
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      image: null,
    });
  });

  it('keeps a picture URL and turns a missing picture into null', async () => {
    const withImage = await fetchSessionUser(
      'c=1',
      API,
      answer({ user: { ...user, image: '/a.png' } }),
    );
    const withoutImageField: Partial<typeof user> = { ...user };
    delete withoutImageField.image;
    const missing = await fetchSessionUser('c=1', API, answer({ user: withoutImageField }));

    expect(withImage?.image).toBe('/a.png');
    expect(missing?.image).toBeNull();
  });

  it('returns null when the backend does not accept the session', async () => {
    await expect(fetchSessionUser('c=made-up', API, answer(null))).resolves.toBeNull();
  });

  it('throws when the backend fails', async () => {
    await expect(fetchSessionUser('c=1', API, answer({ message: 'down' }, 503))).rejects.toThrow(
      'the backend answered 503',
    );
  });

  it('throws on a body that is not a session', async () => {
    await expect(
      fetchSessionUser('c=1', API, answer({ user: { id: 'u1', email: 'not-an-email' } })),
    ).rejects.toThrow('unexpected response');
  });
});
