import { beforeEach, describe, expect, it, vi } from 'vitest';

import { OfflineError } from '@/lib/api-messages';

import { authClient } from './client';
import { AuthRequestError, signOut, submitLogin, submitSignup, updateAvatar } from './submit';

vi.mock('./client', () => ({
  authClient: {
    signUp: { email: vi.fn() },
    signIn: { email: vi.fn() },
    signOut: vi.fn(),
    updateUser: vi.fn(),
  },
}));

const signUp = vi.mocked(authClient.signUp.email);
const signIn = vi.mocked(authClient.signIn.email);
const signOutRequest = vi.mocked(authClient.signOut);

// The helpers only read `error`; the rest of the client's result type does not matter here.
const ok = { data: {}, error: null } as unknown as Awaited<ReturnType<typeof signIn>>;
function failed(error: { status: number; code?: string; message?: string }) {
  return { data: null, error } as unknown as Awaited<ReturnType<typeof signIn>>;
}

const signup = {
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  password: 'password123',
  confirmPassword: 'password123',
  isAdult: true,
};
const login = { email: 'ada@example.com', password: 'password123' };

beforeEach(() => {
  vi.resetAllMocks();
});

describe('submitSignup', () => {
  it('sends name, email, password and the age, never the confirmation of the password', async () => {
    signUp.mockResolvedValue(ok);

    await expect(submitSignup(signup)).resolves.toBeUndefined();

    expect(signUp).toHaveBeenCalledExactlyOnceWith({
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      password: 'password123',
      isAdult: true,
    });
  });

  it('rejects with the status and code when the backend refuses', async () => {
    signUp.mockResolvedValue(
      failed({ status: 422, code: 'USER_ALREADY_EXISTS', message: 'User already exists' }),
    );

    const error = await submitSignup(signup).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(AuthRequestError);
    expect(error).toMatchObject({
      status: 422,
      code: 'USER_ALREADY_EXISTS',
      message: 'User already exists',
    });
  });

  it('rejects when the request itself fails (backend down)', async () => {
    const network = new TypeError('Failed to fetch');
    signUp.mockRejectedValue(network);

    await expect(submitSignup(signup)).rejects.toBe(network);
  });
});

describe('submitLogin', () => {
  it('sends email and password', async () => {
    signIn.mockResolvedValue(ok);

    await expect(submitLogin(login)).resolves.toBeUndefined();

    expect(signIn).toHaveBeenCalledExactlyOnceWith(login);
  });

  it('rejects with the status and code when the credentials are wrong', async () => {
    signIn.mockResolvedValue(failed({ status: 401, code: 'INVALID_EMAIL_OR_PASSWORD' }));

    await expect(submitLogin(login)).rejects.toMatchObject({
      name: 'AuthRequestError',
      status: 401,
      code: 'INVALID_EMAIL_OR_PASSWORD',
      message: 'Auth request failed with status 401',
    });
  });

  it('rejects when the request itself fails (backend down)', async () => {
    const network = new TypeError('Failed to fetch');
    signIn.mockRejectedValue(network);

    await expect(submitLogin(login)).rejects.toBe(network);
  });
});

describe('updateAvatar', () => {
  const update = vi.mocked(authClient.updateUser);

  it('sends only the key of the picture', async () => {
    update.mockResolvedValue({ data: { status: true }, error: null });

    await expect(updateAvatar('a.webp')).resolves.toBeUndefined();
    expect(update).toHaveBeenCalledExactlyOnceWith({ image: 'a.webp' });
  });

  it('rejects when the backend refuses the picture', async () => {
    update.mockResolvedValue(failed({ status: 400 }));

    await expect(updateAvatar('a.webp')).rejects.toMatchObject({ status: 400 });
  });

  it('says so when the request itself fails', async () => {
    update.mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(updateAvatar('a.webp')).rejects.toBeInstanceOf(OfflineError);
  });
});

describe('signOut', () => {
  const done = { data: { success: true }, error: null } as unknown as Awaited<
    ReturnType<typeof signOutRequest>
  >;

  it('resolves when the backend confirmed', async () => {
    signOutRequest.mockResolvedValue(done);

    await expect(signOut()).resolves.toBeUndefined();
    expect(signOutRequest).toHaveBeenCalledOnce();
  });

  it('rejects when the backend fails, so the caller does not treat the user as signed out', async () => {
    signOutRequest.mockResolvedValue(failed({ status: 500 }));

    await expect(signOut()).rejects.toMatchObject({ name: 'AuthRequestError', status: 500 });
  });

  it('rejects when the request itself fails', async () => {
    const network = new TypeError('Failed to fetch');
    signOutRequest.mockRejectedValue(network);

    await expect(signOut()).rejects.toBe(network);
  });
});
