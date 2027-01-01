import type { INestApplication } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import request, { type Response } from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { account, session, user } from '../src/auth/auth.schema.js';
import { DATABASE, type Database } from '../src/database/database.tokens.js';
import { createApp } from './support/app.js';
import {
  PASSWORD,
  TRUSTED_ORIGIN,
  UNTRUSTED_ORIGIN,
  freshEmail,
  sessionCookie,
  sessionSetCookie,
  signUp,
} from './support/auth.js';

/**
 * The email-and-password flow end to end (acceptance A3.5–A3.14, A3.16): real HTTP through the whole
 * app, a real PostgreSQL with the committed migrations, and the database checked directly.
 */
describe('auth flow', () => {
  let app: INestApplication<App>;
  let db: Database;

  const http = () => request(app.getHttpServer());

  const usersWithEmail = (email: string) => db.select().from(user).where(eq(user.email, email));

  const sessionsOf = (userId: string) =>
    db.select().from(session).where(eq(session.userId, userId));

  const signIn = (email: string, password: string, origin: string = TRUSTED_ORIGIN) =>
    http().post('/api/auth/sign-in/email').set('Origin', origin).send({ email, password });

  const getSession = (cookie?: string) => {
    const req = http().get('/api/auth/get-session');
    return cookie === undefined ? req : req.set('Cookie', cookie);
  };

  const userId = (response: Response): string =>
    (response.body as { user: { id: string } }).user.id;

  beforeAll(async () => {
    app = await createApp();
    db = app.get<Database>(DATABASE);
  });

  afterAll(async () => {
    await app.close();
  });

  describe('sign-up', () => {
    it('creates one user, returns it without any password and stores only a hash (A3.5)', async () => {
      const { response, email } = await signUp(app);

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ user: { name: 'Ada Lovelace', email } });
      expect(response.text).not.toMatch(/password/i);
      expect(response.text).not.toContain(PASSWORD);

      const users = await usersWithEmail(email);
      expect(users).toHaveLength(1);
      const [credential] = await db
        .select()
        .from(account)
        .where(eq(account.userId, userId(response)));
      expect(credential?.providerId).toBe('credential');
      expect(credential?.password).toBeTruthy();
      expect(credential?.password).not.toContain(PASSWORD);
    });

    it('refuses the same email twice with a 4xx and keeps the first user (A3.6)', async () => {
      const { email } = await signUp(app);

      const second = await signUp(app, { email, name: 'Someone Else', password: 'password999' });

      expect(second.response.status).toBe(422);
      expect((second.response.body as { message: string }).message).toMatch(/already exists/i);
      expect(second.cookie).toBe('');
      const users = await usersWithEmail(email);
      expect(users).toHaveLength(1);
      expect(users[0]?.name).toBe('Ada Lovelace');
    });

    it.each([
      ['a 7-character password', { password: '1234567' }],
      ['a 129-character password', { password: 'x'.repeat(129) }],
      ['an email that is not an email', { email: 'not-an-email' }],
      ['no email', { email: undefined }],
      ['no password', { password: undefined }],
      ['no name', { name: undefined }],
    ])('rejects %s with 400 and creates no user (A3.7)', async (_case, change) => {
      const email = freshEmail();
      const body = { name: 'Ada Lovelace', email, password: PASSWORD, isAdult: true, ...change };

      const response = await http()
        .post('/api/auth/sign-up/email')
        .set('Origin', TRUSTED_ORIGIN)
        .send(body);

      expect(response.status).toBe(400);
      expect(sessionSetCookie(response)).toBeUndefined();
      expect(await usersWithEmail(email)).toHaveLength(0);
    });

    it('rejects a malformed JSON body with 400, not 500', async () => {
      const response = await http()
        .post('/api/auth/sign-up/email')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Content-Type', 'application/json')
        .send('{"email":');

      expect(response.status).toBe(400);
    });
  });

  describe('the age at sign-up (A3.16)', () => {
    const REFUSAL = {
      message: 'You must confirm that you are 18 or older to sign up',
      code: 'ADULT_CONFIRMATION_REQUIRED',
    };

    const send = (body: object, type: 'json' | 'form' = 'json') =>
      http().post('/api/auth/sign-up/email').set('Origin', TRUSTED_ORIGIN).type(type).send(body);

    it.each([undefined, false, 'yes', 'true', 1, null])(
      'refuses a sign-up with isAdult %j and creates no user',
      async (isAdult) => {
        const email = freshEmail();

        const response = await send({ name: 'Ada Lovelace', email, password: PASSWORD, isAdult });

        expect(response.status).toBe(400);
        // The whole body: no stack and nothing else from the inside.
        expect(response.body).toStrictEqual(REFUSAL);
        expect(response.get('Set-Cookie')).toBeUndefined();
        expect(await usersWithEmail(email)).toHaveLength(0);
      },
    );

    it.each([{}, { isAdult: 'true' }])('refuses a form-encoded body with %j', async (answer) => {
      const email = freshEmail();

      const response = await send(
        { name: 'Ada Lovelace', email, password: PASSWORD, ...answer },
        'form',
      );

      expect(response.status).toBe(400);
      expect(response.body).toStrictEqual(REFUSAL);
      expect(await usersWithEmail(email)).toHaveLength(0);
    });

    it('asks for the age before it says whether an email is taken', async () => {
      const { email } = await signUp(app);

      const response = await send({ name: 'Eve', email, password: PASSWORD });

      expect(response.status).toBe(400);
      expect(response.body).toStrictEqual(REFUSAL);
    });

    it('creates the user of a confirmed sign-up, and does not ask at sign-in', async () => {
      const email = freshEmail();

      const response = await send({
        name: 'Ada Lovelace',
        email,
        password: PASSWORD,
        isAdult: true,
      });

      expect(response.status).toBe(200);
      expect(response.text).not.toContain('isAdult');
      expect(await usersWithEmail(email)).toHaveLength(1);
      expect((await signIn(email, PASSWORD)).status).toBe(200);
    });
  });

  describe('sign-in and session', () => {
    it('sets an HttpOnly, SameSite, site-wide session cookie and stores the session (A3.8)', async () => {
      const { email, response: signedUp } = await signUp(app);

      const response = await signIn(email, PASSWORD);

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ user: { email, name: 'Ada Lovelace' } });
      const cookie = sessionSetCookie(response);
      expect(cookie).toBeDefined();
      expect(cookie).toMatch(/;\s*HttpOnly/i);
      expect(cookie).toMatch(/;\s*SameSite=(Lax|Strict)/i);
      expect(cookie).toMatch(/;\s*Path=\/(;|$)/);
      const token = (response.body as { token: string }).token;
      const [stored] = await db.select().from(session).where(eq(session.token, token));
      expect(stored?.userId).toBe(userId(signedUp));
    });

    it('answers 401 with the same error for a wrong password and an unknown email (A3.9)', async () => {
      const { email, response: signedUp } = await signUp(app);
      const sessionsBefore = await sessionsOf(userId(signedUp));

      const wrongPassword = await signIn(email, 'password124');
      const unknownEmail = await signIn(freshEmail(), PASSWORD);

      for (const response of [wrongPassword, unknownEmail]) {
        expect(response.status).toBe(401);
        expect(sessionSetCookie(response)).toBeUndefined();
      }
      expect(wrongPassword.body).toStrictEqual(unknownEmail.body);
      expect(await sessionsOf(userId(signedUp))).toHaveLength(sessionsBefore.length);
    });

    it('identifies the user by the cookie, and without a cookie reports no session (A3.10)', async () => {
      const { email, cookie } = await signUp(app);

      const withCookie = await getSession(cookie);
      expect(withCookie.status).toBe(200);
      expect(withCookie.body).toMatchObject({
        user: { name: 'Ada Lovelace', email },
        session: { expiresAt: expect.any(String) as unknown },
      });

      const withoutCookie = await getSession();
      expect(withoutCookie.status).toBe(200);
      expect(withoutCookie.body).toBeNull();
    });

    it('keeps the session across a restart: sessions live in the database (A3.10)', async () => {
      const { email, cookie } = await signUp(app);

      const restarted = await createApp();
      try {
        const response = await request(restarted.getHttpServer())
          .get('/api/auth/get-session')
          .set('Cookie', cookie);

        expect(response.status).toBe(200);
        expect(response.body).toMatchObject({ user: { email } });
      } finally {
        await restarted.close();
      }
    });

    it('opens GET /api/me with the cookie and refuses it without (A3.11)', async () => {
      const { email, cookie, response: signedUp } = await signUp(app);

      const me = await http().get('/api/me').set('Cookie', cookie);
      expect(me.status).toBe(200);
      expect(me.body).toStrictEqual({
        id: userId(signedUp),
        name: 'Ada Lovelace',
        email,
        image: null,
      });

      expect((await http().get('/api/me')).status).toBe(401);
    });
  });

  describe('ending a session', () => {
    it('signs out: clears the cookie and the old cookie stops working (A3.12)', async () => {
      const { cookie, response: signedUp } = await signUp(app);

      const response = await http()
        .post('/api/auth/sign-out')
        .set('Origin', TRUSTED_ORIGIN)
        .set('Cookie', cookie);

      expect(response.status).toBe(200);
      expect(sessionSetCookie(response)).toMatch(/Max-Age=0/);
      expect((await getSession(cookie)).body).toBeNull();
      expect((await http().get('/api/me').set('Cookie', cookie)).status).toBe(401);
      expect(await sessionsOf(userId(signedUp))).toHaveLength(0);
    });

    it('signs the user out when the session row is deleted, and keeps the account (A3.13)', async () => {
      const { email, cookie, response: signedUp } = await signUp(app);

      await db.delete(session).where(eq(session.userId, userId(signedUp)));

      expect((await getSession(cookie)).body).toBeNull();
      expect((await http().get('/api/me').set('Cookie', cookie)).status).toBe(401);
      expect(await usersWithEmail(email)).toHaveLength(1);
      const again = await signIn(email, PASSWORD);
      expect(again.status).toBe(200);
      expect(sessionCookie(again)).toBeDefined();
    });
  });

  describe('origins (A3.14)', () => {
    it('refuses sign-up from an untrusted origin with 403 and creates nothing', async () => {
      const email = freshEmail();

      const response = await http()
        .post('/api/auth/sign-up/email')
        .set('Origin', UNTRUSTED_ORIGIN)
        .send({ name: 'Eve', email, password: PASSWORD, isAdult: true });

      expect(response.status).toBe(403);
      expect((response.body as { message: string }).message).toMatch(/origin/i);
      expect(sessionSetCookie(response)).toBeUndefined();
      expect(await usersWithEmail(email)).toHaveLength(0);
    });

    it('refuses sign-in from an untrusted origin with 403 and stores no session', async () => {
      const { email, response: signedUp } = await signUp(app);
      const sessionsBefore = await sessionsOf(userId(signedUp));

      const response = await signIn(email, PASSWORD, UNTRUSTED_ORIGIN);

      expect(response.status).toBe(403);
      expect((response.body as { message: string }).message).toMatch(/origin/i);
      expect(sessionSetCookie(response)).toBeUndefined();
      expect(await sessionsOf(userId(signedUp))).toHaveLength(sessionsBefore.length);
    });

    it('refuses sign-out from an untrusted origin and keeps the session', async () => {
      const { cookie } = await signUp(app);

      const response = await http()
        .post('/api/auth/sign-out')
        .set('Origin', UNTRUSTED_ORIGIN)
        .set('Cookie', cookie);

      expect(response.status).toBe(403);
      expect((await http().get('/api/me').set('Cookie', cookie)).status).toBe(200);
    });

    it('refuses a request that carries the cookie but no Origin or Referer', async () => {
      const { cookie } = await signUp(app);

      const response = await http().post('/api/auth/sign-out').set('Cookie', cookie);

      expect(response.status).toBe(403);
      expect((await http().get('/api/me').set('Cookie', cookie)).status).toBe(200);
    });

    it('does not refuse a request without Origin and cookies: the check is for browsers', async () => {
      const email = freshEmail();

      const response = await http()
        .post('/api/auth/sign-up/email')
        .send({ name: 'Ada Lovelace', email, password: PASSWORD, isAdult: true });

      expect(response.status).toBe(200);
      expect(await usersWithEmail(email)).toHaveLength(1);
    });
  });
});
