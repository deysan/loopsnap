// Code inside evaluate() runs in the browser, so this file needs the DOM types.
/// <reference lib="dom" />

import {
  expect,
  request as requests,
  type APIRequestContext,
  type APIResponse,
  type Locator,
  type Page,
} from '@playwright/test';

import { registerUser } from '../../support/auth.ts';
import { WEB_URL } from '../../support/urls.ts';
import { follow, listIn, sessionUserId } from './api.ts';
import { yourStory } from './avatar.ts';
import { photo, postPhoto, storedImageUrl, uploadImage, type TestFile } from './posts.ts';

// Helpers for stories, as a user sees them in the stories row and the viewer, and as a developer
// sees them in the stories API (Epic 10). Locators use only roles, labels and text.

/** A step the user takes by hand shows at once, well before the slideshow would do it itself. */
const AT_ONCE = { timeout: 2500 };

// --- The stories API ------------------------------------------------------------------------

export interface ApiStory {
  id: string;
  image: string;
  createdAt: string;
  expiresAt: string;
}

export interface ApiStoryGroup {
  userId: string;
  username: string;
  stories: ApiStory[];
}

/** Adds a story. `data` is the raw request body, so it can be wrong. */
export const sendStory = (
  request: APIRequestContext,
  data: Record<string, unknown>,
): Promise<APIResponse> =>
  request.post('/api/trpc/stories.create', { data, headers: { Origin: WEB_URL } });

export const requestStories = (request: APIRequestContext): Promise<APIResponse> =>
  request.get('/api/trpc/stories.getStories');

/** All groups with active stories, in the order of the answer. */
export async function readStoryGroups(request: APIRequestContext): Promise<ApiStoryGroup[]> {
  const response = await requestStories(request);
  expect(response.status()).toBe(200);
  const body = (await response.json()) as { result: { data: unknown } };
  return listIn(body.result.data, 'groups') as ApiStoryGroup[];
}

/** The stored name in an answer or an address, or null when there is none. */
export const storedName = (text: string): string | null =>
  /[\w-]+\.(?:avif|gif|jpg|png|webp)\b/.exec(text)?.[0] ?? null;

/** The stored photos of a user's active stories, in the order of the answer. */
export async function storyImages(
  request: APIRequestContext,
  userId: string,
): Promise<(string | null)[]> {
  const groups = (await readStoryGroups(request)).filter((group) => group.userId === userId);
  expect(groups.length, 'a user has at most one group').toBeLessThanOrEqual(1);
  return (groups[0]?.stories ?? []).map(({ image }) => storedName(image));
}

/** Uploads a file through this request context's user and returns its stored name. */
export async function uploadFile(request: APIRequestContext, file: TestFile): Promise<string> {
  const response = await uploadImage(request, file);
  expect(response.ok()).toBe(true);
  const name = storedName(await response.text());
  expect(name, 'the upload answers with a stored name').not.toBeNull();
  return name as string;
}

/** Adds a story through the API as this page's user and returns the stored name of its photo. */
export async function newStory(page: Page): Promise<string> {
  const image = await uploadFile(page.request, await photo(page));
  expect((await sendStory(page.request, { image })).status()).toBe(200);
  return image;
}

// --- The stories row ------------------------------------------------------------------------

export const storyEntries = (page: Page): Locator =>
  page.getByRole('list', { name: 'Stories' }).getByRole('listitem');

export const entryOf = (page: Page, name: string): Locator =>
  storyEntries(page).filter({ hasText: name });

/** The button that opens the stories of another user. */
export const openEntryButton = (page: Page, name: string): Locator =>
  entryOf(page, name).getByRole('button', { name });

/** The button that opens the user's own stories, not the one that adds to them. */
export const openOwnButton = (page: Page): Locator =>
  yourStory(page).getByRole('button', { name: /^(?!\s*(add|create|new)\b).*your story/i });

export const addStoryButton = (page: Page): Locator =>
  yourStory(page).getByRole('button', { name: /^add to your story$/i });

/** Waits until the row has "Your story" and its data has loaded. */
export async function waitForStories(page: Page): Promise<void> {
  await expect(yourStory(page)).toContainText(/your story/i);
  await page.waitForLoadState('networkidle');
}

/**
 * Makes sure the row on the open dashboard has at least `count` entries. New users, whom this page's
 * user follows, add stories when it has fewer. While the row is placeholder data (Epic 5) it already has enough, so nothing
 * is created.
 */
export async function ensureStories(page: Page, count: number): Promise<void> {
  await waitForStories(page);
  const missing = count - (await storyEntries(page).count());
  if (missing <= 0) return;
  for (let added = 0; added < missing; added += 1) {
    const user = await requests.newContext({ baseURL: WEB_URL });
    await registerUser(user);
    const image = await uploadFile(user, await photo(page));
    expect((await sendStory(user, { image })).status()).toBe(200);
    await follow(page, await sessionUserId(user));
    await user.dispose();
  }
  await page.reload();
  await expect.poll(() => storyEntries(page).count()).toBeGreaterThanOrEqual(count);
}

// --- The upload dialog ----------------------------------------------------------------------

export const storyDialog = (page: Page): Locator =>
  page.getByRole('dialog', { name: /add to your story/i });

export const shareStoryButton = (dialog: Locator): Locator =>
  dialog.getByRole('button', { name: /^share to (your )?story$/i });

export async function openStoryDialog(page: Page): Promise<Locator> {
  await addStoryButton(page).click();
  const dialog = storyDialog(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Waits until a button is missing or disabled: either way, the user cannot use it. */
export async function expectUnavailable(button: Locator): Promise<void> {
  await expect
    .poll(async () => (await button.count()) === 0 || (await button.isDisabled()), AT_ONCE)
    .toBe(true);
}

// --- The viewer -----------------------------------------------------------------------------

export const storyViewer = (page: Page): Locator =>
  page.getByRole('dialog', { name: /^(?!\s*add\b).*\bstor(y|ies)\b/i });

export const nextButton = (viewer: Locator): Locator =>
  viewer.getByRole('button', { name: /^next\b/i });

export const previousButton = (viewer: Locator): Locator =>
  viewer.getByRole('button', { name: /^previous\b/i });

export const closeButton = (viewer: Locator): Locator =>
  viewer.getByRole('button', { name: /^close\b/i });

export const progressBars = (viewer: Locator): Locator => viewer.getByRole('progressbar');

/** Clicks a button of the row and waits for the viewer. */
export async function openViewer(page: Page, button: Locator): Promise<Locator> {
  await button.click();
  const viewer = storyViewer(page);
  await expect(viewer).toBeVisible();
  return viewer;
}

/** The stored name of the photo that the viewer shows at this moment. */
export async function shownStory(viewer: Locator): Promise<string | null> {
  return storedName(await storedImageUrl(await postPhoto(viewer)));
}

/** Waits for a photo that has to come at once, not when the slideshow reaches it. */
export async function expectStory(viewer: Locator, image: string): Promise<void> {
  await expect.poll(() => shownStory(viewer), AT_ONCE).toBe(image);
}

/**
 * Waits until there are `count` progress bars, those before the current story are full, and those
 * after it are empty. How far the current one is does not matter here.
 */
export async function expectProgress(
  viewer: Locator,
  { current, count }: { current: number; count: number },
): Promise<void> {
  const read = () =>
    progressBars(viewer).evaluateAll((bars, current) => {
      const number = (value: string | null, otherwise: number) =>
        value === null ? otherwise : Number(value);
      return bars.map((bar, index) => {
        if (index === current) return 'current';
        const now =
          bar instanceof HTMLProgressElement
            ? bar.value
            : number(bar.getAttribute('aria-valuenow'), Number.NaN);
        const max =
          bar instanceof HTMLProgressElement
            ? bar.max
            : number(bar.getAttribute('aria-valuemax'), 100);
        if (now === 0) return 'empty';
        return now === max ? 'full' : `${now} of ${max}`;
      });
    }, current);
  const expected = Array.from({ length: count }, (_, index) => {
    if (index === current) return 'current';
    return index < current ? 'full' : 'empty';
  });
  await expect.poll(read, AT_ONCE).toEqual(expected);
}

/** Waits until the viewer has closed at once, not when the slideshow ends by itself. */
export async function expectClosedAtOnce(viewer: Locator): Promise<void> {
  await expect(viewer).toBeHidden(AT_ONCE);
}

async function middleOfPhoto(viewer: Locator): Promise<{ x: number; y: number }> {
  const box = await (await postPhoto(viewer)).boundingBox();
  expect(box, 'the photo is on the page').not.toBeNull();
  const { x, y, width, height } = box ?? { x: 0, y: 0, width: 0, height: 0 };
  return { x: x + width / 2, y: y + height / 2 };
}

/** Rests the mouse on the middle of the photo, with no button held down. */
export async function restOnPhoto(page: Page, viewer: Locator): Promise<void> {
  const { x, y } = await middleOfPhoto(viewer);
  await page.mouse.move(x, y, { steps: 5 });
}

/** Holds the primary mouse button down on the photo: the slideshow waits until `releaseMouse`. */
export async function holdPhoto(page: Page, viewer: Locator): Promise<void> {
  await restOnPhoto(page, viewer);
  await page.mouse.down();
}

/** Releases the mouse button where the mouse is now. */
export const releaseMouse = (page: Page): Promise<void> => page.mouse.up();

/** Holds a finger on the photo. The answer lifts it again. Chromium only: Playwright has no hold. */
export async function touchPhoto(page: Page, viewer: Locator): Promise<() => Promise<void>> {
  const point = await middleOfPhoto(viewer);
  const devtools = await page.context().newCDPSession(page);
  await devtools.send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await devtools.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  return async () => {
    await devtools.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await devtools.detach();
  };
}

/** Moves the mouse to a corner of the window, outside the viewer. */
export async function leaveViewer(page: Page): Promise<void> {
  await page.mouse.move(2, 2, { steps: 5 });
}

/** A picture of one progress bar as it is drawn now, to see whether it moves. */
export async function drawnBar(page: Page, bar: Locator): Promise<string> {
  const box = await bar.boundingBox();
  expect(box, 'the progress bar is on the page').not.toBeNull();
  const { x, y, width, height } = box ?? { x: 0, y: 0, width: 1, height: 1 };
  const clip = { x, y, width: Math.max(1, width), height: Math.max(1, height) };
  return (await page.screenshot({ clip })).toString('base64');
}

/** The viewer's button that pauses the slideshow and lets it go on. */
export const pauseButton = (viewer: Locator): Locator =>
  viewer.getByRole('button', { name: /^(pause|play|resume)\b/i });

/** The same button, only while it says that the slideshow is paused. */
export const pausedButton = (viewer: Locator): Locator =>
  viewer
    .getByRole('button', { name: /^(play|resume)\b/i })
    .or(viewer.getByRole('button', { name: /^pause\b/i, pressed: true }));

/** These users in the order in which the row on the open dashboard shows them. */
export async function inRowOrder<User extends { name: string }>(
  page: Page,
  users: User[],
): Promise<User[]> {
  for (const { name } of users) await expect(entryOf(page, name)).toHaveCount(1);
  const entries = await storyEntries(page).allTextContents();
  const place = ({ name }: User) => entries.findIndex((entry) => entry.includes(name));
  return [...users].sort((one, other) => place(one) - place(other));
}
