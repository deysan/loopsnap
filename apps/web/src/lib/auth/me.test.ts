import { afterEach, describe, expect, it, vi } from 'vitest';

import { fetchMe } from './me';

const user = { id: 'u1', name: 'Ada', email: 'ada@example.com', image: null };

function answer(body: unknown, status = 200) {
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(Response.json(body, { status })));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fetchMe', () => {
  it('returns the user', async () => {
    answer(user);
    await expect(fetchMe()).resolves.toEqual(user);
  });

  it('rejects with the status, so an ended session is recognised', async () => {
    answer({ message: 'Unauthorized' }, 401);
    await expect(fetchMe()).rejects.toMatchObject({ name: 'AuthRequestError', status: 401 });
  });

  it('rejects a body that is not a user', async () => {
    answer({ id: 'u1' });
    await expect(fetchMe()).rejects.toThrow();
  });
});
