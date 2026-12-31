import { randomUUID } from 'node:crypto';

import AxeBuilder from '@axe-core/playwright';
import {
  expect,
  request as requests,
  type APIRequestContext,
  type APIResponse,
  type Browser,
  type Locator,
  type Page,
} from '@playwright/test';

import { PASSWORD, freshEmail } from '../support/auth.ts';
import { WEB_URL } from '../support/urls.ts';
import { follow, sendUsers, sessionUserId, unfollow, userId } from './helpers/api.ts';
import { authorPicture, cardPicture, changeAvatar, expectPicture } from './helpers/avatar.ts';
import {
  comments,
  commentWith,
  confirmDelete,
  expectCount,
  hasFocusInside,
  openComments,
  sendComment,
  submitComment,
} from './helpers/comments.ts';
import {
  createPost,
  expectPictureLoaded,
  photo,
  posts,
  postPhoto,
  postWithCaption,
  signUpAs,
  storedImageUrl,
  uniqueTag,
  waitForFeed,
} from './helpers/posts.ts';
import {
  closeDialog,
  endSession,
  expectNumbers,
  expectOnProfile,
  expectProfileFollowing,
  followButton,
  homeLink,
  listEntry,
  newPost,
  openedPost,
  openList,
  openPost,
  openProfile,
  profileFollow,
  profileHeading,
  profileLink,
  profileUnfollow,
  readList,
  requestUsers,
  tab,
  tile,
} from './helpers/profiles.ts';
import {
  answeredList,
  bookmark,
  expectSaved,
  isSavedInFeed,
  readSaved,
  requestSaved,
  save,
  savedCaptions,
  sendSave,
  suggestions,
} from './helpers/saved.ts';
import { ADULT, registerUser } from './helpers/sign-up.ts';
import {
  addStoryButton,
  drawnBar,
  entryOf,
  expectClosedAtOnce,
  expectProgress,
  expectStory,
  expectUnavailable,
  holdPhoto,
  inRowOrder,
  leaveViewer,
  newStory,
  nextButton,
  openEntryButton,
  openOwnButton,
  openViewer,
  pauseButton,
  pausedButton,
  previousButton,
  progressBars,
  readStoryGroups,
  releaseMouse,
  restOnPhoto,
  sendStory,
  shownStory,
  storedName,
  storyEntries,
  storyViewer,
  uploadFile,
  waitForStories,
} from './helpers/stories.ts';
import { test } from './helpers/test.ts';

// Acceptance scenarios of Epic 12, one test per scenario in epic-12.md (A12.10 is a developer check
// without a test). Locators use only roles, labels and text, so these tests do not depend on our
// markup.

const DESKTOP = { width: 1280, height: 800 };
const MOBILE = { width: 390, height: 844 };
const TRPC = '**/api/trpc/**';

test.use({ viewport: DESKTOP });

interface User {
  page: Page;
  id: string;
  name: string;
  email: string;
}

/** Signs up a user with this first name in the given page. */
async function signUp(page: Page, firstName: string): Promise<User> {
  const user = await signUpAs(page, `${firstName} ${uniqueTag()}`);
  return { page, id: await userId(page), ...user };
}

/** Another user in a browser of their own. `helpers/test.ts` closes it after the test. */
async function anotherUser(browser: Browser, firstName: string): Promise<User> {
  const context = await browser.newContext({ viewport: DESKTOP });
  return signUp(await context.newPage(), firstName);
}

async function openDashboard(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page).toHaveURL('/');
  await waitForStories(page);
}

/** Goes to the feed inside the app, without loading the page again. */
async function goHome(page: Page): Promise<void> {
  await homeLink(page).click();
  await expect(page).toHaveURL('/');
  await waitForStories(page);
}

async function reload(page: Page): Promise<void> {
  await page.reload();
  await page.waitForLoadState('networkidle');
}

function expectJsonError(response: APIResponse, status: number): void {
  expect(response.status()).toBe(status);
  expect(response.headers()['content-type'] ?? '').toContain('application/json');
}

/** An error message with text in it, wherever on the page it is announced. */
const errorMessage = (page: Page): Locator =>
  page.getByRole('alert').filter({ hasText: /\S/ }).first();

const noPosts = (page: Page): Locator => page.getByRole('main').getByText(/no posts yet/i);
const noSaved = (page: Page): Locator => page.getByRole('main').getByText(/no saved posts/i);

/** From now on, the server answers every change with an error. */
async function failChanges(page: Page): Promise<void> {
  await page.route(TRPC, (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 500, contentType: 'application/json', body: '{}' })
      : route.fallback(),
  );
}

/** From now on, reading from this part of the API fails. */
async function failReading(page: Page, part: string): Promise<void> {
  await page.route(TRPC, (route) =>
    route.request().method() === 'GET' && route.request().url().includes(part)
      ? route.abort('connectionreset')
      : route.fallback(),
  );
}

const stopFailing = (page: Page): Promise<void> => page.unrouteAll({ behavior: 'wait' });

/** Counts how often the page itself is loaded from now on. Moving inside the app does not count. */
function countLoads(page: Page): () => number {
  let loads = 0;
  page.on('domcontentloaded', () => (loads += 1));
  return () => loads;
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

async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

// --- What a user reads through the API ------------------------------------------------------

/** The captions in the feed that this user reads, in the order of the answer. */
async function feedCaptions(request: APIRequestContext): Promise<string[]> {
  const feed = await answeredList(await request.get('/api/trpc/posts.findAll'), 'posts');
  return (feed as { caption: string }[]).map(({ caption }) => caption);
}

const storyOwners = async (request: APIRequestContext): Promise<string[]> =>
  (await readStoryGroups(request)).map(({ userId }) => userId).sort();

const requestSuggestions = (request: APIRequestContext): Promise<APIResponse> =>
  request.get('/api/trpc/users.getSuggestedUsers');

async function readSuggestions(
  request: APIRequestContext,
): Promise<{ id: string; name: string }[]> {
  const users = await answeredList(await requestSuggestions(request), 'users');
  return users as { id: string; name: string }[];
}

/** Two more users, so that there is always somebody to suggest. */
async function registerOthers(): Promise<void> {
  for (let added = 0; added < 2; added += 1) {
    const user = await requests.newContext({ baseURL: WEB_URL });
    await registerUser(user);
    await user.dispose();
  }
}

test.describe('Epic 12 feed and stories of followed users', () => {
  test('A12.1 the feed has the posts of followed users and the own ones @T-12.1', async ({
    page,
    browser,
  }) => {
    const alan = await signUp(page, 'Alan');
    const grace = await anotherUser(browser, 'Grace');
    const bob = await anotherUser(browser, 'Bob');
    const byAlan = (await newPost(page)).caption;
    const byGrace = (await newPost(grace.page)).caption;
    await newPost(bob.page);
    expect(await feedCaptions(page.request)).toEqual([byAlan]);

    await follow(page, grace.id);
    expect(await feedCaptions(page.request)).toEqual([byGrace, byAlan]);
    expect(await feedCaptions(grace.page.request)).toEqual([byGrace]);

    await unfollow(page, grace.id);
    expect(await feedCaptions(page.request)).toEqual([byAlan]);
    expect(await readList(page.request, 'getFollowing', alan.id)).toEqual({});
  });

  test('A12.2 the stories are those of followed users and the own ones @T-12.1', async ({
    page,
    browser,
  }) => {
    const alan = await signUp(page, 'Alan');
    const grace = await anotherUser(browser, 'Grace');
    const bob = await anotherUser(browser, 'Bob');
    for (const user of [alan, grace, bob]) await newStory(user.page);
    expect(await storyOwners(page.request)).toEqual([alan.id]);

    await follow(page, grace.id);
    expect(await storyOwners(page.request)).toEqual([alan.id, grace.id].sort());
    expect(await storyOwners(grace.page.request)).toEqual([grace.id]);

    await unfollow(page, grace.id);
    expect(await storyOwners(page.request)).toEqual([alan.id]);
  });

  test('A12.3 suggestions are users whom one does not follow yet @T-12.1', async ({
    page,
    request,
  }) => {
    await registerOthers();
    const alan = await signUp(page, 'Alan');
    const suggested = await readSuggestions(page.request);
    const ids = suggested.map(({ id }) => id);
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).not.toContain(alan.id);
    for (const { name } of suggested) expect(name).toBeTruthy();
    // Every account of these tests has an address at example.com.
    expect(await (await requestSuggestions(page.request)).text()).not.toContain('@example.com');

    const [first] = ids as [string];
    await follow(page, first);
    expect((await readSuggestions(page.request)).map(({ id }) => id)).not.toContain(first);

    expectJsonError(await requestSuggestions(request), 401);
  });

  test('A12.4 a new user who follows nobody sees what to do @T-12.1', async ({ page, browser }) => {
    test.slow();
    const grace = await anotherUser(browser, 'Grace');
    await newPost(grace.page);
    await newStory(grace.page);
    await signUp(page, 'Ada');

    await openDashboard(page);
    await expect(noPosts(page)).toBeVisible();
    await expect(
      page
        .getByRole('main')
        .getByText(/\bfollow\b/i)
        .first(),
    ).toBeVisible();
    await expect(posts(page)).toHaveCount(0);
    await expect(storyEntries(page)).toHaveCount(1);
    await expect(addStoryButton(page)).toBeVisible();
    await expect(errorMessage(page)).toHaveCount(0);
    await expectAccessible(page);

    const loads = countLoads(page);
    const { caption } = await createPost(page);
    await expect(postWithCaption(page, caption)).toBeVisible();
    await expect(posts(page)).toHaveCount(1);
    await expect(noPosts(page)).toHaveCount(0);
    expect(loads()).toBe(0);
  });

  test('A12.5 following fills the feed and unfollowing empties it @T-12.1', async ({
    page,
    browser,
  }) => {
    const grace = await anotherUser(browser, 'Grace');
    const { caption } = await newPost(grace.page);
    await newStory(grace.page);
    await signUp(page, 'Alan');
    await openProfile(page, grace.id, grace.name);
    const loads = countLoads(page);
    const backToGrace = async () => {
      await page.goBack();
      await expectOnProfile(page, grace.id, grace.name);
    };
    const expectFeed = async (following: boolean) => {
      await goHome(page);
      await expect(postWithCaption(page, caption)).toHaveCount(following ? 1 : 0);
      await expect(noPosts(page)).toHaveCount(following ? 0 : 1);
      await expect(entryOf(page, grace.name)).toHaveCount(following ? 1 : 0);
    };

    await expectFeed(false);
    await backToGrace();
    await profileFollow(page).click();
    await expectProfileFollowing(page, true);
    await expectNumbers(page, { followers: 1 });
    await expectFeed(true);
    await backToGrace();
    await profileUnfollow(page).click();
    await expectProfileFollowing(page, false);
    await expectNumbers(page, { followers: 0 });
    await expectFeed(false);
    expect(loads()).toBe(0);
  });

  test('A12.6 the side column suggests real users @T-12.1', async ({ page }) => {
    await registerOthers();
    const alan = await signUp(page, 'Alan');
    await openDashboard(page);
    await expect(suggestions(page).first()).toBeVisible();
    for (const entry of await suggestions(page).all()) {
      await expect(entry.getByRole('img').first()).toBeVisible();
      await expect(followButton(entry)).toBeVisible();
      await expect(entry).not.toContainText(alan.name);
    }

    const loads = countLoads(page);
    const nameOfFirst = async (): Promise<string> => {
      // The name is the first line with text: the picture comes before it, the bio after it.
      // The button may stand on the same line.
      const entry = suggestions(page).first();
      const button = await followButton(entry).innerText();
      const lines = (await entry.innerText()).replace(button, '').split('\n');
      const name = lines.map((line) => line.trim()).find((line) => /[^\W\d_]/.test(line));
      expect(name, 'the entry has a name').toBeTruthy();
      return name as string;
    };
    const visited = await nameOfFirst();
    await profileLink(suggestions(page).first(), visited).click();
    await expect(page).toHaveURL(/\/users\/[^/]+$/);
    await expect(profileHeading(page, visited)).toBeVisible();
    await goHome(page);

    await expect(suggestions(page).first()).toBeVisible();
    const name = await nameOfFirst();
    const sameName = suggestions(page).filter({ hasText: name });
    const before = await sameName.count();
    await followButton(suggestions(page).first()).click();
    await expect
      .poll(async () => Object.values(await readList(page.request, 'getFollowing', alan.id)))
      .toEqual([name]);
    const [followed] = Object.keys(await readList(page.request, 'getFollowing', alan.id));
    expect((await readSuggestions(page.request)).map(({ id }) => id)).not.toContain(followed);
    // Many test users share one name, and another one of them may move up into the list.
    if (before === 1 && !(await readSuggestions(page.request)).some((user) => user.name === name)) {
      await expect(sameName).toHaveCount(0);
    }
    expect(loads()).toBe(0);
  });

  test('A12.7 a follow from the suggestions that fails is not shown as done @T-12.1', async ({
    page,
  }) => {
    await registerOthers();
    const alan = await signUp(page, 'Alan');
    const following = async () =>
      Object.keys(await readList(page.request, 'getFollowing', alan.id)).length;
    await openDashboard(page);
    const first = suggestions(page).first();
    await expect(followButton(first)).toBeVisible();
    const before = await suggestions(page).count();

    await failChanges(page);
    await followButton(first).click();
    await expect(errorMessage(page)).toBeVisible({ timeout: 15_000 });
    await expect(suggestions(page)).toHaveCount(before);
    await expect(followButton(first)).toBeEnabled();
    expect(await following()).toBe(0);
    await stopFailing(page);

    await followButton(first).click();
    await expect.poll(following).toBe(1);
  });

  test('A12.8 a feed that cannot be loaded is not an empty feed @T-12.1', async ({ page }) => {
    // The page may ask again a few times before it gives up.
    test.slow();
    await signUp(page, 'Ada');
    const { caption } = await newPost(page);
    await failReading(page, 'posts.');
    await page.goto('/');
    await expect(errorMessage(page).or(noPosts(page)).first()).toBeVisible({ timeout: 30_000 });
    await expect(noPosts(page)).toHaveCount(0);
    await expect(errorMessage(page)).toBeVisible();
    await stopFailing(page);

    await reload(page);
    await expect(postWithCaption(page, caption)).toBeVisible();
  });

  test('A12.9 a story can be paused without holding the photo @T-12.1', async ({
    page,
    browser,
  }) => {
    test.slow();
    const grace = await anotherUser(browser, 'Grace');
    const [first, second] = [await newStory(grace.page), await newStory(grace.page)];
    await signUp(page, 'Alan');
    await follow(page, grace.id);
    await openDashboard(page);
    const viewer = await openViewer(page, openEntryButton(page, grace.name));
    await leaveViewer(page);
    await expectStory(viewer, first);

    const button = viewer.getByRole('button', { name: /^(pause|play|resume)\b/i });
    const paused = viewer
      .getByRole('button', { name: /^(play|resume)\b/i })
      .or(viewer.getByRole('button', { name: /^pause\b/i, pressed: true }));
    await expect(paused).toHaveCount(0);
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(paused).toBeVisible();

    // The bar may finish a short transition. Then it stands still for longer than a story lasts.
    await page.waitForTimeout(500);
    const bar = progressBars(viewer).first();
    const still = await drawnBar(page, bar);
    await page.waitForTimeout(8000);
    expect(await shownStory(viewer)).toBe(first);
    expect(await drawnBar(page, bar)).toBe(still);
    await expectAccessible(page);

    await expect(button).toBeFocused();
    await page.keyboard.press('Space');
    await expect(paused).toHaveCount(0);
    await expect(button).toBeVisible();
    await expect.poll(() => shownStory(viewer), { timeout: 12_000, intervals: [100] }).toBe(second);
  });
});

test.describe('Epic 12 saved posts API', () => {
  test('A12.11 only signed-in users save posts that exist @T-12.2', async ({ page, request }) => {
    await signUp(page, 'Grace');
    const { id } = await newPost(page);
    expectJsonError(await sendSave(request, { postId: id }), 401);
    expectJsonError(await requestSaved(request), 401);

    // Post ids are UUIDs (roadmap, T-6.3).
    expectJsonError(await sendSave(page.request, { postId: randomUUID() }), 404);
    for (const data of [{ postId: 'not-an-id' }, { postId: 1 }, { postId: null }, {}]) {
      expectJsonError(await sendSave(page.request, data), 400);
    }
    expect(await readSaved(page.request)).toEqual([]);
  });

  test('A12.12 a post is saved and a second time takes it out @T-12.2', async ({
    page,
    browser,
  }) => {
    const grace = await anotherUser(browser, 'Grace');
    const older = await newPost(grace.page);
    const newer = await newPost(grace.page);
    await signUp(page, 'Alan');
    await follow(page, grace.id);
    const { request } = page;
    expect(await savedCaptions(request)).toEqual([]);
    expect(await isSavedInFeed(request, older.caption)).toBe(false);

    await save(page, newer.id);
    await save(page, older.id);
    const saved = await readSaved(request);
    expect(saved.map(({ id }) => id)).toEqual([older.id, newer.id]);
    for (const [index, { caption, image }] of [older, newer].entries()) {
      const post = saved[index];
      expect(post).toMatchObject({ caption, isSaved: true });
      expect(JSON.stringify(post)).toContain(image);
      expect(JSON.stringify(post)).toContain(grace.name);
      expect(JSON.stringify(post)).not.toContain(grace.email);
      expect(await isSavedInFeed(request, caption)).toBe(true);
    }

    await save(page, older.id);
    expect(await savedCaptions(request)).toEqual([newer.caption]);
    expect(await isSavedInFeed(request, older.caption)).toBe(false);
    expect(await isSavedInFeed(request, newer.caption)).toBe(true);
  });

  test('A12.13 saved posts are private @T-12.2', async ({ page, browser }) => {
    await signUp(page, 'Grace');
    const { id, caption } = await newPost(page);
    const alan = await anotherUser(browser, 'Alan');
    await save(alan.page, id);
    expect(await savedCaptions(alan.page.request)).toEqual([caption]);

    expect(await savedCaptions(page.request)).toEqual([]);
    expect(await isSavedInFeed(page.request, caption)).toBe(false);
    const inTheNameOfAlan = { userId: alan.id, id: alan.id, currentUserId: alan.id };
    const asked = await requestSaved(page.request, inTheNameOfAlan);
    expect(asked.status()).toBeLessThan(500);
    expect(await asked.text()).not.toContain(caption);
    if (asked.ok()) expect(await answeredList(asked, 'posts')).toEqual([]);

    const sent = await sendSave(page.request, { ...inTheNameOfAlan, postId: id });
    expect(sent.status()).toBeLessThan(500);
    expect(await savedCaptions(page.request)).toEqual(sent.ok() ? [caption] : []);
    expect(await savedCaptions(alan.page.request)).toEqual([caption]);

    const profile = await requestUsers(page.request, 'getUserProfile', alan.id);
    expect(profile.status()).toBe(200);
    const text = await profile.text();
    for (const secret of [id, caption]) expect(text).not.toContain(secret);
  });

  test('A12.14 many requests at once never save a post twice @T-12.2', async ({ page }) => {
    await signUp(page, 'Grace');
    const { id, caption } = await newPost(page);
    const answers = await Promise.all(
      Array.from({ length: 10 }, () => sendSave(page.request, { postId: id })),
    );
    for (const answer of answers) expect(answer.status()).toBeLessThan(500);

    const saved = await savedCaptions(page.request);
    expect([[], [caption]]).toContainEqual(saved);
    expect(await isSavedInFeed(page.request, caption)).toBe(saved.length === 1);
    await save(page, id);
    expect(await savedCaptions(page.request)).toEqual(saved.length === 1 ? [] : [caption]);
    expect(await isSavedInFeed(page.request, caption)).toBe(saved.length === 0);
  });
});

/** Grace has a post, and this page's user, Alan, follows her. */
async function withPostOfGrace(page: Page, browser: Browser) {
  const grace = await anotherUser(browser, 'Grace');
  const post = await newPost(grace.page);
  const alan = await signUp(page, 'Alan');
  await follow(page, grace.id);
  return { grace, alan, post };
}

async function openSavedTab(page: Page): Promise<void> {
  await tab(page, 'Saved').click();
  await expect(tab(page, 'Saved')).toHaveAttribute('aria-selected', 'true');
}

test.describe('Epic 12 saved posts', () => {
  test('A12.15 a user saves a post in the feed @T-12.2', async ({ page, browser }) => {
    const { grace, post } = await withPostOfGrace(page, browser);
    const other = postWithCaption(page, (await newPost(grace.page)).caption);
    const seen = postWithCaption(page, post.caption);
    await openDashboard(page);
    await expectSaved(seen, false);
    await expectSaved(other, false);
    await page.mouse.move(0, 0);
    const before = await bookmark(seen).screenshot({ animations: 'disabled' });

    for (const saved of [true, false]) {
      const loads = countLoads(page);
      await bookmark(seen).click();
      await expectSaved(seen, saved);
      await expectSaved(other, false);
      // Without the pointer on it, so that this is not only a hover effect.
      await page.mouse.move(0, 0);
      await expect
        .poll(async () =>
          before.equals(await bookmark(seen).screenshot({ animations: 'disabled' })),
        )
        .toBe(!saved);
      await expect.poll(() => savedCaptions(page.request)).toEqual(saved ? [post.caption] : []);
      expect(loads()).toBe(0);
      await reload(page);
      await expectSaved(seen, saved);
      await expectSaved(other, false);
    }
  });

  test('A12.16 the "Saved" tab is only on the own profile @T-12.2', async ({ page, browser }) => {
    const { grace, alan, post } = await withPostOfGrace(page, browser);
    const other = await newPost(grace.page);
    await save(page, post.id);

    await openProfile(page, alan.id, alan.name);
    await openSavedTab(page);
    await expect(tile(page, post.caption)).toHaveCount(1);
    await expectPictureLoaded(tile(page, post.caption).getByRole('img').first());
    await expect(tile(page, other.caption)).toHaveCount(0);

    await openProfile(grace.page, alan.id, alan.name);
    await expect(grace.page.getByText(/no posts yet/i).first()).toBeVisible();
    await expect(tab(grace.page, 'Saved')).toHaveCount(0);
    await expect(grace.page.getByText(post.caption)).toHaveCount(0);
    await expect(tile(grace.page, post.caption)).toHaveCount(0);

    await openProfile(page, grace.id, grace.name);
    await expect(tile(page, post.caption)).toBeVisible();
    await expect(tab(page, 'Saved')).toHaveCount(0);

    await openProfile(grace.page, grace.id, grace.name);
    await openSavedTab(grace.page);
    await expect(noSaved(grace.page)).toBeVisible();
    await expect(tile(grace.page, post.caption)).toHaveCount(0);
  });

  test('A12.17 saving in the dialog and taking out of the tab @T-12.2', async ({
    page,
    browser,
  }) => {
    const { grace, alan, post } = await withPostOfGrace(page, browser);
    await openProfile(page, grace.id, grace.name);
    const loads = countLoads(page);
    const dialog = await openPost(page, post.caption);
    await expectSaved(dialog, false);
    await bookmark(dialog).click();
    await expectSaved(dialog, true);
    await closeDialog(dialog);

    await goHome(page);
    await profileLink(page.getByRole('complementary'), alan.name).click();
    await expectOnProfile(page, alan.id, alan.name);
    await openSavedTab(page);
    await expect(tile(page, post.caption)).toBeVisible();

    await openPost(page, post.caption);
    await expect
      .poll(async () => storedName(await storedImageUrl(await postPhoto(dialog))))
      .toBe(post.image);
    await expect(dialog.getByText(grace.name).first()).toBeVisible();
    await expectSaved(dialog, true);
    await bookmark(dialog).click();
    await expect.poll(() => savedCaptions(page.request)).toEqual([]);
    // The dialog may close by itself, now that the post is gone from the list behind it.
    await page.waitForTimeout(500);
    if (await openedPost(page).isVisible()) await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(noSaved(page)).toBeVisible();
    await expect(tile(page, post.caption)).toHaveCount(0);
    expect(loads()).toBe(0);
  });

  test('A12.18 a saved post stays after unfollowing its author @T-12.2', async ({
    page,
    browser,
  }) => {
    const { grace, alan, post } = await withPostOfGrace(page, browser);
    await save(page, post.id);
    await openDashboard(page);
    await expectSaved(postWithCaption(page, post.caption), true);

    await unfollow(page, grace.id);
    await openDashboard(page);
    await expect(noPosts(page)).toBeVisible();
    await expect(postWithCaption(page, post.caption)).toHaveCount(0);
    await openProfile(page, alan.id, alan.name);
    await openSavedTab(page);
    await expect(tile(page, post.caption)).toBeVisible();
  });

  test('A12.19 a save that fails is taken back and the user is told @T-12.2', async ({
    page,
    browser,
  }) => {
    const { post } = await withPostOfGrace(page, browser);
    await openDashboard(page);
    const seen = postWithCaption(page, post.caption);
    const expectRefused = async (saved: boolean) => {
      await expectSaved(seen, saved);
      await expect(errorMessage(page)).toHaveCount(0);
      await failChanges(page);
      await bookmark(seen).click();
      await expect(errorMessage(page)).toBeVisible({ timeout: 15_000 });
      await expectSaved(seen, saved);
      await stopFailing(page);
    };

    await expectRefused(false);
    await bookmark(seen).click();
    await expectSaved(seen, true);
    await expect.poll(() => savedCaptions(page.request)).toEqual([post.caption]);
    // Also without the first message, so that the second one cannot be taken for it.
    await reload(page);
    await expectRefused(true);
    expect(await savedCaptions(page.request)).toEqual([post.caption]);

    await endSession(page);
    await bookmark(seen).click();
    await expect(page).toHaveURL(/\/login\b/, { timeout: 15_000 });
  });

  test('A12.20 saved posts that cannot be loaded are not "no saved posts" @T-12.2', async ({
    page,
  }) => {
    // The page may ask again a few times before it gives up.
    test.slow();
    const { id, name } = await signUp(page, 'Ada');
    const post = await newPost(page);
    await save(page, post.id);
    await failReading(page, 'posts.getSavedPosts');
    await page.goto(`/users/${id}`);
    await expect(profileHeading(page, name)).toBeVisible();
    await openSavedTab(page);
    await expect(errorMessage(page).or(noSaved(page)).first()).toBeVisible({ timeout: 30_000 });
    await expect(noSaved(page)).toHaveCount(0);
    await expect(errorMessage(page)).toBeVisible();
    await stopFailing(page);

    await reload(page);
    await openSavedTab(page);
    await expect(tile(page, post.caption)).toBeVisible();
  });

  test('A12.21 saving works with the keyboard and on a small screen @T-12.2', async ({ page }) => {
    test.slow();
    const { id, name } = await signUp(page, 'Ada');
    const { caption } = await newPost(page);
    await openDashboard(page);
    const post = postWithCaption(page, caption);
    await expectSaved(post, false);
    await bookmark(post).focus();
    await page.keyboard.press('Enter');
    await expectSaved(post, true);
    await expect.poll(() => savedCaptions(page.request)).toEqual([caption]);
    await expect(bookmark(post)).toBeFocused();
    await expectAccessible(page);

    await openProfile(page, id, name);
    await openSavedTab(page);
    await expect(tile(page, caption)).toBeVisible();
    await expectAccessible(page);

    await page.setViewportSize(MOBILE);
    await expect(tile(page, caption)).toBeVisible();
    await expectNoSidewaysScroll(page);
    await openDashboard(page);
    await bookmark(post).scrollIntoViewIfNeeded();
    await expect(bookmark(post)).toBeInViewport();
    await expectNoSidewaysScroll(page);
  });
});

// --- Long lists -----------------------------------------------------------------------------

/** `<tag>-01`, `<tag>-02` …: no text is part of another one. */
const numbered = (tag: string, count: number): string[] =>
  Array.from({ length: count }, (_, index) => `${tag}-${String(index + 1).padStart(2, '0')}`);

/** This page's user shares posts with these captions through the API, one after the other. */
async function sharePosts(page: Page, captions: string[]): Promise<void> {
  const image = await uploadFile(page.request, await photo(page));
  for (const caption of captions) {
    const response = await page.request.post('/api/trpc/posts.create', {
      data: { image, caption },
      headers: { Origin: WEB_URL },
    });
    expect(response.ok()).toBe(true);
  }
}

/** The numbered captions of this tag that the feed holds at this moment, from top to bottom. */
async function loadedCaptions(page: Page, tag: string): Promise<string[]> {
  const texts = await posts(page).allInnerTexts();
  return texts.flatMap((text) => new RegExp(`${tag}-\\d\\d`).exec(text)?.[0] ?? []);
}

/**
 * Alan is this page's user, follows Grace and has the first part of her 40 posts on the screen.
 * `captions` are hers, newest first.
 */
async function longFeedOfGrace(page: Page, browser: Browser) {
  const grace = await anotherUser(browser, 'Grace');
  const tag = uniqueTag();
  const captions = numbered(tag, 40);
  await sharePosts(grace.page, captions);
  captions.reverse();
  await signUp(page, 'Alan');
  await follow(page, grace.id);
  await openDashboard(page);
  await waitForFeed(page);
  const first = await loadedCaptions(page, tag);
  expect(first.length).toBeGreaterThan(0);
  expect(first.length, 'the feed loads only a part at first').toBeLessThan(captions.length);
  expect(first).toEqual(captions.slice(0, first.length));
  return { grace, tag, captions, first };
}

/** Scrolls down until every one of these posts was there, always newest first and never twice. */
async function expectAllWhileScrolling(page: Page, tag: string, captions: string[]) {
  const seen = new Set<string>();
  await expect
    .poll(
      async () => {
        const loaded = await loadedCaptions(page, tag);
        expect(new Set(loaded).size, 'no post is there twice').toBe(loaded.length);
        expect(loaded, 'newest first').toEqual(captions.filter((one) => loaded.includes(one)));
        for (const caption of loaded) seen.add(caption);
        await posts(page).last().scrollIntoViewIfNeeded();
        await page.keyboard.press('End');
        return seen.size;
      },
      { timeout: 40_000, intervals: [250] },
    )
    .toBe(captions.length);
}

/** One step towards the end of a list: a click on the button for more, or else scrolling. */
async function loadMore(scope: Locator, entries: Locator): Promise<void> {
  const button = scope
    .getByRole('button', { name: /^(load|show|view|see) (more|older|newer|earlier|previous)\b/i })
    .first();
  if (await button.isVisible()) {
    if (await button.isEnabled()) await button.click();
  } else {
    await entries.last().scrollIntoViewIfNeeded();
  }
}

/** Signs up this many users through the API, a few at a time, and lets each of them do something. */
async function signUpCrowd(
  names: string[],
  act: (request: APIRequestContext, id: string) => Promise<void>,
): Promise<string[]> {
  const one = async (name: string): Promise<string> => {
    const request = await requests.newContext({ baseURL: WEB_URL });
    const response = await request.post('/api/auth/sign-up/email', {
      data: { name, email: freshEmail(), password: PASSWORD, ...ADULT },
      headers: { Origin: WEB_URL },
    });
    expect(response.ok()).toBe(true);
    const id = await sessionUserId(request);
    await act(request, id);
    await request.dispose();
    return id;
  };
  const ids: string[] = [];
  for (let start = 0; start < names.length; start += 5) {
    ids.push(...(await Promise.all(names.slice(start, start + 5).map(one))));
  }
  return ids;
}

test.describe('Epic 12 long lists', () => {
  test.slow();

  test('A12.22 the feed loads older posts while scrolling @T-12.3', async ({ page, browser }) => {
    const { tag, captions } = await longFeedOfGrace(page, browser);
    await expectAllWhileScrolling(page, tag, captions);
  });

  test('A12.23 new posts do not disturb a user who is scrolling @T-12.3', async ({
    page,
    browser,
  }) => {
    const { grace, tag, captions } = await longFeedOfGrace(page, browser);
    await sharePosts(grace.page, numbered(uniqueTag(), 3));
    await expectAllWhileScrolling(page, tag, captions);
  });

  test('A12.24 older posts that cannot be loaded can be asked for again @T-12.3', async ({
    page,
    browser,
  }) => {
    const { tag, first, captions } = await longFeedOfGrace(page, browser);
    await failReading(page, 'posts.findAll');
    await expect
      .poll(
        async () => {
          await posts(page).last().scrollIntoViewIfNeeded();
          await page.keyboard.press('End');
          return errorMessage(page).isVisible();
        },
        { timeout: 30_000 },
      )
      .toBe(true);
    const kept = await loadedCaptions(page, tag);
    expect(kept.length).toBeGreaterThanOrEqual(first.length);
    expect(kept.length).toBeLessThan(captions.length);
    await stopFailing(page);

    const again = page.getByRole('main').getByRole('button', { name: /^try again\b/i });
    await again.focus();
    await page.keyboard.press('Enter');
    await expect
      .poll(async () => (await loadedCaptions(page, tag)).length, { timeout: 15_000 })
      .toBeGreaterThan(kept.length);
    const focusIsLost = () =>
      page.evaluate(() => {
        const { activeElement, body, documentElement } = document;
        return !activeElement || activeElement === body || activeElement === documentElement;
      });
    expect(await focusIsLost()).toBe(false);
    await expectAllWhileScrolling(page, tag, captions);

    const wrong = await page.request.get('/api/trpc/posts.findAll', {
      params: { input: JSON.stringify({ cursor: 'nonsense' }) },
    });
    expectJsonError(wrong, 400);
  });

  test('A12.25 a profile has all the posts of its user @T-12.3', async ({ page, browser }) => {
    const grace = await anotherUser(browser, 'Grace');
    const captions = numbered(uniqueTag(), 55);
    await sharePosts(grace.page, captions);
    await signUp(page, 'Alan');
    await openProfile(page, grace.id, grace.name);
    await expectNumbers(page, { posts: 55 });

    const [oldest] = captions as [string];
    await expect
      .poll(
        async () => {
          await page.keyboard.press('End');
          return tile(page, oldest).count();
        },
        { timeout: 40_000, intervals: [250] },
      )
      .toBe(1);
    for (const caption of captions) await expect(tile(page, caption)).toHaveCount(1);
    await openPost(page, oldest);
  });

  test('A12.26 a post with many comments @T-12.3', async ({ page }) => {
    await signUp(page, 'Ada');
    const { id, caption } = await newPost(page);
    const texts = numbered(uniqueTag(), 60);
    for (const text of texts) {
      expect((await sendComment(page.request, { postId: id, text })).status()).toBe(200);
    }
    await openDashboard(page);
    const post = postWithCaption(page, caption);
    await expectCount(post, 60);
    await openComments(post);
    await expect(comments(post).first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expectCount(post, 60);

    const loads = countLoads(page);
    const written = `Nice ${uniqueTag()}`;
    await submitComment(post, written);
    await expect(commentWith(post, written)).toBeVisible();
    await expectCount(post, 61);

    await expect
      .poll(
        async () => {
          const count = await comments(post).count();
          if (count < 61) await loadMore(post, comments(post));
          return count;
        },
        { timeout: 40_000, intervals: [250] },
      )
      .toBe(61);
    const loaded = await comments(post).allInnerTexts();
    for (const text of [...texts, written]) {
      expect(
        loaded.filter((entry) => entry.includes(text)),
        text,
      ).toHaveLength(1);
    }
    await expectCount(post, 61);

    await confirmDelete(page, commentWith(post, written));
    await expect(commentWith(post, written)).toHaveCount(0);
    await expectCount(post, 60);
    expect(loads()).toBe(0);
  });

  test('A12.27 a long list of followers @T-12.3', async ({ page, browser }) => {
    const grace = await anotherUser(browser, 'Grace');
    const names = numbered(`Fan ${uniqueTag()}`, 30);
    await signUpCrowd(names, async (request) => {
      expect((await sendUsers(request, 'follow', { userId: grace.id })).status()).toBe(200);
    });
    await signUp(page, 'Alan');
    await openProfile(page, grace.id, grace.name);
    await expectNumbers(page, { followers: 30 });

    const dialog = await openList(page, 'followers');
    const entries = dialog.getByRole('listitem');
    await expect(entries.first()).toBeVisible();
    await expect
      .poll(
        async () => {
          const count = await entries.count();
          if (count < 30) await loadMore(dialog, entries);
          return count;
        },
        { timeout: 40_000, intervals: [250] },
      )
      .toBe(30);
    for (const name of names) await expect(listEntry(dialog, name)).toHaveCount(1);
  });

  test('A12.28 a user always finds their own story @T-12.3', async ({ page }) => {
    await signUp(page, 'Alan');
    const own = await newStory(page);
    const file = await photo(page);
    const addStory = async (request: APIRequestContext) => {
      const image = await uploadFile(request, file);
      expect((await sendStory(request, { image })).status()).toBe(200);
    };
    const tag = uniqueTag();
    const ids = await signUpCrowd(numbered(`Friend ${tag}`, 29), addStory);
    const last = `Last ${tag}`;
    ids.push(...(await signUpCrowd([last], addStory)));
    for (const id of ids) await follow(page, id);

    await openDashboard(page);
    await expect(entryOf(page, last)).toHaveCount(1);
    const viewer = await openViewer(page, openOwnButton(page));
    await holdPhoto(page, viewer);
    await expectStory(viewer, own);
    await releaseMouse(page);
  });
});

interface Storyteller extends User {
  images: string[];
}

/** Another user, whom this page's user follows, with this many stories. */
async function followedStoryteller(
  page: Page,
  browser: Browser,
  firstName: string,
  count: number,
): Promise<Storyteller> {
  const user = await anotherUser(browser, firstName);
  const images: string[] = [];
  for (let added = 0; added < count; added += 1) images.push(await newStory(user.page));
  await follow(page, user.id);
  return { ...user, images };
}

/**
 * The viewer shows this story of this user at once, and everything around the photo belongs to the
 * same user: the name in the header, the name of the viewer and the progress bars.
 */
async function expectStoryOf(
  viewer: Locator,
  user: Storyteller,
  current: number,
  others: User[],
): Promise<void> {
  await expectStory(viewer, user.images[current] as string);
  await holdPhoto(viewer.page(), viewer);
  await expectProgress(viewer, { current, count: user.images.length });
  await expect(viewer.getByText(user.name).first()).toBeVisible();
  for (const { name } of others.filter(({ id }) => id !== user.id)) {
    await expect(viewer.getByText(name)).toHaveCount(0);
    await expect(viewer).not.toHaveAccessibleName(new RegExp(name));
  }
  await releaseMouse(viewer.page());
}

/** The slideshow stands still for longer than a story lasts: same photo, and its bar is not moving. */
async function expectStandsStill(viewer: Locator, image: string): Promise<void> {
  const page = viewer.page();
  // The bar may finish a short transition.
  await page.waitForTimeout(500);
  const bar = progressBars(viewer).first();
  const still = await drawnBar(page, bar);
  await page.waitForTimeout(8000);
  expect(await shownStory(viewer)).toBe(image);
  expect(await drawnBar(page, bar)).toBe(still);
}

const expectStoryByItself = (viewer: Locator, image: string): Promise<void> =>
  expect.poll(() => shownStory(viewer), { timeout: 12_000, intervals: [100] }).toBe(image);

test.describe('Epic 12 the story viewer goes on to the next user', () => {
  test('A12.29 "Next" goes on to the next user of the row @T-12.4', async ({ page, browser }) => {
    test.slow();
    const alan = { ...(await signUp(page, 'Alan')), images: [await newStory(page)] };
    const grace = await followedStoryteller(page, browser, 'Grace', 2);
    const bob = await followedStoryteller(page, browser, 'Bob', 1);
    await openDashboard(grace.page);
    await expect(cardPicture(grace.page)).toBeVisible();
    const picture = await changeAvatar(grace.page);
    await openDashboard(page);
    const [first, last] = (await inRowOrder(page, [grace, bob])) as [Storyteller, Storyteller];
    const all = [alan, first, last];

    const viewer = await openViewer(page, openOwnButton(page));
    for (const user of all) {
      for (const [current] of user.images.entries()) {
        await expectStoryOf(viewer, user, current, all);
        if (user.id === grace.id) await expectPicture(authorPicture(viewer), picture);
        if (user.id !== alan.id) await expect(viewer).toHaveAccessibleName(new RegExp(user.name));
        await nextButton(viewer).click();
      }
    }
    await expectClosedAtOnce(viewer);
    await expect(openOwnButton(page)).toBeFocused();

    // From the last user of the row nothing comes after, not even the users before.
    await openViewer(page, openEntryButton(page, last.name));
    for (const [current] of last.images.entries()) {
      await expectStoryOf(viewer, last, current, all);
      await nextButton(viewer).click();
    }
    await expectClosedAtOnce(viewer);
    await expect(openEntryButton(page, last.name)).toBeFocused();
  });

  test('A12.30 "Previous" goes back to the last story of the previous user @T-12.4', async ({
    page,
    browser,
  }) => {
    test.slow();
    const alan = { ...(await signUp(page, 'Alan')), images: [await newStory(page)] };
    alan.images.push(await newStory(page));
    const grace = await followedStoryteller(page, browser, 'Grace', 2);
    const bob = await followedStoryteller(page, browser, 'Bob', 2);
    await openDashboard(page);
    const [first, last] = (await inRowOrder(page, [grace, bob])) as [Storyteller, Storyteller];
    const all = [alan, first, last];

    const viewer = await openViewer(page, openEntryButton(page, last.name));
    for (const user of [last, first, alan]) {
      for (const current of [1, 0]) {
        // The viewer opens with the first story of the last user, so that is where the way back starts.
        if (user.id === last.id && current === 1) continue;
        await expectStoryOf(viewer, user, current, all);
        if (user.id === alan.id && current === 0) continue;
        await previousButton(viewer).click();
      }
    }
    await expectUnavailable(previousButton(viewer));
    await nextButton(viewer).click();
    await expectStoryOf(viewer, alan, 1, all);
  });

  test('A12.31 the stories of all users play by themselves @T-12.4', async ({ page, browser }) => {
    test.slow();
    await signUp(page, 'Alan');
    const grace = await followedStoryteller(page, browser, 'Grace', 1);
    const bob = await followedStoryteller(page, browser, 'Bob', 1);
    await openDashboard(page);
    const [first, last] = (await inRowOrder(page, [grace, bob])) as [Storyteller, Storyteller];

    const open = openEntryButton(page, first.name);
    let since = Date.now();
    const viewer = await openViewer(page, open);
    await leaveViewer(page);
    await expectStory(viewer, first.images[0] as string);

    // About 5 seconds each; a photo that loads slowly may take longer.
    await expectStoryByItself(viewer, last.images[0] as string);
    expect(Date.now() - since).toBeGreaterThan(3500);
    since = Date.now();
    await expect(viewer.getByText(last.name).first()).toBeVisible();
    const bar = progressBars(viewer).first();
    const now = await drawnBar(page, bar);
    await expect.poll(() => drawnBar(page, bar)).not.toBe(now);

    await expect(viewer).toBeHidden({ timeout: 12_000 });
    expect(Date.now() - since).toBeGreaterThan(3500);
    await expect(open).toBeFocused();
  });

  test('A12.32 the keyboard goes through the stories of all users @T-12.4', async ({
    page,
    browser,
  }) => {
    test.slow();
    await signUp(page, 'Alan');
    const grace = await followedStoryteller(page, browser, 'Grace', 1);
    const bob = await followedStoryteller(page, browser, 'Bob', 1);
    await openDashboard(page);
    const all = await inRowOrder(page, [grace, bob]);
    const [first, last] = all as [Storyteller, Storyteller];

    const open = openEntryButton(page, first.name);
    await open.focus();
    await page.keyboard.press('Enter');
    const viewer = storyViewer(page);
    await expectStoryOf(viewer, first, 0, all);
    await page.keyboard.press('ArrowRight');
    await expectStoryOf(viewer, last, 0, all);
    await expect.poll(() => hasFocusInside(viewer)).toBe(true);
    await page.keyboard.press('ArrowLeft');
    await expectStoryOf(viewer, first, 0, all);
    await nextButton(viewer).focus();
    await page.keyboard.press('Enter');
    await expectStory(viewer, last.images[0] as string);
    await expect.poll(() => hasFocusInside(viewer)).toBe(true);

    // The scans take longer than a story, so the photo is held meanwhile.
    await holdPhoto(page, viewer);
    await expectAccessible(page);
    expect(await shownStory(viewer), 'the viewer was open during the scans').toBe(last.images[0]);
    await releaseMouse(page);

    await page.keyboard.press('ArrowRight');
    await expectClosedAtOnce(viewer);
    await expect(open).toBeFocused();
  });

  test('A12.33 a pause by the button stays on for the next user @T-12.4', async ({
    page,
    browser,
  }) => {
    test.slow();
    await signUp(page, 'Alan');
    const grace = await followedStoryteller(page, browser, 'Grace', 2);
    const bob = await followedStoryteller(page, browser, 'Bob', 2);
    await openDashboard(page);
    const [first, last] = (await inRowOrder(page, [grace, bob])) as [Storyteller, Storyteller];

    const viewer = await openViewer(page, openEntryButton(page, first.name));
    await pauseButton(viewer).click();
    await expect(pausedButton(viewer)).toBeVisible();
    await nextButton(viewer).click();
    await expectStory(viewer, first.images[1] as string);
    await nextButton(viewer).click();
    await leaveViewer(page);
    await expectStory(viewer, last.images[0] as string);
    await expect(pausedButton(viewer)).toBeVisible();
    await expectStandsStill(viewer, last.images[0] as string);

    await pauseButton(viewer).click();
    await leaveViewer(page);
    await expect(pausedButton(viewer)).toHaveCount(0);
    await expectStoryByItself(viewer, last.images[1] as string);
  });

  test('A12.34 a new story does not move the reader @T-12.4', async ({ page, browser }) => {
    test.slow();
    await signUp(page, 'Alan');
    const users = [];
    for (const name of ['Grace', 'Bob', 'Cleo']) {
      users.push(await followedStoryteller(page, browser, name, 1));
    }
    await openDashboard(page);
    const all = await inRowOrder(page, users);
    const [first, second, last] = all as [Storyteller, Storyteller, Storyteller];
    const order = async () => (await readStoryGroups(page.request)).map(({ userId }) => userId);
    const before = await order();

    const viewer = await openViewer(page, openEntryButton(page, first.name));
    await pauseButton(viewer).click();
    const added = await newStory(last.page);
    expect(await order(), 'the new story changes the order of the row').not.toEqual(before);
    const answer = page.waitForResponse((response) =>
      response.url().includes('stories.getStories'),
    );
    // The user comes back to the tab after ten minutes, when what the page has read is old. The clock
    // stands still from here on, which does not matter while the slideshow is paused.
    await page.clock.setFixedTime(Date.now() + 10 * 60 * 1000);
    await page.evaluate(() =>
      document.dispatchEvent(new Event('visibilitychange', { bubbles: true })),
    );
    await (await answer).finished();
    await page.waitForTimeout(500);

    await expectStoryOf(viewer, first, 0, all);
    await expectUnavailable(previousButton(viewer));
    await nextButton(viewer).click();
    await expectStoryOf(viewer, second, 0, all);
    await nextButton(viewer).click();
    await expect(viewer.getByText(last.name).first()).toBeVisible();
    expect([...last.images, added]).toContain(await shownStory(viewer));
  });

  test('A12.35 the pause button shows "Play" while the photo is held @T-12.4', async ({
    page,
    browser,
  }) => {
    test.slow();
    await signUp(page, 'Alan');
    const grace = await followedStoryteller(page, browser, 'Grace', 1);
    await openDashboard(page);
    const viewer = await openViewer(page, openEntryButton(page, grace.name));
    const button = pauseButton(viewer);
    const look = async () => (await button.screenshot()).toString('base64');

    // Paused by the button, the button shows "Play". The photo is held for every picture, so that
    // the mouse and the focus are in the same place each time.
    await button.click();
    await expect(pausedButton(viewer)).toBeVisible();
    await holdPhoto(page, viewer);
    const play = await look();
    await releaseMouse(page);
    await expect.poll(look).toBe(play);
    await expect(pausedButton(viewer)).toBeVisible();
    await button.click();
    await expect(pausedButton(viewer)).toHaveCount(0);
    await restOnPhoto(page, viewer);
    await expect.poll(look).not.toBe(play);
    const pause = await look();

    await holdPhoto(page, viewer);
    await expect.poll(look).toBe(play);
    await expect(button).toHaveAccessibleName(/^pause\b/i);
    await expect(pausedButton(viewer)).toHaveCount(0);
    await releaseMouse(page);
    await expect.poll(look).toBe(pause);
    await expect(pausedButton(viewer)).toHaveCount(0);
  });
});
