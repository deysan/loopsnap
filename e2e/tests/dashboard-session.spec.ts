import { expect, test } from '@playwright/test';

import { freshEmail, registerUser, SESSION_COOKIE } from '../support/auth.ts';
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
