import AxeBuilder from '@axe-core/playwright';
import { expect, type APIResponse, type Browser, type Locator, type Page } from '@playwright/test';

import { WEB_URL } from '../support/urls.ts';
import { follow } from './helpers/api.ts';
import {
  authorPicture,
  cardPicture,
  changeAvatar,
  clearChosenPhoto,
  expectPicture,
  yourStory,
} from './helpers/avatar.ts';
import { hasFocusInside } from './helpers/comments.ts';
import {
  canvasImage,
  choosePhoto,
  dropPhoto,
  expectPictureLoaded,
  photo,
  postPhoto,
  removePhotoButton,
  selectPhotoButton,
  signUpAs,
  uniqueTag,
} from './helpers/posts.ts';
import {
  addStoryButton,
  closeButton,
  drawnBar,
  entryOf,
  expectClosedAtOnce,
  expectProgress,
  expectStory,
  expectUnavailable,
  holdPhoto,
  leaveViewer,
  newStory,
  nextButton,
  openEntryButton,
  openOwnButton,
  openStoryDialog,
  openViewer,
  previousButton,
  progressBars,
  readStoryGroups,
  releaseMouse,
  requestStories,
  restOnPhoto,
  sendStory,
  shareStoryButton,
  shownStory,
  storyDialog,
  storyEntries,
  storyImages,
  storyViewer,
  touchPhoto,
  uploadFile,
  waitForStories,
} from './helpers/stories.ts';
import { test } from './helpers/test.ts';

// Acceptance scenarios of Epic 10, one test per scenario in epic-10.md (A10.6 is a developer check
// without a test). Locators use only roles, labels and text, so these tests do not depend on our
// markup.

const DESKTOP = { width: 1280, height: 800 };
const MOBILE = { width: 390, height: 844 };
const DAY = 24 * 60 * 60 * 1000;
const MINUTE = 60 * 1000;
const UPLOAD = '**/api/upload/image';

test.use({ viewport: DESKTOP });

async function openDashboard(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('main')).toBeVisible();
  await waitForStories(page);
}

/** A second user in a browser of their own. */
async function anotherUser(browser: Browser, name?: string) {
  const context = await browser.newContext({ viewport: DESKTOP });
  const page = await context.newPage();
  const user = await signUpAs(page, name);
  return { context, page, ...user };
}

async function userId(page: Page): Promise<string> {
  const response = await page.request.get('/api/auth/get-session');
  const session = (await response.json()) as { user: { id: string } };
  expect(session.user.id).toBeTruthy();
  return session.user.id;
}

/** The photos of this page's user's own stories. */
const ownStories = async (page: Page) => storyImages(page.request, await userId(page));

/** Grace adds stories, and this page's user, Alan, who follows her, opens the dashboard. */
async function dashboardWithStoriesOfGrace(page: Page, browser: Browser, count: number) {
  const grace = await anotherUser(browser, `Grace ${uniqueTag()}`);
  const images: string[] = [];
  for (let added = 0; added < count; added += 1) images.push(await newStory(grace.page));
  const graceId = await userId(grace.page);
  await grace.context.close();
  await signUpAs(page, `Alan ${uniqueTag()}`);
  await follow(page, graceId);
  await openDashboard(page);
  return { images, open: openEntryButton(page, grace.name) };
}

function expectJsonError(response: APIResponse, status: number): void {
  expect(response.status()).toBe(status);
  expect(response.headers()['content-type'] ?? '').toContain('application/json');
}

/** Refused because of what was asked, not because of who asked. */
function expectRefused(response: APIResponse): void {
  expect(response.status()).toBeGreaterThanOrEqual(400);
  expect(response.status()).toBeLessThan(500);
  expect(response.status()).not.toBe(401);
}

function expectOneDay({ createdAt, expiresAt }: { createdAt: string; expiresAt: string }): void {
  const lifetime = Date.parse(expiresAt) - Date.parse(createdAt);
  expect(Math.abs(lifetime - DAY)).toBeLessThan(MINUTE);
  expect(Math.abs(Date.parse(createdAt) - Date.now())).toBeLessThan(5 * MINUTE);
}

const errorIn = (dialog: Locator): Locator =>
  dialog.getByRole('alert').filter({ hasText: /\S/ }).first();

/** Counts how often the page itself is loaded or left from now on. */
function countNavigations(page: Page): () => number {
  let navigations = 0;
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) navigations += 1;
  });
  return () => navigations;
}

/** Scans the page as it is now with axe, in both themes. */
async function expectAccessible(page: Page): Promise<void> {
  for (const colorScheme of ['light', 'dark'] as const) {
    // The theme follows the system until the user chooses one.
    await page.emulateMedia({ colorScheme });
    const { violations } = await new AxeBuilder({ page }).analyze();
    const serious = violations
      .filter(({ impact }) => impact === 'serious' || impact === 'critical')
      .map(({ id, help, nodes }) => `${id}: ${help} (${nodes.length})`);
    expect(serious, colorScheme).toEqual([]);
  }
}

async function expectFitsMobile(page: Page, dialog: Locator): Promise<void> {
  // An opening animation may still move the dialog.
  await expect
    .poll(async () => {
      const box = await dialog.boundingBox();
      return box !== null && box.x >= 0 && box.x + box.width <= MOBILE.width;
    })
    .toBe(true);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

/** Chooses a photo in the dialog, shares it and waits until the dialog closes. */
async function shareStory(page: Page): Promise<void> {
  const dialog = await openStoryDialog(page);
  await choosePhoto(page, dialog, await photo(page));
  await shareStoryButton(dialog).click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });
}

test.describe('Epic 10 stories API', () => {
  test('A10.1 stories need a session @T-10.1', async ({ page, request }) => {
    await signUpAs(page);
    const image = await newStory(page);
    const unused = await uploadFile(page.request, await photo(page));

    expectJsonError(await requestStories(request), 401);
    expectJsonError(await sendStory(request, { image: unused }), 401);
    expect(await ownStories(page)).toEqual([image]);
  });

  test('A10.2 a story is saved for 24 hours @T-10.1', async ({ page, browser }) => {
    const grace = await signUpAs(page, `Grace ${uniqueTag()}`);
    const alan = await anotherUser(browser, `Alan ${uniqueTag()}`);
    const id = await userId(page);
    await follow(alan.page, id);
    expect(await storyImages(page.request, id)).toEqual([]);

    const image = await newStory(page);
    for (const reader of [page, alan.page]) {
      expect(await storyImages(reader.request, id)).toEqual([image]);
      const group = (await readStoryGroups(reader.request)).find(({ userId }) => userId === id);
      expect(group?.username).toBe(grace.name);
      const [story] = group?.stories ?? [];
      expect(story?.id).toBeTruthy();
      if (story) expectOneDay(story);
      expect(await (await requestStories(reader.request)).text()).not.toContain(grace.email);
    }
    await alan.context.close();
  });

  test('A10.3 stories are grouped by user @T-10.1', async ({ page, browser }) => {
    await signUpAs(page, `Grace ${uniqueTag()}`);
    const alan = await anotherUser(browser, `Alan ${uniqueTag()}`);
    const [graceId, alanId] = [await userId(page), await userId(alan.page)];
    await follow(page, alanId);
    await follow(alan.page, graceId);

    const order = async (reader: Page) =>
      (await readStoryGroups(reader.request))
        .map(({ userId }) => userId)
        .filter((id) => id === graceId || id === alanId);

    const first = await newStory(page);
    const byAlan = await newStory(alan.page);
    expect(await order(page)).toEqual([alanId, graceId]);
    const second = await newStory(page);

    for (const reader of [page, alan.page]) {
      expect(await storyImages(reader.request, graceId)).toEqual([first, second]);
      expect(await storyImages(reader.request, alanId)).toEqual([byAlan]);
      expect(await order(reader)).toEqual([graceId, alanId]);
    }
    await alan.context.close();
  });

  test('A10.4 a story needs a photo that the user uploaded @T-10.1', async ({ page, browser }) => {
    await signUpAs(page);
    const graces = await uploadFile(page.request, await photo(page));
    const alan = await anotherUser(browser);

    const unknown = graces.replace(/^[\w-]{4}/, (start) => (start === '0000' ? '1111' : '0000'));
    for (const image of [graces, unknown, 'https://pictures.example.com/me.png']) {
      expectRefused(await sendStory(alan.page.request, { image }));
    }
    for (const data of [{ image: '' }, { image: 1 }, { image: null }, {}]) {
      expectJsonError(await sendStory(alan.page.request, data), 400);
    }
    expect(await ownStories(alan.page)).toEqual([]);
    await alan.context.close();
  });

  test('A10.5 a user cannot choose the owner or the lifetime of a story @T-10.1', async ({
    page,
    browser,
  }) => {
    await signUpAs(page, `Grace ${uniqueTag()}`);
    const alan = await anotherUser(browser, `Alan ${uniqueTag()}`);
    const image = await uploadFile(page.request, await photo(page));

    const response = await sendStory(page.request, {
      image,
      userId: await userId(alan.page),
      expiresAt: new Date(Date.now() + 365 * DAY).toISOString(),
    });
    expect(response.status()).toBeLessThan(500);
    expect(await ownStories(alan.page)).toEqual([]);
    expect(await ownStories(page)).toEqual(response.ok() ? [image] : []);
    const id = await userId(page);
    const group = (await readStoryGroups(page.request)).find(({ userId }) => userId === id);
    for (const story of group?.stories ?? []) expectOneDay(story);
    await alan.context.close();
  });
});

test.describe('Epic 10 stories row and upload', () => {
  test('A10.7 the row shows the users who have stories @T-10.2', async ({ page, browser }) => {
    const grace = await signUpAs(page, `Grace ${uniqueTag()}`);
    await openDashboard(page);
    await expect(cardPicture(page)).toBeVisible();
    const picture = await changeAvatar(page);
    await newStory(page);
    await newStory(page);
    const alan = await anotherUser(browser, `Alan ${uniqueTag()}`);
    await follow(alan.page, await userId(page));
    await follow(page, await userId(alan.page));

    await openDashboard(alan.page);
    await expect(addStoryButton(alan.page)).toBeVisible();
    await expect(entryOf(alan.page, grace.name)).toHaveCount(1);
    await expectPicture(entryOf(alan.page, grace.name).getByRole('img').first(), picture);

    await openDashboard(page);
    await expect(yourStory(page)).toBeVisible();
    const others = (await storyEntries(page).allTextContents()).slice(1).join('\n');
    expect(others).not.toContain(grace.name);
    expect(others).not.toContain(alan.name);
    await alan.context.close();
  });

  test('A10.8 choosing a photo shows a preview that can be removed @T-10.2', async ({ page }) => {
    await signUpAs(page);
    await openDashboard(page);
    const dialog = await openStoryDialog(page);

    const expectPreview = async () => {
      await expect(removePhotoButton(dialog)).toBeVisible();
      await expect(selectPhotoButton(dialog)).toBeHidden();
      await expectPictureLoaded(dialog.getByRole('img').last());
      await expect(shareStoryButton(dialog)).toBeEnabled();
    };
    const expectNoPreview = async () => {
      await expect(dialog.getByText(/drag/i).first()).toBeVisible();
      await expect(selectPhotoButton(dialog)).toBeVisible();
      await expect(removePhotoButton(dialog)).toBeHidden();
      await expectUnavailable(shareStoryButton(dialog));
    };

    await expectNoPreview();
    await choosePhoto(page, dialog, {
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('shopping list'),
    });
    await expectNoPreview();

    await choosePhoto(page, dialog, await photo(page));
    await expectPreview();
    await removePhotoButton(dialog).click();
    await expectNoPreview();

    await dropPhoto(page, dialog, {
      name: 'dropped.jpg',
      mimeType: 'image/jpeg',
      buffer: await canvasImage(page, { type: 'image/jpeg' }),
    });
    await expectPreview();
    await dialog.getByRole('button', { name: 'Back', exact: true }).click();
    await expectNoPreview();

    await choosePhoto(page, dialog, await photo(page));
    await expectPreview();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await openStoryDialog(page);
    await expectNoPreview();
    expect(await ownStories(page)).toEqual([]);
  });

  test('A10.9 a shared story reaches the other users @T-10.2', async ({ page, browser }) => {
    test.slow();
    const grace = await signUpAs(page, `Grace ${uniqueTag()}`);
    const alan = await anotherUser(browser, `Alan ${uniqueTag()}`);
    const bob = await anotherUser(browser, `Bob ${uniqueTag()}`);
    await follow(bob.page, await userId(page));
    await follow(bob.page, await userId(alan.page));
    const expectOrder = async (names: string[]) => {
      await expect(yourStory(bob.page)).toContainText(/your story/i);
      for (const name of names) await expect(entryOf(bob.page, name)).toHaveCount(1);
      const entries = await storyEntries(bob.page).allTextContents();
      const places = names.map((name) => entries.findIndex((entry) => entry.includes(name)));
      expect(places[0]).toBeGreaterThan(0);
      expect(places[1]).toBeGreaterThan(places[0] as number);
    };

    await openDashboard(page);
    const navigations = countNavigations(page);
    await shareStory(page);
    expect(navigations()).toBe(0);
    expect(await ownStories(page)).toHaveLength(1);

    await openDashboard(alan.page);
    await shareStory(alan.page);
    await openDashboard(bob.page);
    await expectOrder([alan.name, grace.name]);

    await shareStory(page);
    expect(await ownStories(page)).toHaveLength(2);
    await openDashboard(bob.page);
    await expectOrder([grace.name, alan.name]);
    await alan.context.close();
    await bob.context.close();
  });

  test('A10.10 a story that cannot be shared is not lost @T-10.2', async ({ page }) => {
    test.slow();
    await signUpAs(page);
    await openDashboard(page);
    const dialog = await openStoryDialog(page);

    await choosePhoto(page, dialog, {
      name: 'photo.png',
      mimeType: 'image/png',
      buffer: Buffer.from('This is a text file, not a photo.\n'),
    });
    // The dialog may refuse the file at once, or only after sharing.
    await expect(errorIn(dialog).or(shareStoryButton(dialog)).first()).toBeVisible();
    const share = shareStoryButton(dialog);
    if ((await share.isVisible()) && (await share.isEnabled())) await share.click();
    await expect(errorIn(dialog)).toBeVisible({ timeout: 15_000 });
    await expect(dialog).toBeVisible();

    await clearChosenPhoto(dialog);
    await choosePhoto(page, dialog, await photo(page));
    await expect(share).toBeEnabled();
    await expect(errorIn(dialog)).toHaveCount(0);

    await page.route(UPLOAD, (route) => route.abort('connectionreset'));
    await share.click();
    await expect(errorIn(dialog)).toBeVisible({ timeout: 15_000 });
    await expect(removePhotoButton(dialog)).toBeVisible();
    await page.unrouteAll({ behavior: 'wait' });

    let failures = 0;
    await page.route('**/api/trpc/**', (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      failures += 1;
      return route.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
    });
    await expect(share).toBeEnabled();
    await share.click();
    await expect.poll(() => failures, { timeout: 15_000 }).toBeGreaterThan(0);
    await expect(share).toBeEnabled({ timeout: 15_000 });
    await expect(errorIn(dialog)).toBeVisible();
    await expect(removePhotoButton(dialog)).toBeVisible();
    await page.unrouteAll({ behavior: 'wait' });
    expect(await ownStories(page)).toEqual([]);

    await share.click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });
    expect(await ownStories(page)).toHaveLength(1);
  });

  test('A10.11 a double click never shares twice @T-10.2', async ({ page }) => {
    await signUpAs(page);
    await openDashboard(page);
    let uploads = 0;
    // A slow connection: every request to the API waits a little before it goes out.
    await page.route('**/api/**', async (route) => {
      if (new URL(route.request().url()).pathname === '/api/upload/image') uploads += 1;
      await new Promise((resolve) => setTimeout(resolve, 800));
      await route.continue();
    });

    const dialog = await openStoryDialog(page);
    await choosePhoto(page, dialog, await photo(page));
    await shareStoryButton(dialog).dblclick();
    await expect(dialog).toBeHidden({ timeout: 20_000 });
    // A second request would have left with the first one: let every answer come in.
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(2000);
    await page.unrouteAll({ behavior: 'wait' });
    expect(uploads).toBe(1);
    expect(await ownStories(page)).toHaveLength(1);
  });

  test('A10.12 sharing after the session has ended leads to login @T-10.2', async ({
    page,
    browser,
  }) => {
    await signUpAs(page);
    const id = await userId(page);
    await openDashboard(page);
    const dialog = await openStoryDialog(page);
    await choosePhoto(page, dialog, await photo(page));
    await expect(shareStoryButton(dialog)).toBeEnabled();
    const signOut = await page.request.post('/api/auth/sign-out', {
      data: {},
      headers: { Origin: WEB_URL },
    });
    expect(signOut.ok()).toBe(true);

    await shareStoryButton(dialog).click();
    await expect(page).toHaveURL(/\/login\b/, { timeout: 15_000 });
    const alan = await anotherUser(browser);
    await follow(alan.page, id);
    expect(await storyImages(alan.page.request, id)).toEqual([]);
    await alan.context.close();
  });

  test('A10.13 the story dialog is accessible and fits a small screen @T-10.2', async ({
    page,
  }) => {
    test.slow();
    await signUpAs(page);
    await openDashboard(page);
    await addStoryButton(page).focus();
    await page.keyboard.press('Enter');
    const dialog = storyDialog(page);
    await expect(dialog).toBeVisible();
    await expect.poll(() => hasFocusInside(dialog)).toBe(true);
    await expectAccessible(page);

    await choosePhoto(page, dialog, await photo(page));
    await expect(shareStoryButton(dialog)).toBeEnabled();
    await expectAccessible(page);

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(addStoryButton(page)).toBeFocused();
    await expectAccessible(page);

    await page.setViewportSize(MOBILE);
    await expectFitsMobile(page, await openStoryDialog(page));
  });
});

/** The slideshow stands still for longer than a story lasts: same photo, and its bar is not moving. */
async function expectPaused(
  page: Page,
  viewer: Locator,
  { image, current }: { image: string; current: number },
): Promise<void> {
  // The bar may finish a short transition.
  await page.waitForTimeout(500);
  const bar = progressBars(viewer).nth(current);
  const paused = await drawnBar(page, bar);
  await page.waitForTimeout(8000);
  expect(await shownStory(viewer)).toBe(image);
  expect(await drawnBar(page, bar)).toBe(paused);
}

/** Waits for a photo that the slideshow reaches by itself. */
async function expectNextByItself(viewer: Locator, image: string): Promise<void> {
  await expect.poll(() => shownStory(viewer), { timeout: 12_000, intervals: [100] }).toBe(image);
}

test.describe('Epic 10 story viewer', () => {
  test('A10.14 a user watches the story they have just shared @T-10.3', async ({ page }) => {
    const { name } = await signUpAs(page);
    await openDashboard(page);
    await expect(addStoryButton(page)).toBeVisible();
    await expectUnavailable(openOwnButton(page));

    const navigations = countNavigations(page);
    await shareStory(page);
    const viewer = await openViewer(page, openOwnButton(page));
    // The photo is held during the checks, so that the slideshow cannot end before they are done.
    await holdPhoto(page, viewer);
    expect(navigations()).toBe(0);
    const [image] = await ownStories(page);
    expect(image).toBeTruthy();
    await expectStory(viewer, image as string);
    await expectPictureLoaded(await postPhoto(viewer));
    await expect(viewer.getByText(name).first()).toBeVisible();
    await expect(progressBars(viewer)).toHaveCount(1);

    await releaseMouse(page);
    await closeButton(viewer).click();
    await expect(viewer).toBeHidden();
    await openViewer(page, openOwnButton(page));
    await page.keyboard.press('Escape');
    await expect(viewer).toBeHidden();

    await page.setViewportSize(MOBILE);
    await openViewer(page, openOwnButton(page));
    await holdPhoto(page, viewer);
    await expectFitsMobile(page, viewer);
    await releaseMouse(page);
  });

  test('A10.15 every entry opens the stories of its own user @T-10.3', async ({
    page,
    browser,
  }) => {
    test.slow();
    const alan = await signUpAs(page, `Alan ${uniqueTag()}`);
    const grace = await anotherUser(browser, `Grace ${uniqueTag()}`);
    await openDashboard(grace.page);
    await expect(cardPicture(grace.page)).toBeVisible();
    const picture = await changeAvatar(grace.page);
    const byGrace = await newStory(grace.page);
    // Alan's own group is neither the first nor the last one the server sends.
    const byAlan = await newStory(page);
    const bob = await anotherUser(browser, `Bob ${uniqueTag()}`);
    const byBob = await newStory(bob.page);
    await follow(page, await userId(grace.page));
    await follow(page, await userId(bob.page));

    await openDashboard(page);
    // Each photo is held during the checks, so that the slideshow cannot end before they are done.
    const viewer = await openViewer(page, openEntryButton(page, grace.name));
    await holdPhoto(page, viewer);
    await expectStory(viewer, byGrace);
    await expect(viewer.getByText(grace.name).first()).toBeVisible();
    await expectPicture(authorPicture(viewer), picture);
    await releaseMouse(page);
    await closeButton(viewer).click();
    await expect(viewer).toBeHidden();

    await openViewer(page, openEntryButton(page, bob.name));
    await holdPhoto(page, viewer);
    await expectStory(viewer, byBob);
    await expect(viewer.getByText(bob.name).first()).toBeVisible();
    await releaseMouse(page);
    await closeButton(viewer).click();
    await expect(viewer).toBeHidden();

    await openViewer(page, openOwnButton(page));
    await holdPhoto(page, viewer);
    await expectStory(viewer, byAlan);
    await expect(viewer.getByText(alan.name).first()).toBeVisible();
    await releaseMouse(page);
    await grace.context.close();
    await bob.context.close();
  });

  test('A10.16 the user moves through the stories by hand @T-10.4', async ({ page, browser }) => {
    const { images, open } = await dashboardWithStoriesOfGrace(page, browser, 3);
    const [first, second, third] = images as [string, string, string];
    const viewer = await openViewer(page, open);
    // The photo is held during the checks, so that the slideshow does not go on meanwhile.
    const expectAt = async (image: string, current: number) => {
      await expectStory(viewer, image);
      await holdPhoto(page, viewer);
      await expectProgress(viewer, { current, count: 3 });
      if (current === 0) await expectUnavailable(previousButton(viewer));
      await releaseMouse(page);
    };

    await expectAt(first, 0);
    await nextButton(viewer).click();
    await expectAt(second, 1);
    await previousButton(viewer).click();
    await expectAt(first, 0);

    await nextButton(viewer).click();
    await expectAt(second, 1);
    await nextButton(viewer).click();
    await expectAt(third, 2);
    await nextButton(viewer).click();
    await expectClosedAtOnce(viewer);
    await expect(open).toBeFocused();

    await openViewer(page, open);
    await expectAt(first, 0);
    await nextButton(viewer).click();
    await expectAt(second, 1);
    await closeButton(viewer).click();
    await expect(viewer).toBeHidden();
    await openViewer(page, open);
    await expectAt(first, 0);
  });

  test('A10.17 the stories play by themselves, then the viewer closes @T-10.4', async ({
    page,
    browser,
  }) => {
    test.slow();
    const { images, open } = await dashboardWithStoriesOfGrace(page, browser, 2);
    const [first, second] = images as [string, string];
    let since = Date.now();
    const viewer = await openViewer(page, open);
    await leaveViewer(page);
    await expectStory(viewer, first);
    const start = await drawnBar(page, progressBars(viewer).first());
    await expect.poll(() => drawnBar(page, progressBars(viewer).first())).not.toBe(start);

    // About 5 seconds each; a photo that loads slowly may take longer.
    await expectNextByItself(viewer, second);
    expect(Date.now() - since).toBeGreaterThan(3500);
    since = Date.now();
    await expectProgress(viewer, { current: 1, count: 2 });

    await expect(viewer).toBeHidden({ timeout: 12_000 });
    expect(Date.now() - since).toBeGreaterThan(3500);
    await expect(open).toBeFocused();
  });

  test('A10.18 the slideshow waits only while the photo is held @T-10.4', async ({
    page,
    browser,
  }) => {
    test.slow();
    const { images, open } = await dashboardWithStoriesOfGrace(page, browser, 3);
    const [first, second, third] = images as [string, string, string];
    const viewer = await openViewer(page, open);
    await expectStory(viewer, first);
    await restOnPhoto(page, viewer);
    await expectNextByItself(viewer, second);

    // Released outside the photo.
    await holdPhoto(page, viewer);
    await leaveViewer(page);
    await expectPaused(page, viewer, { image: second, current: 1 });
    await releaseMouse(page);
    await expectNextByItself(viewer, third);

    // Released on the photo.
    await holdPhoto(page, viewer);
    await expectPaused(page, viewer, { image: third, current: 2 });
    await releaseMouse(page);
    await expect(viewer).toBeHidden({ timeout: 12_000 });

    await openViewer(page, open);
    await expectStory(viewer, first);
    const liftFinger = await touchPhoto(page, viewer);
    await expectPaused(page, viewer, { image: first, current: 0 });
    await liftFinger();
    await expectNextByItself(viewer, second);
  });

  test('A10.19 the viewer closes after a single story @T-10.4', async ({ page, browser }) => {
    test.slow();
    const { images, open } = await dashboardWithStoriesOfGrace(page, browser, 1);
    const since = Date.now();
    const viewer = await openViewer(page, open);
    await leaveViewer(page);
    await expectStory(viewer, images[0] as string);
    await expect(progressBars(viewer)).toHaveCount(1);

    await expect(viewer).toBeHidden({ timeout: 12_000 });
    expect(Date.now() - since).toBeGreaterThan(3500);
    await expect(open).toBeFocused();

    await openViewer(page, open);
    await expectStory(viewer, images[0] as string);
    const now = await drawnBar(page, progressBars(viewer).first());
    await expect.poll(() => drawnBar(page, progressBars(viewer).first())).not.toBe(now);
  });

  test('A10.20 the viewer works with the keyboard and a screen reader @T-10.4', async ({
    page,
    browser,
  }) => {
    test.slow();
    const { images, open } = await dashboardWithStoriesOfGrace(page, browser, 2);
    const [first, second] = images as [string, string];
    await open.focus();
    await page.keyboard.press('Enter');
    const viewer = storyViewer(page);
    await expect(viewer).toBeVisible();
    await expect.poll(() => hasFocusInside(viewer)).toBe(true);
    await expectStory(viewer, first);

    await page.keyboard.press('ArrowRight');
    await expectStory(viewer, second);
    await page.keyboard.press('ArrowLeft');
    await expectStory(viewer, first);
    await page.keyboard.press('ArrowRight');
    await expectStory(viewer, second);
    await page.keyboard.press('ArrowRight');
    await expectClosedAtOnce(viewer);
    await expect(open).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(viewer).toBeVisible();
    await expectStory(viewer, first);
    // The scans take longer than a story, so the photo is held meanwhile.
    await holdPhoto(page, viewer);
    await expectAccessible(page);
    expect(await shownStory(viewer), 'the viewer was open during the scans').toBe(first);
    await releaseMouse(page);

    await page.keyboard.press('Escape');
    await expect(viewer).toBeHidden();
    await expect(open).toBeFocused();
  });
});
