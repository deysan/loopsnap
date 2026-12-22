import { authClient } from './client';
import type { LoginData, SignupData } from './schemas';

// The only callers of the auth client for the forms and the profile picture. They must never log the data: it holds a password.

type AuthClientError = { status: number; code?: string | undefined; message?: string | undefined };

/**
 * The backend refused an auth request. `code` is Better Auth's machine-readable code (for example
 * `INVALID_EMAIL_OR_PASSWORD`); `authErrorMessage` (`errors.ts`) maps it to a message. `message` comes from the
 * server and is not shown to the user as is.
 */
export class AuthRequestError extends Error {
  readonly status: number;
  readonly code: string | undefined;

  constructor({ status, code, message }: AuthClientError) {
    super(message || `Auth request failed with status ${status}`);
    this.name = 'AuthRequestError';
    this.status = status;
    this.code = code;
  }
}

/** The Better Auth client resolves with `{ error }` instead of throwing; turn that into a rejection. */
async function unwrap(request: Promise<{ error: AuthClientError | null }>): Promise<void> {
  const { error } = await request;
  if (error) throw new AuthRequestError(error);
}

/** Creates the account. Better Auth signs the new user in (`autoSignIn`), so the session cookie is set too. */
export function submitSignup({ name, email, password }: SignupData): Promise<void> {
  return unwrap(authClient.signUp.email({ name, email, password }));
}

/** Starts a session: the backend sets the `HttpOnly` session cookie. */
export function submitLogin({ email, password }: LoginData): Promise<void> {
  return unwrap(authClient.signIn.email({ email, password }));
}

/**
 * Makes an uploaded photo the user's profile picture. `key` is the storage key the upload answered
 * with; the backend refuses anything the user did not upload.
 */
export function updateAvatar(key: string): Promise<void> {
  return unwrap(authClient.updateUser({ image: key }));
}

/**
 * Ends the session: the backend deletes it and clears the cookie. Resolves only when the backend
 * confirmed, so the caller never shows a signed-out page while the session is still alive.
 */
export function signOut(): Promise<void> {
  return unwrap(authClient.signOut());
}
