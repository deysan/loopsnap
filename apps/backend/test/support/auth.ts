import { randomUUID } from 'node:crypto';

import type { INestApplication } from '@nestjs/common';
import request, { type Response } from 'supertest';
import type { App } from 'supertest/types.js';

/** The web app's address: the vitest `UI_URL`, the only origin Better Auth trusts in tests. */
export const TRUSTED_ORIGIN = 'http://localhost:3000';

export const UNTRUSTED_ORIGIN = 'http://evil.example';

export const SESSION_COOKIE = 'better-auth.session_token';

export const PASSWORD = 'password123';

/** A new address per call, so tests never depend on each other or on order. */
export function freshEmail(): string {
  return `ada+${randomUUID()}@example.com`;
}

/** The full `Set-Cookie` line for the session token, or `undefined` when none was set. */
export function sessionSetCookie(response: Response): string | undefined {
  return (response.get('Set-Cookie') ?? []).find((cookie) =>
    cookie.startsWith(`${SESSION_COOKIE}=`),
  );
}

/** The `name=value` pair to send back in a `Cookie` header, or `undefined`. */
export function sessionCookie(response: Response): string | undefined {
  return sessionSetCookie(response)?.split(';')[0];
}

export interface SignedUp {
  response: Response;
  email: string;
  name: string;
  /** The session cookie from the sign-up response; empty when the request failed. */
  cookie: string;
}

/** Signs up a fresh user, who is 18 or older, from the trusted origin. */
export async function signUp(
  app: INestApplication<App>,
  { name = 'Ada Lovelace', email = freshEmail(), password = PASSWORD } = {},
): Promise<SignedUp> {
  const response = await request(app.getHttpServer())
    .post('/api/auth/sign-up/email')
    .set('Origin', TRUSTED_ORIGIN)
    .send({ name, email, password, isAdult: true });
  return { response, email, name, cookie: sessionCookie(response) ?? '' };
}
