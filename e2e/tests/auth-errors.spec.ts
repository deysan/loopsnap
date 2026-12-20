import { expect, test, type Page } from '@playwright/test';

import {
  currentSession,
  fillLogin,
  fillSignup,
  freshEmail,
  openLogin,
  openSignup,
  registerUser,
} from '../support/auth.ts';

const INVALID_CREDENTIALS = 'Invalid email or password. Please try again.';
const EMAIL_TAKEN = 'An account with this email already exists.';
const GENERIC = 'Something went wrong. Please try again.';

const SIGN_IN_REQUEST = '**/api/auth/sign-in/email';
const SIGN_UP_REQUEST = '**/api/auth/sign-up/email';

/** The form's own alert. Next.js's route announcer is an alert region too, outside the form. */
function formAlert(page: Page) {
  return page.locator('form').getByRole('alert');
}

async function expectAboveFirstField(page: Page) {
  const alertBox = await formAlert(page).boundingBox();
  const fieldBox = await page.locator('form').getByRole('textbox').first().boundingBox();
  expect(alertBox, 'the form alert is rendered').not.toBeNull();
  expect(fieldBox, 'the first field is rendered').not.toBeNull();
  if (!alertBox || !fieldBox) return;
  expect(alertBox.y + alertBox.height, 'the alert ends above the first field').toBeLessThanOrEqual(
    fieldBox.y,
  );
}

/** Holds each matching request for `ms` before it goes on, and counts them. */
async function slowDown(page: Page, url: string, ms: number) {
  const seen = { count: 0 };
  await page.route(url, async (route) => {
    seen.count += 1;
    await new Promise((resolve) => setTimeout(resolve, ms));
    await route.continue();
  });
  return seen;
}

test.describe('sign-in errors', () => {
  test('wrong password: one message above the form, email kept, focus kept, then success', async ({
    page,
    request,
  }) => {
    const user = await registerUser(request);
    await openLogin(page);
    await fillLogin(page, { email: user.email, password: 'wrongpass1' });
    const signIn = page.getByRole('button', { name: 'Sign in' });
    await signIn.click();

    const alert = formAlert(page);
    await expect(alert).toHaveText(INVALID_CREDENTIALS);
    await expect(page).toHaveURL('/login');
    await expect(page.getByLabel('Email')).toHaveValue(user.email);
    // The message sits at the top of the form, above the first field, and marks no field invalid.
    await expect(page.getByLabel('Email')).toHaveAttribute('aria-invalid', 'false');
    await expectAboveFirstField(page);
    await expect(signIn).toBeFocused();

    await page.getByLabel('Password').fill(user.password);
    await signIn.click();
    await expect(page).toHaveURL('/');
  });

  test('an unknown email gets the same message as a wrong password', async ({ page }) => {
    await openLogin(page);
    await fillLogin(page, { email: freshEmail(), password: 'anything8' });
    await page.getByRole('button', { name: 'Sign in' }).click();

    await expect(formAlert(page)).toHaveText(INVALID_CREDENTIALS);
    await expect(page).toHaveURL('/login');
  });

  test('an invalid email moves focus to the Email field and sends nothing', async ({ page }) => {
    let requests = 0;
    page.on('request', (req) => {
      if (req.url().includes('/api/auth/')) requests += 1;
    });
    await openLogin(page);
    await fillLogin(page, { email: 'not-an-email', password: 'password123' });
    await page.getByLabel('Password').press('Enter');

    await expect(page.getByLabel('Email')).toBeFocused();
    await expect(page.getByLabel('Email')).toHaveAttribute('aria-invalid', 'true');
    expect(requests).toBe(0);
  });

  test('while the request runs the button is busy and a second submit sends nothing', async ({
    page,
    request,
  }) => {
    const user = await registerUser(request);
    const seen = await slowDown(page, SIGN_IN_REQUEST, 1_500);
    await openLogin(page);
    await fillLogin(page, { email: user.email, password: 'wrongpass1' });
    await page.getByRole('button', { name: 'Sign in' }).click();

    const busy = page.getByRole('button', { name: 'Signing in…' });
    await expect(busy).toBeDisabled();
    await expect(page.getByLabel('Password')).toBeDisabled();
    await busy.click({ force: true });
    await page.keyboard.press('Enter');

    await expect(formAlert(page)).toHaveText(INVALID_CREDENTIALS);
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled();
    expect(seen.count).toBe(1);
  });
});

test.describe('sign-up errors', () => {
  test('a taken email shows a message, creates nothing and signs nobody in', async ({
    page,
    request,
  }) => {
    const existing = await registerUser(request);
    await openSignup(page);
    await fillSignup(page, { email: existing.email, password: 'another123' });
    await page.getByRole('button', { name: 'Create account' }).click();

    await expect(formAlert(page)).toHaveText(EMAIL_TAKEN);
    await expectAboveFirstField(page);
    await expect(page).toHaveURL('/signup');
    expect(await currentSession(page)).toBeNull();
  });

  test('a slow sign-up creates one account however often the user submits', async ({ page }) => {
    const email = freshEmail();
    const seen = await slowDown(page, SIGN_UP_REQUEST, 1_500);
    await openSignup(page);
    await fillSignup(page, { email });
    await page.getByRole('button', { name: 'Create account' }).click();

    const busy = page.getByRole('button', { name: 'Creating account…' });
    await expect(busy).toBeDisabled();
    await busy.click({ force: true });
    await page.keyboard.press('Enter');

    await expect(page).toHaveURL('/');
    expect(seen.count).toBe(1);
  });
});

test.describe('server failures', () => {
  for (const { path, button, request: url, fill } of [
    {
      path: 'login',
      button: 'Sign in',
      request: SIGN_IN_REQUEST,
      fill: (page: Page) => fillLogin(page, { email: freshEmail() }),
    },
    {
      path: 'signup',
      button: 'Create account',
      request: SIGN_UP_REQUEST,
      fill: (page: Page) => fillSignup(page, { email: freshEmail() }),
    },
  ]) {
    test(`/${path}: a bad gateway or a dropped connection shows the generic message`, async ({
      page,
    }) => {
      await page.route(url, (route) => route.fulfill({ status: 502, body: 'Bad Gateway' }), {
        times: 1,
      });
      await page.route(url, (route) => route.abort('connectionrefused'), { times: 1 });
      await page.goto(`/${path}`);
      const submit = page.getByRole('button', { name: button });
      await expect(submit).toBeEnabled();
      await fill(page);

      for (let attempt = 0; attempt < 2; attempt += 1) {
        await submit.click();
        await expect(formAlert(page)).toHaveText(GENERIC);
        await expectAboveFirstField(page);
        await expect(page).toHaveURL(`/${path}`);
        await expect(submit).toBeEnabled();
        await expect(submit).toBeFocused();
      }
      await expect(page.locator('body')).not.toContainText('Bad Gateway');
    });
  }
});
