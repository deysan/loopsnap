import { expect, type Locator, type Page, type Request } from '@playwright/test';

import { PASSWORD } from '../../support/auth.ts';
import { confirmAdult } from './sign-up.ts';

// The sign-up and sign-in forms as a user meets them. The scenarios describe error messages by
// meaning, so each one is a pattern, not our exact wording.

export const ERRORS = {
  name: /at least 2\b/i,
  email: /valid email/i,
  password: /at least 8\b/i,
  confirmMissing: /confirm/i,
  mismatch: /match/i,
};

export const SIGNUP_FIELDS = ['Name', 'Email', 'Password', 'Confirm Password'] as const;
export const LOGIN_FIELDS = ['Email', 'Password'] as const;
export type FieldLabel = (typeof SIGNUP_FIELDS)[number];

/** "Password" is also a part of "Confirm Password". */
export const field = (page: Page, label: FieldLabel): Locator =>
  page.getByLabel(label, { exact: true });

export const createAccount = (page: Page): Locator =>
  page.getByRole('button', { name: 'Create account' });
export const signIn = (page: Page): Locator => page.getByRole('button', { name: 'Sign in' });

/**
 * Fills in the form. For a whole sign-up it also confirms the age if the form asks for it, and does
 * that first, so that the focus ends in the last text field.
 */
export async function fill(page: Page, values: Partial<Record<FieldLabel, string>>): Promise<void> {
  if (SIGNUP_FIELDS.every((label) => label in values)) await confirmAdult(page);
  await fillFields(page, values);
}

/** Fills in only these text fields. */
export async function fillFields(
  page: Page,
  values: Partial<Record<FieldLabel, string>>,
): Promise<void> {
  for (const [label, value] of Object.entries(values)) {
    await field(page, label as FieldLabel).fill(value);
  }
}

export const signupValues = (email: string, password = PASSWORD): Record<FieldLabel, string> => ({
  Name: 'Ada Lovelace',
  Email: email,
  Password: password,
  'Confirm Password': password,
});

/** The requests with which the forms sign up or sign in, from now on. */
export function recordSubmits(page: Page): Request[] {
  const submits: Request[] = [];
  page.on('request', (request) => {
    // A form that is not handled by the page's script would send itself to its own address.
    const own = /\/(login|signup)$/.test(new URL(request.url()).pathname);
    const auth = /\/api\/auth\/sign-(in|up)\//.test(request.url());
    if (request.method() === 'POST' && (own || auth)) submits.push(request);
  });
  return submits;
}

/** How far below the field its message may start, in pixels: "next to its own field". */
const NEXT_TO = 40;

/** The field is marked as wrong and shows this message right under it. */
export async function expectFieldError(
  page: Page,
  label: FieldLabel,
  message: RegExp,
): Promise<void> {
  const input = field(page, label);
  await expect(input, `${label} has an error`).toHaveAccessibleDescription(message);
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(async () => {
    const box = await input.boundingBox();
    const messages = await page.getByText(message).all();
    const boxes = await Promise.all(messages.map((text) => text.boundingBox()));
    const gaps = boxes.map((text) =>
      box && text ? text.y - (box.y + box.height) : Number.POSITIVE_INFINITY,
    );
    expect(
      gaps.some((gap) => gap >= 0 && gap <= NEXT_TO),
      `the message of ${label} is right under it (${gaps.join(', ')})`,
    ).toBe(true);
  }).toPass({ timeout: 5_000 });
}

export async function expectNoFieldError(page: Page, label: FieldLabel): Promise<void> {
  await expect(field(page, label), `${label} has no error`).not.toHaveAttribute(
    'aria-invalid',
    'true',
  );
  await expect(field(page, label)).toHaveAccessibleDescription('');
}

/** Exactly these fields show an error, and the others show none. */
export async function expectOnlyErrors(
  page: Page,
  fields: readonly FieldLabel[],
  errors: Partial<Record<FieldLabel, RegExp>>,
): Promise<void> {
  for (const label of fields) {
    const message = errors[label];
    if (message) await expectFieldError(page, label, message);
  }
  for (const label of fields) {
    if (!errors[label]) await expectNoFieldError(page, label);
  }
}

/** The message about the whole form. Next.js has an empty alert of its own on every page. */
export const formMessage = (page: Page, text: RegExp): Locator =>
  page.getByRole('alert').filter({ hasText: text });

/** The message is at the top of the form: above its first field, and it belongs to no field. */
export async function expectAtTopOfForm(
  page: Page,
  message: Locator,
  fields: readonly FieldLabel[],
): Promise<void> {
  await expect(message).toBeVisible();
  const [first] = fields;
  if (!first) throw new Error('a form has fields');
  const box = await message.boundingBox();
  const firstBox = await field(page, first).boundingBox();
  if (!box || !firstBox) throw new Error('the message and the first field are on the page');
  expect(box.y + box.height, 'the message ends above the first field').toBeLessThanOrEqual(
    firstBox.y,
  );
  for (const label of fields) await expectNoFieldError(page, label);
}

/** The page works: no error page, no "404", no stack trace, not blank. */
export async function expectNoCrash(page: Page): Promise<void> {
  const body = page.locator('body');
  await expect(body).toContainText(/\w/);
  await expect(body).not.toContainText(
    /\b404\b|application error|internal server error|something went wrong|node_modules|\bat \w+ \(/i,
  );
}

/** Presses Tab until the element has the focus. */
export async function tabTo(page: Page, target: Locator): Promise<void> {
  for (let presses = 0; presses < 10; presses += 1) {
    if (await target.evaluate((element) => element.matches(':focus'))) return;
    await page.keyboard.press('Tab');
  }
  await expect(target, 'Tab reaches the element').toBeFocused();
}
