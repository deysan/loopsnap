// Code inside evaluate() runs in the browser, so this file needs the DOM types.
/// <reference lib="dom" />

import { expect, type Page } from '@playwright/test';

import { currentSession, freshEmail, openLogin, openSignup, PASSWORD } from '../support/auth.ts';
import {
  createAccount,
  ERRORS,
  expectFieldError,
  expectNoCrash,
  expectNoFieldError,
  expectOnlyErrors,
  field,
  fill,
  fillFields,
  LOGIN_FIELDS,
  recordSubmits,
  signIn,
  SIGNUP_FIELDS,
  signupValues,
  tabTo,
  type FieldLabel,
} from './helpers/auth-forms.ts';
import { adultAtSignup, tabPastAdult } from './helpers/sign-up.ts';
import { test } from './helpers/test.ts';

// Acceptance scenarios of Epic 1, one test per scenario in epic-1.md. They were written when the
// forms had no backend; since Epic 4 a valid form signs up or signs in for real.

const DESKTOP = { width: 1280, height: 800 };
const PHONE = { width: 375, height: 667 };

const ALL_EMPTY = {
  Name: ERRORS.name,
  Email: ERRORS.email,
  Password: ERRORS.password,
  'Confirm Password': ERRORS.confirmMissing,
};

const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });

/** The card's title is a plain text: the only one with these words besides the button. */
const cardTitle = (page: Page, title: string) =>
  page.getByText(title, { exact: true }).and(page.locator(':not(button)'));

/** Clicks the button and makes sure that the form was not sent. */
async function submitRefused(
  page: Page,
  submit: (page: Page) => ReturnType<typeof signIn>,
  check: () => Promise<void>,
): Promise<void> {
  const address = page.url();
  const submits = recordSubmits(page);
  await submit(page).click();
  await check();
  // From the second submit on, the error is there before the click. The focus is not: it moves from
  // the button to the first wrong field only when this submit has been refused.
  await expect(page.locator(':focus')).toHaveAttribute('aria-invalid', 'true');
  expect(submits, 'the form is not submitted').toHaveLength(0);
  expect(page.url()).toBe(address);
}

/** Submits a valid form: it is sent, no field shows an error and the page does not crash. */
async function expectAccepted(
  page: Page,
  fields: readonly FieldLabel[],
  submit: () => Promise<void>,
): Promise<void> {
  const answer = page.waitForResponse((response) =>
    /\/api\/auth\/sign-(in|up)\//.test(response.url()),
  );
  await submit();
  await (await answer).finished();
  // Either the user is in, or the form is usable again.
  const form = field(page, 'Email');
  await expect(async () => {
    const left = new URL(page.url()).pathname === '/';
    expect(left || (await form.isEnabled({ timeout: 500 }))).toBe(true);
  }).toPass();
  if (new URL(page.url()).pathname !== '/') {
    for (const label of fields) await expectNoFieldError(page, label);
  }
  await expectNoCrash(page);
}

/** The checkbox is announced as wrong, with a message that says what is missing. */
async function expectAdultError(page: Page): Promise<void> {
  await expect(adultAtSignup(page)).toHaveAttribute('aria-invalid', 'true');
  await expect(adultAtSignup(page)).toHaveAccessibleDescription(/\b18\b|confirm/i);
}

test('A1.1 sign-up page shows the account creation form @T-1.3', async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  await openSignup(page);

  const title = heading(page, 'Create your account');
  await expect(title).toBeVisible();
  const box = await title.boundingBox();
  if (!box) throw new Error('the heading has a box');
  const middle = box.x + box.width / 2;
  expect(Math.abs(middle - DESKTOP.width / 2), 'the heading is in the middle').toBeLessThan(20);
  await expect(cardTitle(page, 'Create account')).toBeVisible();
  await expect(page.getByText(/enter your (details|information)/i)).toBeVisible();
  for (const label of SIGNUP_FIELDS) await expect(field(page, label)).toBeVisible();
  await expect(createAccount(page)).toBeVisible();
  await expect(page.getByText('Already have an account?')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in here' })).toBeVisible();
});

test('A1.2 sign-in page shows the sign-in form @T-1.3', async ({ page }) => {
  await openLogin(page);

  await expect(heading(page, 'Sign in to your account')).toBeVisible();
  await expect(cardTitle(page, 'Sign in')).toBeVisible();
  await expect(page.getByText(/enter your credentials/i)).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveCount(2);
  for (const label of LOGIN_FIELDS) await expect(field(page, label)).toBeVisible();
  await expect(signIn(page)).toBeVisible();
  await expect(page.getByText("Don't have an account?")).toBeVisible();
  await expect(page.getByRole('link', { name: 'Create one' })).toBeVisible();
});

test('A1.3 both auth pages load as cards and fit a phone and a desktop @T-1.1', async ({
  page,
}) => {
  for (const size of [PHONE, DESKTOP]) {
    await page.setViewportSize(size);
    for (const [path, title, card] of [
      ['/signup', 'Create your account', 'Create account'],
      ['/login', 'Sign in to your account', 'Sign in'],
    ] as const) {
      const response = await page.goto(path);
      expect(response?.status()).toBe(200);
      await expectNoCrash(page);
      await expect(heading(page, title)).toBeVisible();
      await expect(cardTitle(page, card)).toBeVisible();

      const where = `${path} at ${size.width} px`;
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, `${where} needs no horizontal scrolling`).toBeLessThanOrEqual(0);
      const parts = page
        .getByRole('heading')
        .or(page.getByRole('textbox'))
        .or(page.getByRole('button', { name: card }));
      for (const part of await parts.all()) {
        const box = await part.boundingBox();
        if (!box) continue;
        expect(box.x, `${where}: nothing is cut off on the left`).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, `${where}: nothing is cut off on the right`).toBeLessThanOrEqual(
          size.width,
        );
        const cut = await part.evaluate((element) => element.scrollWidth - element.clientWidth);
        expect(cut, `${where}: no text is cut off`).toBeLessThanOrEqual(1);
      }
    }
  }
});

test('A1.4 the user can move between sign-up and sign-in @T-1.1', async ({ page }) => {
  await openSignup(page);
  // A full page load would lose this.
  await page.evaluate(() => Object.assign(window, { stillHere: true }));
  const stillHere = () => page.evaluate(() => 'stillHere' in window);

  await page.getByRole('link', { name: 'Sign in here' }).click();
  await expect(page).toHaveURL('/login');
  await expect(heading(page, 'Sign in to your account')).toBeVisible();
  await page.getByRole('link', { name: 'Create one' }).click();
  await expect(page).toHaveURL('/signup');
  await expect(heading(page, 'Create your account')).toBeVisible();

  await page.goBack();
  await expect(page).toHaveURL('/login');
  await expect(heading(page, 'Sign in to your account')).toBeVisible();
  expect(await stillHere(), 'the pages switch without a full reload').toBe(true);
});

test('A1.5 an empty sign-up form shows an error on every field @T-1.3', async ({ page }) => {
  await openSignup(page);

  await submitRefused(page, createAccount, () => expectOnlyErrors(page, SIGNUP_FIELDS, ALL_EMPTY));
});

test('A1.6 sign-up rejects a name that is too short @T-1.3', async ({ page }) => {
  await openSignup(page);
  await fill(page, { ...signupValues(freshEmail(), '12345678'), Name: 'A' });

  await submitRefused(page, createAccount, () =>
    expectOnlyErrors(page, SIGNUP_FIELDS, { Name: ERRORS.name }),
  );
});

test('A1.7 sign-up rejects an invalid email address @T-1.3', async ({ page }) => {
  await openSignup(page);
  await fill(page, signupValues('not-an-email', '12345678'));

  await submitRefused(page, createAccount, () =>
    expectOnlyErrors(page, SIGNUP_FIELDS, { Email: ERRORS.email }),
  );
});

test('A1.8 sign-up rejects a password shorter than 8 characters @T-1.3', async ({ page }) => {
  await openSignup(page);
  await fill(page, signupValues(freshEmail(), 'short12'));

  await submitRefused(page, createAccount, () =>
    expectFieldError(page, 'Password', ERRORS.password),
  );
});

test('A1.9 sign-up rejects passwords that do not match @T-1.3', async ({ page }) => {
  await openSignup(page);
  await fill(page, { ...signupValues(freshEmail()), 'Confirm Password': 'password124' });

  await submitRefused(page, createAccount, async () => {
    await expectFieldError(page, 'Confirm Password', ERRORS.mismatch);
    await expectNoFieldError(page, 'Password');
  });
  await field(page, 'Confirm Password').clear();
  await submitRefused(page, createAccount, () =>
    // Any error will do here.
    expectFieldError(page, 'Confirm Password', /confirm|match|required/i),
  );
});

test('A1.10 a valid sign-up form passes validation @T-1.3', async ({ page }) => {
  await openSignup(page);
  // The scenario's own address: from the second run on a database it is taken, which is no error
  // of a field either.
  await fill(page, signupValues('ada@example.com'));

  await expectAccepted(page, SIGNUP_FIELDS, () => createAccount(page).click());
});

test('A1.11 an empty sign-in form shows an error on every field @T-1.3', async ({ page }) => {
  await openLogin(page);

  await submitRefused(page, signIn, () =>
    expectOnlyErrors(page, LOGIN_FIELDS, { Email: ERRORS.email, Password: ERRORS.password }),
  );
});

test('A1.12 sign-in rejects an invalid email and a short password @T-1.3', async ({ page }) => {
  await openLogin(page);
  await fill(page, { Email: 'ada@', Password: PASSWORD });
  await submitRefused(page, signIn, () =>
    expectOnlyErrors(page, LOGIN_FIELDS, { Email: ERRORS.email }),
  );

  await fill(page, { Email: 'ada@example.com', Password: 'short' });
  await submitRefused(page, signIn, () =>
    expectOnlyErrors(page, LOGIN_FIELDS, { Password: ERRORS.password }),
  );
});

test('A1.13 a valid sign-in form passes validation @T-1.3', async ({ page }) => {
  await openLogin(page);
  await fill(page, { Email: 'ada@example.com', Password: PASSWORD });

  await expectAccepted(page, LOGIN_FIELDS, () => signIn(page).click());
});

test('A1.14 fixing a field removes its error @T-1.3', async ({ page }) => {
  await openSignup(page);
  await createAccount(page).click();
  await expectOnlyErrors(page, SIGNUP_FIELDS, ALL_EMPTY);

  await field(page, 'Name').fill('Ada Lovelace');
  // At the latest when they submit again.
  await createAccount(page).click();

  await expectOnlyErrors(page, SIGNUP_FIELDS, { ...ALL_EMPTY, Name: undefined });
});

test('A1.15 password fields hide what is typed @T-1.3', async ({ page }) => {
  await openSignup(page);
  for (const label of ['Password', 'Confirm Password'] as const) {
    await field(page, label).pressSequentially('password123');
    await expect(field(page, label)).toHaveAttribute('type', 'password');
  }
  await openLogin(page);
  await field(page, 'Password').pressSequentially('password123');
  await expect(field(page, 'Password')).toHaveAttribute('type', 'password');
});

test('A1.16 the forms work with the keyboard alone @T-1.3', async ({ page }) => {
  const typeInOrder = async (values: Partial<Record<FieldLabel, string>>) => {
    for (const [i, [label, value]] of Object.entries(values).entries()) {
      if (i === 0) await tabTo(page, field(page, label as FieldLabel));
      else await page.keyboard.press('Tab');
      await expect(field(page, label as FieldLabel)).toBeFocused();
      await page.keyboard.type(value);
    }
  };

  await openLogin(page);
  await typeInOrder({ Email: 'ada@', Password: PASSWORD });
  await page.keyboard.press('Tab');
  await expect(signIn(page), 'the button comes after the last field').toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  await expectOnlyErrors(page, LOGIN_FIELDS, { Email: ERRORS.email });
  await openLogin(page);
  await typeInOrder({ Email: 'ada@example.com', Password: PASSWORD });
  await expectAccepted(page, LOGIN_FIELDS, () => page.keyboard.press('Enter'));

  await page.context().clearCookies();
  await openSignup(page);
  await typeInOrder(signupValues('not-an-email'));
  const back = await tabPastAdult(page);
  await expect(createAccount(page), 'the button comes after the last field').toBeFocused();
  for (let presses = 0; presses < back; presses += 1) await page.keyboard.press('Shift+Tab');
  await expect(field(page, 'Confirm Password')).toBeFocused();
  await page.keyboard.press('Enter');
  await expectOnlyErrors(page, SIGNUP_FIELDS, { Email: ERRORS.email });
  await openSignup(page);
  await typeInOrder(signupValues(freshEmail()));
  const backAgain = await tabPastAdult(page);
  for (let presses = 0; presses < backAgain; presses += 1) await page.keyboard.press('Shift+Tab');
  await expectAccepted(page, SIGNUP_FIELDS, () => page.keyboard.press('Enter'));
});

test('A1.17 field errors are announced to assistive technology @T-1.3', async ({ page }) => {
  await openSignup(page);
  await fill(page, signupValues('not-an-email'));
  await createAccount(page).click();

  await expect(field(page, 'Email')).toHaveAttribute('aria-invalid', 'true');
  await expect(field(page, 'Email')).toHaveAccessibleDescription(ERRORS.email);
  for (const label of SIGNUP_FIELDS) {
    await expect(page.getByRole('textbox', { name: label, exact: true })).toHaveCount(1);
    // The visible label is tied to the input: a click on it goes to the field.
    await page.getByText(label, { exact: true }).click();
    await expect(field(page, label)).toBeFocused();
  }
});

test('A1.18 sign-up asks whether the user is 18 or older @T-B.11', async ({ page }) => {
  await openSignup(page);
  const adult = adultAtSignup(page);
  await expect(adult).toBeVisible();
  await expect(adult).not.toBeChecked();
  const box = await adult.boundingBox();
  const above = await field(page, 'Confirm Password').boundingBox();
  const below = await createAccount(page).boundingBox();
  if (!box || !above || !below) throw new Error('the form is on the page');
  expect(box.y, 'under the last field').toBeGreaterThanOrEqual(above.y + above.height);
  expect(box.y + box.height, 'above the button').toBeLessThanOrEqual(below.y);

  // An empty form shows an error here, too.
  await submitRefused(page, createAccount, () => expectAdultError(page));

  const email = freshEmail();
  await openSignup(page);
  await fillFields(page, signupValues(email));
  await submitRefused(page, createAccount, async () => {
    await expectAdultError(page);
    await expectOnlyErrors(page, SIGNUP_FIELDS, {});
  });
  await expect(adult, 'the focus goes to the first wrong field').toBeFocused();
  await expect(field(page, 'Email')).toHaveValue(email);
  expect(await currentSession(page)).toBeNull();

  // The visible text belongs to the checkbox.
  await page.getByText('I am 18 or older', { exact: true }).click();
  await expect(adult).toBeChecked();
  await createAccount(page).click();
  await expect(page).toHaveURL('/');
});

test('A1.19 the age can be confirmed with the keyboard @T-B.11', async ({ page }) => {
  await openSignup(page);
  await fillFields(page, signupValues(freshEmail()));
  await page.keyboard.press('Tab');
  await expect(adultAtSignup(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(createAccount(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expectAdultError(page);
  await expect(adultAtSignup(page)).toBeFocused();
  await page.keyboard.press('Space');
  await expect(adultAtSignup(page)).toBeChecked();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL('/');
});
