import { expect, test } from '@playwright/test';

import {
  currentSession,
  fillLogin,
  fillSignup,
  freshEmail,
  openLogin,
  registerUser,
  SESSION_COOKIE,
} from '../support/auth.ts';
import { API_URL, WEB_URL } from '../support/urls.ts';

test('sign up, sign out and sign in again: the full auth journey', async ({ page }) => {
  const email = freshEmail();

  await test.step('a signed-out visitor is sent to sign-in', async () => {
    await page.goto('/');
    await expect(page).toHaveURL('/login');
    await expect(page.getByRole('heading', { name: 'Sign in to your account' })).toBeVisible();
  });

  await test.step('sign-up lands on the home page with a session', async () => {
    await page.getByRole('link', { name: 'Create one' }).click();
    await expect(page).toHaveURL('/signup');
    await expect(page.getByRole('button', { name: 'Create account' })).toBeEnabled();
    await fillSignup(page, { email });
    await page.getByRole('button', { name: 'Create account' }).click();

    await expect(page).toHaveURL('/');
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
    await page.reload();
    await expect(page).toHaveURL('/');
  });

  const cookies = await page.context().cookies(WEB_URL);
  const session = cookies.find((cookie) => cookie.name === SESSION_COOKIE);
  expect(session?.httpOnly).toBe(true);

  await test.step('sign-out lands on sign-in and the backend drops the session', async () => {
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL('/login');

    // The old cookie, replayed straight to the backend, no longer opens a session.
    const replay = await page.request.get(`${API_URL}/api/me`, {
      headers: { Cookie: `${SESSION_COOKIE}=${session?.value ?? ''}` },
    });
    expect(replay.status()).toBe(401);
    expect(await currentSession(page)).toBeNull();
  });

  await test.step('the home page needs a session again', async () => {
    await page.goto('/');
    await expect(page).toHaveURL('/login');
  });

  await test.step('sign-in with the same account lands on the home page', async () => {
    await openLogin(page);
    await fillLogin(page, { email });
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(page).toHaveURL('/');
    await expect(page.getByRole('button', { name: 'Sign in' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  });
});

test('sign-in replaces the history entry: Back does not return to the form', async ({
  page,
  request,
}) => {
  const user = await registerUser(request);
  await openLogin(page);
  await fillLogin(page, user);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL('/');

  await page.goBack();

  await expect(page).not.toHaveURL('/login');
});
