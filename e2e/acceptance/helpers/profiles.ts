import {
  expect,
  type APIRequestContext,
  type APIResponse,
  type Locator,
  type Page,
} from '@playwright/test';

import { WEB_URL } from '../../support/urls.ts';
import { readPost } from './likes.ts';
import { photo, uniqueTag } from './posts.ts';
import { uploadFile } from './stories.ts';

// Helpers for followers and profiles, as a user sees them on the profile page and as a developer
// sees them in the users API (Epic 11). Locators use only roles, labels and text.

// --- The users API --------------------------------------------------------------------------

export interface ApiProfile {
  id: string;
  name: string;
  image: string | null;
  bio: string | null;
  website: string | null;
  followerCount: number;
  followingCount: number;
  postCount: number;
  isFollowing: boolean;
}

type Change = 'follow' | 'unfollow' | 'updateProfile';
type Query = 'getFollowers' | 'getFollowing' | 'getUserProfile';

/** Sends a change to the users API. `data` is the raw request body, so it can be wrong. */
export const sendUsers = (
  request: APIRequestContext,
  procedure: Change,
  data: Record<string, unknown>,
): Promise<APIResponse> =>
  request.post(`/api/trpc/users.${procedure}`, { data, headers: { Origin: WEB_URL } });

export const requestUsers = (
  request: APIRequestContext,
  procedure: Query,
  userId: string,
): Promise<APIResponse> =>
  request.get(`/api/trpc/users.${procedure}`, { params: { input: JSON.stringify({ userId }) } });

async function readUsers(
  request: APIRequestContext,
  procedure: Query,
  userId: string,
): Promise<unknown> {
  const response = await requestUsers(request, procedure, userId);
  expect(response.status()).toBe(200);
  return ((await response.json()) as { result: { data: unknown } }).result.data;
}

export async function readProfile(request: APIRequestContext, userId: string) {
  return (await readUsers(request, 'getUserProfile', userId)) as ApiProfile;
}

/** The names of the users in a list by their id. The order is not part of the contract. */
export async function readList(
  request: APIRequestContext,
  procedure: 'getFollowers' | 'getFollowing',
  userId: string,
): Promise<Record<string, string>> {
  const data = await readUsers(request, procedure, userId);
  expect(Array.isArray(data), 'the answer is a list of users').toBe(true);
  const users = data as { id: string; name: string }[];
  const byId = Object.fromEntries(users.map(({ id, name }) => [id, name]));
  expect(Object.keys(byId), 'nobody is in the list twice').toHaveLength(users.length);
  return byId;
}

/** This page's user follows another one, through the API. */
export async function follow(page: Page, userId: string): Promise<void> {
  expect((await sendUsers(page.request, 'follow', { userId })).status()).toBe(200);
}

export async function userId(page: Page): Promise<string> {
  const response = await page.request.get('/api/auth/get-session');
  const session = (await response.json()) as { user: { id: string } };
  expect(session.user.id).toBeTruthy();
  return session.user.id;
}

/** Ends the session of this page's user behind the back of the open page. */
export async function endSession(page: Page): Promise<void> {
  const response = await page.request.post('/api/auth/sign-out', {
    data: {},
    headers: { Origin: WEB_URL },
  });
  expect(response.ok()).toBe(true);
}

export interface NewPost {
  id: string;
  caption: string;
  image: string;
}

/** Creates a post through the API as this page's user (Epic 6 covers the dialog). */
export async function newPost(page: Page): Promise<NewPost> {
  const image = await uploadFile(page.request, await photo(page));
  const caption = `Trip ${uniqueTag()}`;
  const response = await page.request.post('/api/trpc/posts.create', {
    data: { image, caption },
    headers: { Origin: WEB_URL },
  });
  expect(response.ok()).toBe(true);
  const { id } = await readPost(page.request, caption);
  return { id, caption, image };
}

// --- The profile page -----------------------------------------------------------------------

const main = (page: Page): Locator => page.getByRole('main');

export const profileHeading = (page: Page, name?: string): Locator =>
  main(page).getByRole('heading', { level: 1, ...(name ? { name, exact: true } : {}) });

export const profilePicture = (page: Page): Locator => main(page).getByRole('img').first();

/** "Follow", on a profile or on one entry of a list. */
export const followButton = (scope: Locator): Locator =>
  scope.getByRole('button', { name: /^follow\b/i });

/** The same button when the current user already follows. */
export const unfollowButton = (scope: Locator): Locator =>
  scope.getByRole('button', { name: /^(following|unfollow)\b/i });

export const profileFollow = (page: Page): Locator => followButton(main(page));
export const profileUnfollow = (page: Page): Locator => unfollowButton(main(page));

export async function expectFollowing(scope: Locator, following: boolean): Promise<void> {
  await expect(following ? unfollowButton(scope) : followButton(scope)).toBeVisible();
  await expect(following ? followButton(scope) : unfollowButton(scope)).toHaveCount(0);
}

export async function expectProfileFollowing(page: Page, following: boolean): Promise<void> {
  await expectFollowing(main(page), following);
}

/** The button with the number of followers, or of users followed, which opens the list. */
export const listButton = (page: Page, kind: 'followers' | 'following'): Locator =>
  main(page).getByRole('button', {
    name: kind === 'followers' ? /^\d[\d,.]*\s*followers?$/i : /^\d[\d,.]*\s*following$/i,
  });

/** Every number line of the profile header, whatever its number is. */
export const numberLines = (page: Page): Locator =>
  main(page).getByText(/^\d[\d,.]*\s*(posts?|followers?|following)$/i);

/** Waits until the profile shows these numbers. */
export async function expectNumbers(
  page: Page,
  numbers: { posts?: number; followers?: number; following?: number },
): Promise<void> {
  const words = { posts: 'posts?', followers: 'followers?', following: 'following' };
  for (const [key, word] of Object.entries(words)) {
    const count = numbers[key as keyof typeof words];
    if (count === undefined) continue;
    const line = main(page).getByText(new RegExp(`^${count}\\s*${word}$`, 'i'));
    await expect(line.first()).toBeVisible();
  }
}

/**
 * Opens a profile page and waits until its data has loaded, so that a click is not lost on a page
 * that is not ready yet.
 */
export async function openProfile(page: Page, id: string, name: string): Promise<void> {
  await page.goto(`/users/${id}`);
  await expectOnProfile(page, id, name);
  await page.waitForLoadState('networkidle');
}

export async function expectOnProfile(page: Page, id: string, name: string): Promise<void> {
  await expect(page).toHaveURL(new RegExp(`/users/${id}/?(?:[?#]|$)`));
  await expect(profileHeading(page, name)).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

/** A user's name (or picture and name) that leads to their profile. */
export const profileLink = (scope: Locator, name: string): Locator => {
  const pattern = new RegExp(`^(?!\\s*(delete|(un)?follow(ing)?)\\b).*${name}`, 'i');
  return scope
    .getByRole('link', { name: pattern })
    .or(scope.getByRole('button', { name: pattern }))
    .first();
};

export const homeLink = (page: Page): Locator =>
  page.getByRole('link', { name: /\bhome\b|loopsnap/i }).first();

// --- Posts on the profile -------------------------------------------------------------------

export const tab = (page: Page, name: 'Posts' | 'Saved'): Locator =>
  main(page).getByRole('tab', { name: new RegExp(`^${name}\\b`, 'i') });

/** A post in the grid of the profile. */
export const tile = (page: Page, caption: string): Locator =>
  main(page)
    .getByRole('button', { name: caption })
    .or(main(page).getByRole('link', { name: caption }));

/** Rests the mouse on a post in the grid and waits until it shows its likes and comments. */
export async function expectTileNumbers(
  page: Page,
  caption: string,
  { likes, comments }: { likes: number; comments: number },
): Promise<void> {
  const post = tile(page, caption);
  await post.hover();
  await expect
    .poll(async () => {
      // The numbers may be drawn, or only be part of the name. The caption has digits of its own.
      const texts = [await post.innerText(), (await post.getAttribute('aria-label')) ?? ''];
      const numbers = texts.map((text) => text.replaceAll(caption, ' ').match(/\d+/g) ?? []);
      return numbers.some(
        (found) =>
          found.join() === `${likes},${comments}` || found.join() === `${comments},${likes}`,
      );
    }, `the post shows ${likes} likes and ${comments} comments`)
    .toBe(true);
}

/** The dialog with one post, not the ones that create a post or ask before deleting. */
export const openedPost = (page: Page): Locator =>
  page.getByRole('dialog', { name: /^(?!.*\b(create|delete)\b).*\bpost\b/i });

export async function openPost(page: Page, caption: string): Promise<Locator> {
  await tile(page, caption).click();
  const dialog = openedPost(page);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(caption).first()).toBeVisible();
  return dialog;
}

export const closeDialogButton = (dialog: Locator): Locator =>
  dialog.getByRole('button', { name: /^close\b/i }).first();

export async function closeDialog(dialog: Locator): Promise<void> {
  await closeDialogButton(dialog).click();
  await expect(dialog).toBeHidden();
}

// --- Editing the profile --------------------------------------------------------------------

const editButton = (page: Page): Locator =>
  main(page).getByRole('button', { name: /^edit (your )?profile$/i });

const settingsButton = (page: Page): Locator =>
  main(page).getByRole('button', { name: /\b(settings|options)\b/i });

/** Everything on a profile that leads to editing it. */
export const editControls = (page: Page): Locator => editButton(page).or(settingsButton(page));

export const editDialog = (page: Page): Locator =>
  page.getByRole('dialog', { name: /edit (your )?profile/i });

/** Opens "Edit profile", which may be a button or an item of the settings menu. */
export async function openEditProfile(page: Page): Promise<Locator> {
  await expect(editControls(page).first()).toBeVisible();
  if (await editButton(page).isVisible()) {
    await editButton(page).click();
  } else {
    await settingsButton(page).click();
    await page.getByRole('menuitem', { name: /edit (your )?profile/i }).click();
  }
  const dialog = editDialog(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

export const editField = (dialog: Locator, name: 'Name' | 'Bio' | 'Website'): Locator =>
  dialog.getByRole('textbox', { name: new RegExp(`^${name}\\b`, 'i') });

export const saveButton = (dialog: Locator): Locator =>
  dialog.getByRole('button', { name: /^save( changes| profile)?$/i });

// --- Followers and following ----------------------------------------------------------------

export const listDialog = (page: Page, kind: 'followers' | 'following'): Locator =>
  page.getByRole('dialog', { name: kind === 'followers' ? /^followers\b/i : /^following\b/i });

export async function openList(page: Page, kind: 'followers' | 'following'): Promise<Locator> {
  await listButton(page, kind).click();
  const dialog = listDialog(page, kind);
  await expect(dialog).toBeVisible();
  return dialog;
}

export const listEntry = (dialog: Locator, name: string): Locator =>
  dialog.getByRole('listitem').filter({ hasText: name });

/** Waits until the open list has exactly these users, in any order. */
export async function expectEntries(dialog: Locator, names: string[]): Promise<void> {
  for (const name of names) await expect(listEntry(dialog, name)).toHaveCount(1);
  await expect(dialog.getByRole('listitem')).toHaveCount(names.length);
}
