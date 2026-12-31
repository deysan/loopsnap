// Code inside evaluate() runs in the browser, so this file needs the DOM types.
/// <reference lib="dom" />

import { expect, type Locator, type Page } from '@playwright/test';

import {
  currentSession,
  freshEmail,
  openLogin,
  openSignup,
  PASSWORD,
  SESSION_COOKIE,
} from '../support/auth.ts';
import { API_URL, WEB_URL } from '../support/urls.ts';
import {
  createAccount,
  ERRORS,
  expectAtTopOfForm,
  expectFieldError,
  expectNoCrash,
  field,
  fill,
  formMessage,
  LOGIN_FIELDS,
  signIn,
  SIGNUP_FIELDS,
  signupValues,
} from './helpers/auth-forms.ts';
import { namesOf } from './helpers/database.ts';
import { get, signInWith } from './helpers/http.ts';
import { registerUser } from './helpers/sign-up.ts';
import { test } from './helpers/test.ts';

// Acceptance scenarios of Epic 4, one test per scenario in epic-4.md: a user in a browser on the web
// app, with the backend and the database running.

const INVALID =
  /(invalid|wrong|incorrect).*(email|password)|(email|password).*(invalid|wrong|incorrect)/i;
const TAKEN = /already exists/i;
const FAILED = /something went wrong/i;

const signOut = (page: Page): Locator => page.getByRole('button', { name: 'Sign out' });
/** The submit buttons, also while they say that they are busy. */
const signInOrBusy = (page: Page): Locator => page.getByRole('button', { name: /^sign(ing)? in/i });
const createOrBusy = (page: Page): Locator =>
  page.getByRole('button', { name: /^creat(e|ing) account/i });

async function submitLogin(page: Page, email: string, password = PASSWORD): Promise<void> {
  await fill(page, { Email: email, Password: password });
  await signIn(page).click();
}

async function signInAs(page: Page, email: string): Promise<void> {
  await openLogin(page);
  await submitLogin(page, email);
  await expect(page).toHaveURL('/');
}

async function expectLoginPage(page: Page): Promise<void> {
  await expect(page).toHaveURL('/login');
  await expect(page.getByRole('heading', { name: 'Sign in to your account' })).toBeVisible();
  await expect(signIn(page)).toBeVisible();
}

const sessionCookieOf = async (page: Page) =>
  (await page.context().cookies(WEB_URL)).find(({ name }) => name === SESSION_COOKIE);

test('A4.1 the browser talks only to the web app @T-4.1', async ({ page, request }) => {
  const hosts = new Set<string>();
  page.on('request', (sent) => {
    if (sent.url().startsWith('http')) hosts.add(new URL(sent.url()).origin);
  });
  const errors: string[] = [];
  page.on('console', (line) => {
    if (/CORS|cross-origin/i.test(line.text())) errors.push(line.text());
  });

  await openSignup(page);
  await fill(page, signupValues(freshEmail()));
  await createAccount(page).click();
  await expect(page).toHaveURL('/');
  await expect(signOut(page)).toBeVisible();

  expect([...hosts]).toEqual([WEB_URL]);
  expect(errors).toEqual([]);
  // `request` has no cookies: it is not the browser of this test.
  const health = await request.get('/api/health', { maxRedirects: 0 });
  expect(health.status()).toBe(200);
  expect(await health.json()).toEqual(await (await request.get(`${API_URL}/api/health`)).json());
});

test('A4.2 signing up in the browser creates an account @T-4.1', async ({ page }) => {
  const email = freshEmail();
  await openSignup(page);
  await fill(page, signupValues(email));
  await createAccount(page).click();

  await expect(page).toHaveURL('/');
  await expectNoCrash(page);
  expect((await signInWith(email)).status).toBe(200);
});

test('A4.3 signing in in the browser starts a session @T-4.1', async ({ page, request }) => {
  const { email } = await registerUser(request);
  await signInAs(page, email);

  await expectNoCrash(page);
  const cookie = await sessionCookieOf(page);
  expect(cookie?.value).toBeTruthy();
  const visible = await page.evaluate(() => document.cookie);
  expect(visible).not.toContain(SESSION_COOKIE);
});

test('A4.4 focus goes to the first invalid field after a validation error @T-4.1', async ({
  page,
}) => {
  const submits: ((button: Locator) => Promise<void>)[] = [
    (button) => button.click(),
    () => page.keyboard.press('Enter'), // in the field that was filled last
  ];
  for (const submit of submits) {
    await openSignup(page);
    await fill(page, signupValues('not-an-email', '1234567'));
    await submit(createAccount(page));
    await expectFieldError(page, 'Email', ERRORS.email);
    await expect(field(page, 'Email')).toBeFocused();

    await openLogin(page);
    await fill(page, { Email: 'not-an-email', Password: PASSWORD });
    await submit(signIn(page));
    await expectFieldError(page, 'Email', ERRORS.email);
    await expect(field(page, 'Email')).toBeFocused();

    await openLogin(page);
    await fill(page, { Email: freshEmail(), Password: 'short' });
    await submit(signIn(page));
    await expectFieldError(page, 'Password', ERRORS.password);
    await expect(field(page, 'Password')).toBeFocused();
  }
});

test('A4.5 pages need a session @T-4.2', async ({ page, request }) => {
  for (const path of ['/', '/settings', '/some/unknown/page']) {
    // The first answer is already the way to the sign-in page, so nothing of the page is shown.
    const first = await request.get(path, { maxRedirects: 0 });
    expect([302, 303, 307, 308], `${path} answers with a redirect`).toContain(first.status());
    expect(new URL(first.headers().location ?? '', WEB_URL).pathname).toBe('/login');

    await page.goto(path);
    await expectLoginPage(page);
  }
});

test('A4.6 the sign-in and sign-up pages stay open without a session @T-4.2', async ({
  page,
  request,
}) => {
  for (const [path, button] of [
    ['/login', signIn(page)],
    ['/signup', createAccount(page)],
  ] as const) {
    const assets: { type: string; url: string; status: number }[] = [];
    page.on('response', (response) => {
      const type = response.request().resourceType();
      if (['stylesheet', 'font', 'image', 'script'].includes(type)) {
        assets.push({ type, url: response.url(), status: response.status() });
      }
    });
    const response = await page.goto(path);

    expect(response?.status()).toBe(200);
    expect(response?.request().redirectedFrom()).toBeNull();
    await expect(page).toHaveURL(path);
    await expect(button).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    expect(assets.filter(({ status }) => status >= 300 && status !== 304)).toEqual([]);
    const loaded = await page.evaluate(() => ({
      styles: [...document.styleSheets].length,
      fonts: [...document.fonts].filter(({ status }) => status === 'loaded').length,
      icon: document.querySelector<HTMLLinkElement>('link[rel~="icon"]')?.href,
    }));
    expect(loaded.styles).toBeGreaterThan(0);
    expect(loaded.fonts).toBeGreaterThan(0);
    // The browser of a test asks for no icon by itself.
    const icon = await request.get(loaded.icon ?? '/favicon.ico', { maxRedirects: 0 });
    expect(icon.status()).toBe(200);
    expect(icon.headers()['content-type']).toMatch(/^image\//);
    page.removeAllListeners('response');
  }
});

test('A4.7 a signed-in user can open pages @T-4.2', async ({ page, request }) => {
  const { email } = await registerUser(request);
  await signInAs(page, email);

  await page.goto('/');
  await expect(signOut(page)).toBeVisible();
  await expect(page).toHaveURL('/');
  await page.reload();
  await expect(signOut(page)).toBeVisible();
  await expect(page).toHaveURL('/');
  const tab = await page.context().newPage();
  await tab.goto('/');
  await expect(signOut(tab)).toBeVisible();
  await expect(tab).toHaveURL('/');
});

test('A4.8 clearing the session cookie sends the user back to sign-in @T-4.2', async ({
  page,
  request,
}) => {
  const { email } = await registerUser(request);
  await signInAs(page, email);
  await expect(signOut(page)).toBeVisible();

  await page.context().clearCookies({ name: SESSION_COOKIE });
  await page.reload();
  await expectLoginPage(page);

  await signInAs(page, email);
  await page.goto('/');
  await expect(signOut(page)).toBeVisible();
  await expect(page).toHaveURL('/');
});

test('A4.9 a made-up cookie does not make the user signed in @T-4.2', async ({ page, request }) => {
  const { email } = await registerUser(request);
  await page
    .context()
    .addCookies([{ name: SESSION_COOKIE, value: `made-up-${Date.now()}`, url: WEB_URL }]);

  await page.goto('/');
  // The page may load. Today it does not: since the home page asks the backend who the user is, it
  // sends this visitor to /login. Either way it is finished when one of these buttons is there.
  await expect(signIn(page).or(signOut(page))).toBeVisible();

  expect(await currentSession(page)).toBeNull();
  await expect(page.locator('body')).not.toContainText(email);
  await expect(page.locator('body')).not.toContainText(/@example\.com|Ada Lovelace/);
});

test('A4.10 sign-up signs the user in and takes them home @T-4.3', async ({ page }) => {
  await openSignup(page);
  await fill(page, signupValues(freshEmail()));
  await createAccount(page).click();

  await expect(page).toHaveURL('/');
  await expect(signOut(page)).toBeVisible();
  await page.reload();
  await expect(signOut(page)).toBeVisible();
  await expect(page).toHaveURL('/');
});

test('A4.11 sign-in takes the user home @T-4.3', async ({ page, request }) => {
  const { email } = await registerUser(request);
  await openLogin(page);
  await submitLogin(page, email);

  await expect(page).toHaveURL('/');
  await expect(signOut(page)).toBeVisible();
  await expect(signIn(page)).toHaveCount(0);
  await expect(field(page, 'Password')).toHaveCount(0);
});

test('A4.12 wrong credentials show one message above the form @T-4.3', async ({
  page,
  request,
}) => {
  const { email } = await registerUser(request);
  const alert = formMessage(page, INVALID);
  await openLogin(page);
  await submitLogin(page, email, 'wrong-password');

  await expectAtTopOfForm(page, alert, LOGIN_FIELDS);
  await expect(alert).toHaveText(/try again/i);
  await expect(page).toHaveURL('/login');
  await expect(field(page, 'Email')).toHaveValue(email);
  const wrongPassword = await alert.innerText();

  // A fresh page, so that the message cannot be the one from before.
  await openLogin(page);
  await submitLogin(page, freshEmail(), 'anything');
  await expect(alert).toHaveText(wrongPassword);
  await expect(page).toHaveURL('/login');

  await submitLogin(page, email);
  await expect(page).toHaveURL('/');
});

test('A4.13 signing up with an email that is taken shows a message in the form @T-4.3', async ({
  page,
  request,
}) => {
  const { email } = await registerUser(request);
  await openSignup(page);
  await fill(page, { ...signupValues(email, 'another-password'), Name: 'Grace Hopper' });
  await createAccount(page).click();

  await expectAtTopOfForm(page, formMessage(page, TAKEN), SIGNUP_FIELDS);
  await expect(page).toHaveURL('/signup');
  expect(namesOf(email), 'there is one account, the first one').toEqual(['Ada Lovelace']);
  expect(await currentSession(page)).toBeNull();
});

test('A4.14 a server failure shows a general error, not a crash @T-4.3', async ({
  page,
  request,
}) => {
  // The other tests need the backend, so it is not stopped: the browser gets the answer that the web
  // app gives when it cannot reach the backend.
  const AUTH = '**/api/auth/sign-*/email';
  const { email } = await registerUser(request);
  for (const { open, fields, values, submit } of [
    {
      open: openLogin,
      fields: LOGIN_FIELDS,
      values: { Email: email, Password: PASSWORD },
      submit: signIn(page),
    },
    {
      open: openSignup,
      fields: SIGNUP_FIELDS,
      values: signupValues(freshEmail()),
      submit: createAccount(page),
    },
  ]) {
    await page.context().clearCookies();
    await open(page);
    const address = page.url();
    await page.route(AUTH, (route) =>
      route.fulfill({ status: 500, contentType: 'text/plain', body: 'Internal Server Error' }),
    );
    await fill(page, values);
    await submit.click();

    const alert = formMessage(page, FAILED);
    await expectAtTopOfForm(page, alert, fields);
    await expect(alert).toHaveText(/try again/i);
    expect(page.url()).toBe(address);
    await expect(page.locator('body')).not.toContainText(/internal server error|\bat \w+ \(/i);

    // The backend is back, and the same form works.
    await page.unroute(AUTH);
    await submit.click();
    await expect(page).toHaveURL('/');
  }
});

test('A4.15 the form shows that it is working while it waits @T-4.3', async ({ page }) => {
  const email = freshEmail();
  let sent = 0;
  let release = () => {};
  await page.route('**/api/auth/sign-*/email', async (route) => {
    sent += 1;
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    await route.continue();
  });
  const expectBusy = async (button: Locator, label: string) => {
    await expect(button).toBeDisabled();
    await expect(button, 'the button says that it is working').not.toHaveText(label);
    await button.click({ force: true });
    await field(page, 'Password')
      .press('Enter', { timeout: 500 })
      .catch(() => {});
    await page.keyboard.press('Enter');
    await expect(button).toBeDisabled();
    expect(sent, 'no second request').toBe(1);
  };

  await openSignup(page);
  await fill(page, signupValues(email));
  await createAccount(page).click();
  await expectBusy(createOrBusy(page), 'Create account');
  release();
  await expect(page).toHaveURL('/');
  expect(sent).toBe(1);
  expect(namesOf(email), 'one account').toHaveLength(1);

  await page.context().clearCookies();
  sent = 0;
  await openLogin(page);
  await submitLogin(page, email, 'wrong-password');
  await expectBusy(signInOrBusy(page), 'Sign in');
  release();
  await expect(formMessage(page, INVALID)).toBeVisible();
  expect(sent).toBe(1);
  await expect(signIn(page)).toBeEnabled();
  await page.unroute('**/api/auth/sign-*/email');
  await submitLogin(page, email);
  await expect(page).toHaveURL('/');
});

test('A4.16 focus after a failed submit @T-4.3', async ({ page, request }) => {
  const { email } = await registerUser(request);
  await openLogin(page);
  await fill(page, { Email: email, Password: 'wrong-password' });
  await page.keyboard.press('Enter');

  // An alert is announced by itself.
  const alert = formMessage(page, INVALID);
  await expect(alert).toBeVisible();
  const focused = page.locator(':focus');
  await expect(focused.and(signIn(page)).or(focused.and(alert))).toHaveCount(1);

  await fill(page, { Email: 'not-an-email', Password: 'short' });
  await page.keyboard.press('Enter');
  await expectFieldError(page, 'Email', ERRORS.email);
  await expect(field(page, 'Email')).toBeFocused();
});

test('A4.17 the user can sign out @T-4.3', async ({ page, request }) => {
  const { email } = await registerUser(request);
  await signInAs(page, email);
  const cookies = await page.context().cookies(WEB_URL);
  const cookie = cookies.map(({ name, value }) => `${name}=${value}`).join('; ');
  expect((await get('/api/me', { cookie })).status, 'the session works before').toBe(200);

  await signOut(page).click();
  await expectLoginPage(page);
  expect((await get('/api/me', { cookie })).status).toBe(401);
  await page.goto('/');
  await expectLoginPage(page);
});

test('A4.18 the full auth journey @T-4.3', async ({ page }) => {
  const email = freshEmail();
  await page.goto('/');
  await expectLoginPage(page);

  await page.getByRole('link', { name: 'Create one' }).click();
  await expect(page).toHaveURL('/signup');
  await expect(createAccount(page)).toBeEnabled();
  await fill(page, signupValues(email));
  await createAccount(page).click();
  await expect(page).toHaveURL('/');
  await signOut(page).click();
  await expectLoginPage(page);
  await page.goto('/');
  await expectLoginPage(page);

  await expect(signIn(page)).toBeEnabled();
  await submitLogin(page, email);
  await expect(page).toHaveURL('/');
  await expect(signOut(page)).toBeVisible();
});
