import { randomUUID } from 'node:crypto';

import { expect, type APIRequestContext, type Page } from '@playwright/test';

import { WEB_URL } from './urls.ts';

export const PASSWORD = 'password123';
export const SESSION_COOKIE = 'better-auth.session_token';

/** A new address for every account a test creates, so tests never share users. */
export function freshEmail(): string {
  return `e2e+${randomUUID()}@example.com`;
}

/**
 * Opens a form page and waits until React has hydrated it: the forms stay disabled until then, so
 * typing earlier would be lost.
 */
export async function openLogin(page: Page): Promise<void> {
  await page.goto('/login');
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled();
}

export async function openSignup(page: Page): Promise<void> {
  await page.goto('/signup');
  await expect(page.getByRole('button', { name: 'Create account' })).toBeEnabled();
}

export async function fillSignup(
  page: Page,
  { email, password = PASSWORD }: { email: string; password?: string },
): Promise<void> {
  await page.getByLabel('Name').fill('Ada Lovelace');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel('Confirm Password').fill(password);
  await page.getByRole('checkbox', { name: 'I am 18 or older' }).check();
}

export async function fillLogin(
  page: Page,
  { email, password = PASSWORD }: { email: string; password?: string },
): Promise<void> {
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
}

/**
 * Creates an account through the backend, outside the browser under test, so the page starts
 * signed out. The Origin header is the web app's: Better Auth refuses state-changing requests
 * from other origins.
 */
export async function registerUser(request: APIRequestContext, email = freshEmail()) {
  const response = await request.post('/api/auth/sign-up/email', {
    data: { name: 'Ada Lovelace', email, password: PASSWORD, isAdult: true },
    headers: { Origin: WEB_URL },
  });
  expect(response.ok()).toBe(true);
  return { email, password: PASSWORD };
}

/** The session the backend sees for this page's cookies, or null. */
export async function currentSession(page: Page): Promise<unknown> {
  const response = await page.request.get('/api/auth/get-session');
  expect(response.ok()).toBe(true);
  return response.json();
}
