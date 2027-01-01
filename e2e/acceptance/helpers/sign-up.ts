import { expect, type APIRequestContext, type Page } from '@playwright/test';

import { freshEmail, PASSWORD } from '../../support/auth.ts';
import { WEB_URL } from '../../support/urls.ts';

// The confirmation "I am 18 or older" at sign-up, and the helper that signs up a user without a
// page. All acceptance specs sign up through this file, helpers/posts.ts or helpers/http.ts.

/** What a sign-up request says about the age. */
export const ADULT = { isAdult: true };

export const ADULT_LABEL = 'I am 18 or older';
export const adultAtSignup = (page: Page) =>
  page.getByRole('checkbox', { name: ADULT_LABEL, exact: true });

/** Ticks the checkbox of the open sign-up form. Fails if it is missing. */
export async function confirmAdult(page: Page): Promise<void> {
  await adultAtSignup(page).check();
}

/**
 * With the focus on the last text field: Tab to the checkbox, which must come next, tick it
 * with Space, and Tab once more. Shift+Tab twice leads back to the text field.
 */
export async function tabPastAdult(page: Page): Promise<void> {
  await page.keyboard.press('Tab');
  await expect(adultAtSignup(page), 'the checkbox comes after the last field').toBeFocused();
  await page.keyboard.press('Space');
  await expect(adultAtSignup(page)).toBeChecked();
  await page.keyboard.press('Tab');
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
