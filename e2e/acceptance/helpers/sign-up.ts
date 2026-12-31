import { expect, type APIRequestContext, type Page } from '@playwright/test';

import { freshEmail, PASSWORD } from '../../support/auth.ts';
import { WEB_URL } from '../../support/urls.ts';

// The confirmation "I am 18 or older" at sign-up, and the helper that signs up a user without a
// page. All acceptance specs sign up through this file, helpers/posts.ts or helpers/http.ts.
//
// TEMPORARY, until T-B.11 ships: the scenarios of older tickets run before and after that ticket, so
// the helpers work with and without the checkbox. Afterwards, a `test/*` branch lets `confirmAdult`
// and `tabPastAdult` insist on the checkbox. The scenarios of T-B.11 insist on it from the start.

/** What a sign-up request says about the age. An API that does not know it yet ignores it. */
export const ADULT = { isAdult: true };

export const ADULT_LABEL = 'I am 18 or older';
export const adultAtSignup = (page: Page) =>
  page.getByRole('checkbox', { name: ADULT_LABEL, exact: true });

/** Whether the open sign-up form asks for the age. The form is usable, so it is complete. */
const asksForAge = async (page: Page): Promise<boolean> => (await adultAtSignup(page).count()) > 0;

/** Ticks the checkbox of the open sign-up form, if there is one. */
export async function confirmAdult(page: Page): Promise<void> {
  if (await asksForAge(page)) await adultAtSignup(page).check();
}

/**
 * With the focus on the last text field: Tab to the "Create account" button. If the checkbox is
 * there, it comes first, and Space ticks it. Returns how many times Shift+Tab leads back.
 */
export async function tabPastAdult(page: Page): Promise<number> {
  await page.keyboard.press('Tab');
  if (!(await asksForAge(page))) return 1;
  await expect(adultAtSignup(page), 'the checkbox comes after the last field').toBeFocused();
  await page.keyboard.press('Space');
  await expect(adultAtSignup(page)).toBeChecked();
  await page.keyboard.press('Tab');
  return 2;
}

/** Creates an account called "Ada Lovelace" through the web app's address, without a page. */
export async function registerUser(request: APIRequestContext, email = freshEmail()) {
  const response = await request.post('/api/auth/sign-up/email', {
    data: { name: 'Ada Lovelace', email, password: PASSWORD, ...ADULT },
    headers: { Origin: WEB_URL },
  });
  expect(response.ok()).toBe(true);
  return { email, password: PASSWORD };
}
