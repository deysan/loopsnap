import { expect, type APIRequestContext, type APIResponse, type Page } from '@playwright/test';

import { WEB_URL } from '../../support/urls.ts';

// The parts of the API that the helpers of several epics need: who is signed in, who follows whom,
// and lists that may come in parts. It imports no other helper, so every helper can use it.

export type UsersChange = 'follow' | 'unfollow' | 'updateProfile';

/** Sends a change to the users API. `data` is the raw request body, so it can be wrong. */
export const sendUsers = (
  request: APIRequestContext,
  procedure: UsersChange,
  data: Record<string, unknown>,
): Promise<APIResponse> =>
  request.post(`/api/trpc/users.${procedure}`, { data, headers: { Origin: WEB_URL } });

/** The id of the user whose session this request context has. */
export async function sessionUserId(request: APIRequestContext): Promise<string> {
  const response = await request.get('/api/auth/get-session');
  const session = (await response.json()) as { user: { id: string } };
  expect(session.user.id).toBeTruthy();
  return session.user.id;
}

export const userId = (page: Page): Promise<string> => sessionUserId(page.request);

/** This page's user follows another one, through the API. */
export async function follow(page: Page, userId: string): Promise<void> {
  expect((await sendUsers(page.request, 'follow', { userId })).status()).toBe(200);
}

/** This page's user no longer follows another one, through the API. */
export async function unfollow(page: Page, userId: string): Promise<void> {
  expect((await sendUsers(page.request, 'unfollow', { userId })).status()).toBe(200);
}

/**
 * The list in an answer. Until T-12.3 the answer is the list itself. From then on it may be one part
 * of a longer list: an object with exactly one list in it, next to where the next part starts.
 */
export function listIn(data: unknown, what: string): unknown[] {
  if (Array.isArray(data)) return data;
  const lists = Object.values(data ?? {}).filter((value) => Array.isArray(value));
  expect(lists, `the answer has one list of ${what}`).toHaveLength(1);
  return lists[0] as unknown[];
}
