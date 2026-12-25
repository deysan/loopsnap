import {
  expect,
  type APIRequestContext,
  type APIResponse,
  type Locator,
  type Page,
} from '@playwright/test';

import { WEB_URL } from '../../support/urls.ts';
import { listIn } from './api.ts';
import { readPost } from './likes.ts';

// Helpers for saved posts and suggestions, as a user sees them and as a developer sees them in the
// API (Epic 12). Locators use only roles, labels and text.

// --- The API --------------------------------------------------------------------------------

export interface SavedPost {
  id: string;
  caption: string;
  image: string;
  isSaved: boolean;
}

/** Saves a post, or takes it out again. `data` is the raw request body, so it can be wrong. */
export const sendSave = (
  request: APIRequestContext,
  data: Record<string, unknown>,
): Promise<APIResponse> =>
  request.post('/api/trpc/posts.savePost', { data, headers: { Origin: WEB_URL } });

/** Reads the saved posts. `input` is for requests that ask for more than they may. */
export const requestSaved = (
  request: APIRequestContext,
  input?: Record<string, unknown>,
): Promise<APIResponse> =>
  request.get(
    '/api/trpc/posts.getSavedPosts',
    input ? { params: { input: JSON.stringify(input) } } : {},
  );

/** The list in a successful answer. */
export async function answeredList(response: APIResponse, what: string): Promise<unknown[]> {
  expect(response.status()).toBe(200);
  return listIn(((await response.json()) as { result: { data: unknown } }).result.data, what);
}

export async function readSaved(request: APIRequestContext): Promise<SavedPost[]> {
  return (await answeredList(await requestSaved(request), 'posts')) as SavedPost[];
}

export async function savedCaptions(request: APIRequestContext): Promise<string[]> {
  return (await readSaved(request)).map(({ caption }) => caption);
}

/** Whether the post with this caption is marked as saved in the feed that this user reads. */
export async function isSavedInFeed(request: APIRequestContext, caption: string): Promise<boolean> {
  const { isSaved } = (await readPost(request, caption)) as unknown as SavedPost;
  expect(typeof isSaved, 'the post says whether it is saved').toBe('boolean');
  return isSaved;
}

/** This page's user saves a post, through the API. */
export async function save(page: Page, postId: string): Promise<void> {
  expect((await sendSave(page.request, { postId })).status()).toBe(200);
}

// --- The button on a post -------------------------------------------------------------------

/** The "Save" button of a post in the feed or in the dialog, saved or not. */
export const bookmark = (post: Locator): Locator =>
  post.getByRole('button', { name: /^(save|saved|unsave)( post)?$/i });

/** The button only while the post is saved: announced as pressed, or named "Unsave". */
const savedBookmark = (post: Locator): Locator =>
  post
    .getByRole('button', { name: /^saved?( post)?$/i, pressed: true })
    .or(post.getByRole('button', { name: /^unsave( post)?$/i }));

export async function expectSaved(post: Locator, saved: boolean): Promise<void> {
  await expect(bookmark(post)).toBeVisible();
  await expect(savedBookmark(post)).toHaveCount(saved ? 1 : 0);
}

// --- Suggestions ----------------------------------------------------------------------------

export const suggestions = (page: Page): Locator =>
  page
    .getByRole('complementary')
    .getByRole('list', { name: /suggest/i })
    .getByRole('listitem');
