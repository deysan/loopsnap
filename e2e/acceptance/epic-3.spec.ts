import { expect } from '@playwright/test';

import { freshEmail, PASSWORD, SESSION_COOKIE } from '../support/auth.ts';
import { answers, OwnBackend } from './helpers/backend.ts';
import { deleteSessionsOf, namesOf, passwordsOf, query, sessionsOf } from './helpers/database.ts';
import {
  expectNoInternals,
  expectNoSession,
  expectRefused,
  get,
  getSession,
  newUser,
  post,
  sessionCookie,
  sessionLine,
  signInWith,
  signUp,
} from './helpers/http.ts';
import { test } from './helpers/test.ts';

// Acceptance scenarios of Epic 3, one test per scenario in epic-3.md; A3.4 and A3.15 are in
// checked-elsewhere.md. "The developer" sends plain HTTP requests to the backend itself and looks into
// the database.

const ADA = 'Ada Lovelace';
const message = (text: string): string => (JSON.parse(text) as { message: string }).message;

test('A3.1 the auth service reports that it is up @T-3.1', async () => {
  const ok = await get('/api/auth/ok');

  expect(ok.status).toBe(200);
  expect(ok.text).toMatch(/\bok\b/i);
  expect((await get('/api/health')).status).toBe(200);
});

test('A3.2 routes are private by default @T-3.1', async () => {
  const madeUp = `${SESSION_COOKIE}=made-up-${Date.now()}`;
  for (const cookie of [undefined, madeUp]) {
    const answer = await get('/api/me', { cookie });
    expect(answer.status).toBe(401);
    expect(() => JSON.parse(answer.text) as unknown).not.toThrow();
    expect(answer.text.length, 'the error is short').toBeLessThan(300);
    expectNoInternals(answer.text);
  }
  expect((await get('/api/does-not-exist')).status).toBe(404);
});

test('A3.3 the backend refuses to start without an auth secret @T-3.1', async () => {
  test.slow(); // Three starts.
  const backend = await OwnBackend.create();
  try {
    const good = backend.settings();
    for (const name of ['BETTER_AUTH_SECRET', 'UI_URL']) {
      const others = Object.fromEntries(Object.entries(good).filter(([key]) => key !== name));
      backend.start(others);
      expect(await backend.ended(), 'it ends with an error').toBeGreaterThan(0);
      expect(await answers(backend.port), 'nothing listens on its port').toBe(false);
      expect(backend.output).toMatch(new RegExp(`${name}.*(required|missing)`, 'i'));
      for (const value of Object.values(others)) expect(backend.output).not.toContain(value);
    }

    backend.start(good);
    await backend.ready();
    expect((await get('/api/health', { base: backend.url })).status).toBe(200);
  } finally {
    await backend.remove();
  }
});

test('A3.5 a new user can sign up with email and password @T-3.2', async () => {
  const email = freshEmail();
  const answer = await signUp({ name: ADA, email, password: PASSWORD });

  expect(answer.status).toBe(200);
  expect(JSON.parse(answer.text)).toMatchObject({ user: { name: ADA, email } });
  expect(answer.text).not.toMatch(/password|hash/i);
  expect(namesOf(email)).toEqual([ADA]);
  const [stored, ...more] = passwordsOf(email);
  expect(more).toEqual([]);
  expect(stored).toBeTruthy();
  expect(stored).not.toContain(PASSWORD);
  expect(answer.text).not.toContain(stored);
});

test('A3.6 signing up twice with the same email is refused @T-3.2', async () => {
  const { email } = await newUser();

  const second = await signUp({ name: 'Grace Hopper', email, password: 'another-password' });

  expectRefused(second);
  expect(message(second.text)).toMatch(/already exists/i);
  expect(namesOf(email)).toEqual([ADA]);
});

test('A3.7 sign-up rejects invalid input @T-3.2', async () => {
  const email = freshEmail();
  const short = await signUp({ name: ADA, email, password: '1234567' });
  expectRefused(short);
  expect(message(short.text)).toMatch(/password.*(short|at least)/i);
  expect(namesOf(email)).toEqual([]);

  expectRefused(await signUp({ name: ADA, email: 'not-an-email', password: PASSWORD }));
  expect(namesOf('not-an-email')).toEqual([]);

  expectRefused(await signUp({ name: ADA, email }));
  expect(namesOf(email)).toEqual([]);
  // Without an email, a user could only be found by a name that nobody else has.
  const name = `Nobody ${email}`;
  expectRefused(await signUp({ name, password: PASSWORD }));
  expect(query(`select id from "user" where name = :'name'`, { name })).toEqual([]);
});

test('A3.8 a registered user can sign in and gets a session cookie @T-3.2', async () => {
  const { email } = await newUser();
  const before = sessionsOf(email);

  const answer = await signInWith(email);

  expect(answer.status).toBe(200);
  expect(JSON.parse(answer.text)).toMatchObject({ user: { name: ADA, email } });
  const line = sessionLine(answer);
  expect(line).toMatch(/;\s*HttpOnly/i);
  expect(line).toMatch(/;\s*SameSite=(Lax|Strict)/i);
  expect(line).toMatch(/;\s*Path=\/(;|$)/i);
  const added = sessionsOf(email).filter((token) => !before.includes(token));
  expect(added, 'one new session of that user is stored').toHaveLength(1);
  expect(decodeURIComponent(sessionCookie(answer)), 'the cookie is for that session').toContain(
    added[0],
  );
});

test('A3.9 wrong credentials are refused without saying which part was wrong @T-3.2', async () => {
  const { email } = await newUser();
  const before = sessionsOf(email);

  const wrongPassword = await signInWith(email, 'password124');
  const unknownEmail = await signInWith(freshEmail());

  for (const answer of [wrongPassword, unknownEmail]) {
    expect(answer.status).toBe(401);
    expect(sessionLine(answer)).toBeUndefined();
  }
  expect(sessionsOf(email)).toEqual(before);
  expect(message(unknownEmail.text)).toBe(message(wrongPassword.text));
});

test('A3.10 the session cookie identifies the user, also after a restart @T-3.2', async () => {
  test.slow(); // Two starts.
  const backend = await OwnBackend.create();
  const expectSession = async (cookie: string, email: string) => {
    const answer = await getSession(cookie, backend.url);
    expect(answer.status).toBe(200);
    const { user, session } = JSON.parse(answer.text) as { user: unknown; session: unknown };
    expect(user).toMatchObject({ name: ADA, email });
    expect(session).toBeTruthy();
  };
  try {
    backend.start(backend.settings());
    await backend.ready();
    const { email } = await newUser(backend.url);
    const cookie = sessionCookie(await signInWith(email, PASSWORD, { base: backend.url }));
    await expectSession(cookie, email);

    await backend.stop();
    expect(await answers(backend.port)).toBe(false);
    backend.start(backend.settings());
    await backend.ready();
    await expectSession(cookie, email);

    expectNoSession(await getSession(undefined, backend.url));
  } finally {
    await backend.remove();
  }
});

test('A3.11 a valid session opens private routes @T-3.2', async () => {
  const { email, cookie } = await newUser();

  const me = await get('/api/me', { cookie });

  expect(me.status).toBe(200);
  expect(JSON.parse(me.text)).toMatchObject({ name: ADA, email });
  expect(me.text).not.toMatch(/password|hash/i);
  expect((await get('/api/me')).status).toBe(401);
});

test('A3.12 signing out ends the session @T-3.2', async () => {
  const { cookie } = await newUser();
  expect((await get('/api/me', { cookie })).status).toBe(200);

  const out = await post('/api/auth/sign-out', { cookie });

  expect(out.status).toBe(200);
  expect(sessionLine(out), 'the cookie is cleared').toMatch(
    /^[^=]+=;.*(Max-Age=0|Expires=.*1970)/i,
  );
  expectNoSession(await getSession(cookie));
  expect((await get('/api/me', { cookie })).status).toBe(401);
});

test('A3.13 deleting a session in the database signs the user out @T-3.2', async () => {
  const { email, cookie } = await newUser();
  expect((await get('/api/me', { cookie })).status).toBe(200);

  deleteSessionsOf(email);

  expectNoSession(await getSession(cookie));
  expect((await get('/api/me', { cookie })).status).toBe(401);
  expect(namesOf(email)).toEqual([ADA]);
  expect((await signInWith(email)).status).toBe(200);
});

test('A3.14 requests from an untrusted origin are refused @T-3.2', async () => {
  const evil = { origin: 'http://evil.example' };
  const { email: known } = await newUser();
  const before = sessionsOf(known);
  const email = freshEmail();
  const details = { name: ADA, email, password: PASSWORD };

  for (const answer of [await signUp(details, evil), await signInWith(known, PASSWORD, evil)]) {
    expectRefused(answer);
    expect(message(answer.text)).toMatch(/origin/i);
    expect(sessionLine(answer)).toBeUndefined();
  }
  expect(namesOf(email)).toEqual([]);
  expect(sessionsOf(known)).toEqual(before);

  expect((await signUp(details)).status).toBe(200);
  expect((await signInWith(known)).status).toBe(200);
  // No Origin and no cookies, like plain curl.
  const curl = { ...details, email: freshEmail() };
  expect((await signUp(curl, { origin: null })).status).toBe(200);
});

test('A3.16 the API refuses a sign-up without the confirmation of the age @T-B.11', async () => {
  const email = freshEmail();
  const details = { name: ADA, email, password: PASSWORD };
  // `undefined` is left out of the request.
  for (const isAdult of [undefined, false, 'yes']) {
    const answer = await signUp({ ...details, isAdult });
    expectRefused(answer);
    expect(message(answer.text)).toMatch(/\b18\b|\bage\b|adult/i);
    expectNoInternals(answer.text);
    expect(sessionLine(answer)).toBeUndefined();
    expect(namesOf(email)).toEqual([]);
  }

  expect((await signUp({ ...details, isAdult: true })).status).toBe(200);
  expect(namesOf(email)).toEqual([ADA]);
  // Signing in does not ask for it.
  expect((await signInWith(email)).status).toBe(200);
});
