import { request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { inspect } from 'node:util';

import type { INestApplication, LoggerService } from '@nestjs/common';
import type { App } from 'supertest/types.js';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
  vi,
} from 'vitest';

import { RDS_CA_FILE } from '../src/database/testing/rds-ca-file.js';
import { freshEmail, PASSWORD } from './support/auth.js';

// The real app in production mode: only there Better Auth limits sign-in attempts, 3 in 10 seconds. It looks
// at NODE_ENV when it is loaded, and only once. So nothing here may import the app before `beforeAll`, and
// the same app without the secret is tested in auth.http.test.ts.

const SECRET = 'made-up-proxy-secret-0123456789abcdef';
const PREVIOUS = 'made-up-previous-secret-0123456789abcdef';
const WRONG = 'made-up-wrong-secret-0123456789abcdefgh';
const ORIGIN = 'https://loopsnap.example';
const SECRET_HEADER = 'X-Loopsnap-Proxy-Secret';
const IP_HEADER = 'X-Loopsnap-Client-Ip';
const SIGN_IN = '/api/auth/sign-in/email';
const MINUTE = 60_000;

const PRODUCTION = {
  NODE_ENV: 'production',
  // The pool of the test database replaces the one with TLS.
  DATABASE_CA_FILE: RDS_CA_FILE,
  BETTER_AUTH_SECRET: 'made-up-auth-secret-0123456789abcdef',
  BETTER_AUTH_URL: 'https://api.loopsnap.example',
  UI_URL: ORIGIN,
  PROXY_SECRET: SECRET,
  PROXY_SECRET_PREVIOUS: PREVIOUS,
  // Made-up keys: nothing is sent.
  ANIMATION_PROVIDER: 'real',
  FAL_KEY: 'test-key-id:0123456789abcdef',
  OPENAI_API_KEY: 'sk-test-0123456789_abcdef',
};

type Headers = [name: string, value: string][];

let app: INestApplication<App>;
let port: number;
let clock = Date.now();
/** Everything that was logged, on every level, by Nest or straight to the console. */
const lines: unknown[][] = [];
const keep = (...line: unknown[]) => void lines.push(line);
const logger: LoggerService = {
  log: keep,
  error: keep,
  warn: keep,
  debug: keep,
  verbose: keep,
  fatal: keep,
};

beforeAll(async () => {
  for (const [name, value] of Object.entries(PRODUCTION)) vi.stubEnv(name, value);
  const { createApp } = await import('./support/app.js');
  app = await createApp(inject('databaseUrl'));
  await app.listen(0, '127.0.0.1');
  const server = app.getHttpServer() as unknown as { address(): AddressInfo };
  port = server.address().port;
  app.useLogger(logger);
});
afterAll(async () => {
  await app.close();
  vi.unstubAllEnvs();
});

beforeEach(() => {
  // A limit lasts 10 seconds, so each test starts with new ones.
  clock += MINUTE;
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: clock });
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, level).mockImplementation(keep);
  }
  lines.length = 0;
});
afterEach(() => {
  // Ends an open minute, so that no count reaches the next test.
  vi.advanceTimersByTime(MINUTE);
  clock = Date.now();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** With raw headers: only so one of them can be sent twice. */
function send(headers: Headers, path = SIGN_IN, body: object | null = wrongPassword()) {
  return new Promise<{ status: number; head: string; text: string }>((done, fail) => {
    const all = [
      ...['Host', 'api.loopsnap.example', 'Origin', ORIGIN, 'Connection', 'close'],
      ...(body ? ['Content-Type', 'application/json', 'Transfer-Encoding', 'chunked'] : []),
      ...headers.flat(),
    ];
    const method = body ? 'POST' : 'GET';
    httpRequest({ host: '127.0.0.1', port, path, method, headers: all }, (response) => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => (text += chunk));
      response.on('end', () =>
        done({ status: response.statusCode ?? 0, head: response.rawHeaders.join('\n'), text }),
      );
    })
      .on('error', fail)
      .end(body ? JSON.stringify(body) : undefined);
  });
}
const wrongPassword = () => ({ email: 'nobody@example.com', password: PASSWORD });

async function statuses(all: Headers[]): Promise<number[]> {
  const found: number[] = [];
  for (const headers of all) found.push((await send(headers)).status);
  return found;
}
const ip = (last: number) => `203.0.113.${last}`;
const from = (last: number, secret = SECRET): Headers => [
  [SECRET_HEADER, secret],
  [IP_HEADER, ip(last)],
];
const withIp = (value: string): Headers => [
  [SECRET_HEADER, SECRET],
  [IP_HEADER, value],
];
/** Four users, each with an IP of their own. Trusted, all may try. Not trusted, the fourth may not. */
const fourUsers = (headersOf: (last: number) => Headers) => statuses([1, 2, 3, 4].map(headersOf));
const TRUSTED = [401, 401, 401, 401];
const ONE_LIMIT = [401, 401, 401, 429];
const warnings = () => lines.flat().filter((text) => String(text).includes('/api/auth/*'));

describe('the client IP counts', () => {
  it('with the right secret: each user has a limit of their own', async () => {
    expect(await fourUsers((last) => from(last))).toEqual(TRUSTED);
    // The first has one attempt behind them.
    expect(await statuses([from(1), from(1), from(1), from(2)])).toEqual([401, 401, 429, 401]);
  });

  it('with the previous secret, and it is the same user with both', async () => {
    expect(await fourUsers((last) => from(last, PREVIOUS))).toEqual(TRUSTED);
    expect(await statuses([from(1), from(1, PREVIOUS), from(1)])).toEqual([401, 401, 429]);
  });

  it('for IPv6, with one limit for a whole /64', async () => {
    const home = ['2001:db8:1:1::1', '2001:db8:1:1::2', '2001:db8:1:1::3', '2001:db8:1:1::4'];
    const all = [...home, '2001:db8:1:2::1'].map(withIp);
    expect(await statuses(all)).toEqual([...ONE_LIMIT, 401]);
  });
});

describe('the client IP does not count, and the request goes on', () => {
  it.each<[string, (last: number) => Headers]>([
    ['a missing secret', (last) => [[IP_HEADER, ip(last)]]],
    ['an empty secret', (last) => from(last, '')],
    ['a wrong secret', (last) => from(last, WRONG)],
    ['a part of the secret', (last) => from(last, SECRET.slice(0, -1))],
    ['the secret twice', (last) => [[SECRET_HEADER, SECRET], ...from(last)]],
    ['both right secrets', (last) => [[SECRET_HEADER, PREVIOUS], ...from(last)]],
    ['a wrong and the right one', (last) => [[SECRET_HEADER, WRONG], ...from(last)]],
    ['the secret twice in one header', (last) => from(last, `${SECRET}, ${SECRET}`)],
    ['two IP headers', (last) => [...from(last), [IP_HEADER, ip(last + 100)]]],
    ['a list of IPs', (last) => withIp(`${ip(last)}, ${ip(99)}`)],
    ['an IP with a port', (last) => withIp(`${ip(last)}:80`)],
    ['no IP address', (last) => withIp(`user-${last}`)],
    ['no IP header', () => [[SECRET_HEADER, SECRET]]],
    [
      'only the IP headers of other proxies',
      (last) => [
        [SECRET_HEADER, SECRET],
        ['X-Forwarded-For', ip(last)],
        ['X-Real-IP', ip(last)],
      ],
    ],
  ])('with %s', async (_name, headersOf) => {
    expect(await fourUsers(headersOf)).toEqual(ONE_LIMIT);
  });

  it('ten forged IPs share one limit, and do not use up the one of a real user', async () => {
    const forged = Array.from({ length: 10 }, (_, i): Headers => [[IP_HEADER, ip(i + 1)]]);
    expect(await statuses(forged)).toEqual([401, 401, 401, ...Array<number>(7).fill(429)]);
    // The same IP that was forged first.
    expect(await statuses([from(1)])).toEqual([401]);
  });
});

it('signs up and in with the right secret, and keeps the IP of the user with the session', async () => {
  const email = freshEmail();
  const account = { name: 'Ada Lovelace', email, password: PASSWORD, isAdult: true };
  expect((await send(from(20), '/api/auth/sign-up/email', account)).status).toBe(200);

  const signedIn = await send(from(21), SIGN_IN, { email, password: PASSWORD });
  expect(signedIn.status).toBe(200);
  const cookie = /__Secure-better-auth\.session_token=[^;]+/.exec(signedIn.head)?.[0] ?? '';
  const session = await send([['Cookie', cookie]], '/api/auth/get-session', null);
  expect(JSON.parse(session.text)).toMatchObject({ session: { ipAddress: ip(21) } });
});

it('GET /api/live answers without the secret, and is not counted', async () => {
  for (const headers of [[], from(1, WRONG)] as Headers[]) {
    const { status, text } = await send(headers, '/api/live', null);
    expect([status, text]).toEqual([200, '{"status":"ok"}']);
  }
  vi.advanceTimersByTime(MINUTE);
  expect(warnings()).toEqual([]);
});

it('no answer and no log line has the secret or the IP', async () => {
  const requests: [string, object | null][] = [
    [SIGN_IN, wrongPassword()],
    ['/api/auth/sign-up/email', {}],
    ['/api/auth/get-session', null],
    ['/api/auth/does-not-exist', null],
    ['/api/me', null],
    ['/api/health', null],
    ['/api/does-not-exist', null],
    ['/api/trpc/posts.findAll', null],
    ['/api/upload/image', {}],
  ];
  const answers: string[] = [];
  for (const secret of [SECRET, PREVIOUS, WRONG]) {
    for (const [path, body] of requests) {
      const { head, text } = await send(from(77, secret), path, body);
      answers.push(head, text);
    }
  }
  vi.advanceTimersByTime(MINUTE);

  // So something was logged, and the spies work.
  expect(warnings()).toHaveLength(1);
  const everything = inspect([answers, lines], {
    depth: null,
    maxArrayLength: null,
    maxStringLength: null,
  });
  for (const value of [SECRET, PREVIOUS, WRONG, ip(77)]) expect(everything).not.toContain(value);
  expect(answers.join('\n').toLowerCase()).not.toContain('x-loopsnap');
});

describe('the warning', () => {
  it('comes once a minute, with the number and the reasons', async () => {
    const untrusted: Headers[] = [
      ...Array<Headers>(97).fill([]),
      from(1, WRONG),
      [[SECRET_HEADER, SECRET], ...from(1)],
      [[SECRET_HEADER, SECRET]],
    ];
    for (const headers of untrusted) await send(headers, '/api/auth/ok', null);
    expect(warnings()).toEqual([]);

    vi.advanceTimersByTime(MINUTE);
    expect(warnings()).toHaveLength(1);
    expect(warnings()[0]).toMatch(/^100 requests to \/api\/auth\/\* /);
    expect(warnings()[0]).toContain(
      ': 97 without the secret, 1 with a wrong secret, 1 with the secret sent more than once, ' +
        '1 with the right secret, but without a usable IP.',
    );

    await send([]);
    vi.advanceTimersByTime(MINUTE);
    expect(warnings()).toHaveLength(2);
    expect(warnings()[1]).toMatch(/^1 requests .*: 1 without the secret\./);

    vi.advanceTimersByTime(MINUTE);
    expect(warnings()).toHaveLength(2);
  });

  it('does not come for trusted requests, or for other paths', async () => {
    await send(from(1));
    await send([], '/api/me', null);
    await send([], '/api/authors', null);
    vi.advanceTimersByTime(MINUTE);
    expect(warnings()).toEqual([]);
  });
});
