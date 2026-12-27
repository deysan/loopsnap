import { expect, type APIResponse } from '@playwright/test';

import { API_URL } from '../support/urls.ts';
import { answers, DatabaseDoor, OwnBackend } from './helpers/backend.ts';
import { expectNoInternals } from './helpers/http.ts';
import { test } from './helpers/test.ts';

// Acceptance scenarios of Epic 2 that need a running backend, one test per scenario in epic-2.md.
// The others are listed in checked-elsewhere.md. "The developer" works with plain HTTP requests, to
// the backend itself and not through the web app.

const health = `${API_URL}/api/health`;

async function expectJson(response: APIResponse, status: number): Promise<string> {
  expect(response.status()).toBe(status);
  expect(response.headers()['content-type']).toMatch(/^application\/json/);
  const text = await response.text();
  expect(() => JSON.parse(text) as unknown).not.toThrow();
  return text;
}

test('A2.4 the backend reports that it is up @T-2.2', async ({ request }) => {
  const text = await expectJson(await request.get(health), 200);

  expect(text).toMatch(/\b(ok|up|healthy)\b/i);
});

test('A2.5 the API lives under /api and unknown routes get a clean 404 @T-2.2', async ({
  request,
}) => {
  const unknown = await expectJson(await request.get(`${API_URL}/api/does-not-exist`), 404);
  expect(unknown.length, 'the error is short').toBeLessThan(300);
  expectNoInternals(unknown);

  expect((await request.get(`${API_URL}/health`)).status()).toBe(404);
  expect((await request.get(health)).status()).toBe(200);
});

test('A2.6 the backend refuses to start with a missing or broken setting @T-2.2', async ({
  request,
}) => {
  test.slow(); // Three starts.
  const backend = await OwnBackend.create();
  try {
    const good = backend.settings();
    const missing = Object.fromEntries(
      Object.entries(good).filter(([name]) => name !== 'DATABASE_URL'),
    );
    for (const [settings, problem] of [
      [missing, /DATABASE_URL.*(required|missing|must)/i],
      [{ ...good, DATABASE_URL: 'not-a-url' }, /DATABASE_URL.*(invalid|must)/i],
    ] as const) {
      backend.start(settings);
      expect(await backend.ended(), 'it ends with an error').toBeGreaterThan(0);
      expect(await answers(backend.port), 'nothing listens on its port').toBe(false);
      const lines = backend.output.split('\n');
      expect(
        lines.filter((line) => problem.test(line)),
        `one line names the setting and the problem:\n${backend.output}`,
      ).not.toHaveLength(0);
      for (const value of Object.values(missing)) expect(backend.output).not.toContain(value);
    }

    backend.start(good);
    await backend.ready();
    expect((await request.get(`${backend.url}/api/health`)).status()).toBe(200);
  } finally {
    await backend.remove();
  }
});

test('A2.7 the health check notices when the database is down @T-2.3', async ({ request }) => {
  test.slow(); // A start, and the time until the backend notices.
  // The other tests need the database, so it is not stopped: only this backend loses it.
  const door = new DatabaseDoor();
  await door.open();
  const backend = await OwnBackend.create();
  const ask = () => request.get(`${backend.url}/api/health`, { timeout: 5_000 });
  try {
    backend.start(backend.settings({ DATABASE_URL: door.url }));
    await backend.ready();
    expect(await expectJson(await ask(), 200)).toMatch(/database.*(up|ok)/i);

    await door.close();
    // `ask` itself fails when an answer takes longer than a few seconds.
    await expect.poll(async () => (await ask()).status(), { timeout: 5_000 }).toBe(503);
    const down = await expectJson(await ask(), 503);
    expect(down).toMatch(/database.*(down|unreachable|not reachable|error)/i);
    const { password } = new URL(door.url);
    expect(down).not.toContain('postgresql://');
    expect(down).not.toContain(password);
    expect(backend.isRunning, 'the backend does not crash').toBe(true);

    await door.open();
    await expect.poll(async () => (await ask()).status(), { timeout: 10_000 }).toBe(200);
    expect(backend.isRunning, 'it was not restarted').toBe(true);
  } finally {
    await backend.remove();
    await door.close();
  }
});
