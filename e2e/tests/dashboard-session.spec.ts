import { expect, test } from '@playwright/test';

import { fillLogin, freshEmail, registerUser, SESSION_COOKIE } from '../support/auth.ts';
import { WEB_URL } from '../support/urls.ts';

// The proxy only checks that a session cookie exists; the dashboard asks the backend whether it is
// valid. These tests cover the second check, which the acceptance scenarios do not reach.

test('a session cookie the backend does not accept is sent to the sign-in page', async ({
  page,
  context,
}) => {
  await context.addCookies([{ name: SESSION_COOKIE, value: 'made-up.token', url: WEB_URL }]);

  await page.goto('/');

  await expect(page).toHaveURL('/login');
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
});

test('the dashboard HTML already holds the signed-in user', async ({ page }) => {
  const email = freshEmail();
  await registerUser(page.request, email);

  const response = await page.request.get('/');

  expect(response.status()).toBe(200);
  const html = await response.text();
  expect(html).toContain(email);
  expect(html).toContain('Suggestions for you');
});

// Calls made together travel as one request, whose path lists them all.
const FEED = /\/api\/trpc\/[^?]*\bposts\.findAll\b/;

test('a session that ends while the page is open leads to the sign-in page', async ({ page }) => {
  await registerUser(page.request);
  // The page has rendered with a valid session; it ends just before the feed's request goes out.
  await page.route(FEED, async (route) => {
    const signOut = await page.request.post('/api/auth/sign-out', {
      data: {},
      headers: { Origin: WEB_URL },
    });
    expect(signOut.ok()).toBe(true);
    await route.continue();
  });

  await page.goto('/');

  await expect(page).toHaveURL('/login');
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
});

test('the browser extends the session when the backend says it is due', async ({ page }) => {
  await registerUser(page.request);
  // A real session is due after a day; the backend's answer is changed to say so now.
  await page.route('**/api/auth/get-session', async (route) => {
    if (route.request().method() !== 'GET') return route.continue();
    const response = await route.fetch();
    const body = (await response.json()) as object;
    return route.fulfill({ response, json: { ...body, needsRefresh: true } });
  });
  const extension = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/auth/get-session') && response.request().method() === 'POST',
  );

  await page.goto('/');

  expect((await extension).status()).toBe(200);
});

test('the next user of the tab does not see the feed the last user loaded', async ({ page }) => {
  const next = await registerUser(page.request);
  await registerUser(page.request);
  await page.goto('/');
  const loading = page.getByRole('main').getByRole('status').filter({ hasText: 'posts' });
  await expect(page.getByRole('main')).toBeVisible();
  await expect(loading).toHaveCount(0);

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/login');
  // The feed's answer is held back, so anything shown before it would come from the old cache.
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(FEED, async (route) => {
    await held;
    await route.continue();
  });
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled();
  await fillLogin(page, next);
  await page.getByRole('button', { name: 'Sign in' }).click();

  await expect(page).toHaveURL('/');
  await expect(loading).toBeVisible();
  await expect(page.getByRole('main').getByRole('article')).toHaveCount(0);
  release();
  await expect(loading).toHaveCount(0);
});
