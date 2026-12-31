import {
  expect,
  request as requests,
  type APIRequestContext,
  type APIResponse,
} from '@playwright/test';

import { freshEmail, PASSWORD, SESSION_COOKIE } from '../../support/auth.ts';
import { API_URL, WEB_URL } from '../../support/urls.ts';
import { ADULT } from './sign-up.ts';

// The auth endpoints as a developer uses them: plain requests to the backend, with the cookies and
// headers written out. Nothing is remembered between two requests.

type Send = {
  data?: Record<string, unknown>;
  cookie?: string;
  /** The `Origin` header; null sends none. By default the web app's address. */
  origin?: string | null;
  base?: string;
};

async function once<T>(use: (client: APIRequestContext) => Promise<T>): Promise<T> {
  const client = await requests.newContext();
  try {
    return await use(client);
  } finally {
    await client.dispose();
  }
}

/** What is left of an answer once its connection is gone. */
export type Answer = { status: number; text: string; setCookies: string[] };

const read = async (response: APIResponse): Promise<Answer> => ({
  status: response.status(),
  text: await response.text(),
  setCookies: response
    .headersArray()
    .filter(({ name }) => name.toLowerCase() === 'set-cookie')
    .map(({ value }) => value),
});

export const get = (path: string, { cookie, base = API_URL }: Send = {}): Promise<Answer> =>
  once(async (client) =>
    read(await client.get(`${base}${path}`, { headers: cookie ? { Cookie: cookie } : {} })),
  );

export const post = (
  path: string,
  { data = {}, cookie, origin = WEB_URL, base = API_URL }: Send = {},
): Promise<Answer> =>
  once(async (client) =>
    read(
      await client.post(`${base}${path}`, {
        data,
        headers: { ...(origin && { Origin: origin }), ...(cookie && { Cookie: cookie }) },
      }),
    ),
  );

/** Says that the user is 18 or older, unless `data` says something else. */
export const signUp = (data: Record<string, unknown>, send: Send = {}): Promise<Answer> =>
  post('/api/auth/sign-up/email', { ...send, data: { ...ADULT, ...data } });
export const signInWith = (email: string, password = PASSWORD, send: Send = {}): Promise<Answer> =>
  post('/api/auth/sign-in/email', { ...send, data: { email, password } });
export const getSession = (cookie?: string, base?: string): Promise<Answer> =>
  get('/api/auth/get-session', { cookie, base });

/** The line that sets (or clears) the session cookie. */
export const sessionLine = ({ setCookies }: Answer): string | undefined =>
  setCookies.find((line) => line.startsWith(`${SESSION_COOKIE}=`));

/** Every cookie of an answer with a session, as a browser would send them back. */
export function sessionCookie(answer: Answer): string {
  expect(sessionLine(answer), 'the answer sets a session cookie').toMatch(/^[^=]+=[^;]+/);
  return answer.setCookies.map((line) => line.split(';')[0]).join('; ');
}

/** Signs up a fresh user. */
export async function newUser(base?: string): Promise<{ email: string; cookie: string }> {
  const email = freshEmail();
  const answer = await signUp({ name: 'Ada Lovelace', email, password: PASSWORD }, { base });
  expect(answer.status).toBe(200);
  return { email, cookie: sessionCookie(answer) };
}

/** An error of the request, not of the server. */
export function expectRefused({ status }: Answer): void {
  expect(status).toBeGreaterThanOrEqual(400);
  expect(status).toBeLessThan(500);
}

/** "No session": an empty result or 401, and no user. */
export function expectNoSession({ status, text }: Answer): void {
  expect([200, 401]).toContain(status);
  if (status === 200) expect(['', 'null', '{}']).toContain(text);
  expect(text).not.toContain('@example.com');
}

/** No stack trace, file path or name of a framework. */
export function expectNoInternals(text: string): void {
  expect(text).not.toMatch(/"stack"|node_modules|\.(ts|js)\b|\bat \S+ \(|nestjs|express/i);
}
