import AxeBuilder from '@axe-core/playwright';
import { expect, type APIResponse, type Browser, type Locator, type Page } from '@playwright/test';

import { authorPicture, cardPicture, changeAvatar, expectPicture } from './helpers/avatar.ts';
import {
  askToDelete,
  commentButton,
  commentField,
  commentWith,
  confirmDelete,
  deleteButton,
  deleteDialog,
  expectComments,
  expectCount,
  hasFocusInside,
  openComments,
  sendButton,
  sendComment,
  submitComment,
} from './helpers/comments.ts';
import { expectShown, heart, sendLike } from './helpers/likes.ts';
import {
  expectPictureLoaded,
  postPhoto,
  postWithCaption,
  signUpAs,
  storedImageUrl,
  uniqueTag,
} from './helpers/posts.ts';
import {
  closeDialog,
  closeDialogButton,
  editControls,
  editDialog,
  editField,
  endSession,
  expectEntries,
  expectFollowing,
  expectNumbers,
  expectOnProfile,
  expectProfileFollowing,
  expectTileNumbers,
  follow,
  followButton,
  homeLink,
  listButton,
  listDialog,
  listEntry,
  newPost,
  numberLines,
  openEditProfile,
  openedPost,
  openList,
  openPost,
  openProfile,
  profileFollow,
  profileHeading,
  profileLink,
  profilePicture,
  profileUnfollow,
  readList,
  readProfile,
  requestUsers,
  saveButton,
  sendUsers,
  tab,
  tile,
  unfollowButton,
  userId,
} from './helpers/profiles.ts';
import {
  newStory,
  openEntryButton,
  openViewer,
  storedName,
  waitForStories,
} from './helpers/stories.ts';
import { test } from './helpers/test.ts';

// Acceptance scenarios of Epic 11, one test per scenario in epic-11.md. Locators use only roles,
// labels and text, so these tests do not depend on our markup.

const DESKTOP = { width: 1280, height: 800 };
const MOBILE = { width: 390, height: 844 };
const TRPC = '**/api/trpc/**';
const MAX_BIO = 150;
/** A user id that nobody has. */
const NOBODY = 'nobodyHasThisUserId0000000000000';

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

async function reload(page: Page): Promise<void> {
  await page.reload();
  await page.waitForLoadState('networkidle');
}

async function addComment(page: Page, postId: string, text: string): Promise<void> {
  expect((await sendComment(page.request, { postId, text })).status()).toBe(200);
}

async function like(page: Page, postId: string): Promise<void> {
  expect((await sendLike(page.request, { postId })).status()).toBe(200);
}

const newText = (): string => `Nice ${uniqueTag()}`;

function expectJsonError(response: APIResponse, ...statuses: number[]): void {
  expect(statuses).toContain(response.status());
  expect(response.headers()['content-type'] ?? '').toContain('application/json');
}

/** An error message with text in it, wherever on the page it is announced. */
const errorMessage = (page: Page): Locator =>
  page.getByRole('alert').filter({ hasText: /\S/ }).first();

/** From now on, changes fail: the server answers with an error, or the connection breaks. */
async function failChanges(page: Page, how: 'error' | 'connection' = 'error'): Promise<void> {
  await page.route(TRPC, (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    if (how === 'connection') return route.abort('connectionreset');
    return route.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
  });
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

async function expectFitsMobile(page: Page, dialog: Locator): Promise<void> {
  // An opening animation may still move the dialog.
  await expect
    .poll(async () => {
      const box = await dialog.boundingBox();
      if (box === null || box.x < 0 || box.y < 0) return false;
      return box.x + box.width <= MOBILE.width && box.y + box.height <= MOBILE.height;
    })
    .toBe(true);
  await expectNoSidewaysScroll(page);
}

async function expectPhoto(dialog: Locator, image: string): Promise<void> {
  await expect
    .poll(async () => storedName(await storedImageUrl(await postPhoto(dialog))))
    .toBe(image);
}

test.describe('Epic 11 users API', () => {
  test('A11.1 following needs a session @T-11.1', async ({ page, browser, request }) => {
    const grace = await signUp(page, 'Grace');
    const alan = await anotherUser(browser, 'Alan');
    await follow(alan.page, grace.id);

    for (const change of ['follow', 'unfollow'] as const) {
      expectJsonError(await sendUsers(request, change, { userId: grace.id }), 401);
    }
    for (const list of ['getFollowers', 'getFollowing'] as const) {
      expectJsonError(await requestUsers(request, list, grace.id), 401);
    }
    expect(await readList(page.request, 'getFollowers', grace.id)).toEqual({
      [alan.id]: alan.name,
    });
  });

  test('A11.2 a follow has a direction @T-11.1', async ({ page, browser }) => {
    const grace = await signUp(page, 'Grace');
    const alan = await anotherUser(browser, 'Alan');
    const bob = await anotherUser(browser, 'Bob');
    const everybody = [grace, alan, bob];
    const names = (...users: User[]) => Object.fromEntries(users.map(({ id, name }) => [id, name]));
    const expectLists = async (user: User, followers: User[], following: User[]) => {
      for (const { page: reader } of everybody) {
        const { request } = reader;
        expect(await readList(request, 'getFollowers', user.id)).toEqual(names(...followers));
        expect(await readList(request, 'getFollowing', user.id)).toEqual(names(...following));
      }
    };
    await expectLists(grace, [], []);

    await follow(alan.page, grace.id);
    await follow(bob.page, grace.id);
    await expectLists(grace, [alan, bob], []);
    await expectLists(alan, [], [grace]);
    for (const list of ['getFollowers', 'getFollowing'] as const) {
      const answer = await (await requestUsers(bob.page.request, list, grace.id)).text();
      for (const { email } of everybody) expect(answer).not.toContain(email);
    }

    await follow(grace.page, alan.id);
    const unfollow = await sendUsers(bob.page.request, 'unfollow', { userId: grace.id });
    expect(unfollow.status()).toBe(200);
    await expectLists(grace, [alan], [alan]);
    await expectLists(bob, [], []);
  });

  test('A11.3 follows that make no sense are refused @T-11.1', async ({ page, browser }) => {
    const grace = await signUp(page, 'Grace');
    const alan = await anotherUser(browser, 'Alan');
    const { request } = alan.page;

    expectJsonError(await sendUsers(request, 'follow', { userId: alan.id }), 400);
    await follow(alan.page, grace.id);
    expectJsonError(await sendUsers(request, 'follow', { userId: grace.id }), 409);
    expect(await readList(request, 'getFollowers', grace.id)).toEqual({ [alan.id]: alan.name });

    expect((await sendUsers(request, 'unfollow', { userId: grace.id })).status()).toBe(200);
    expectJsonError(await sendUsers(request, 'unfollow', { userId: grace.id }), 400, 404, 409);
    expect(await readList(request, 'getFollowers', grace.id)).toEqual({});

    expectJsonError(await sendUsers(request, 'follow', { userId: NOBODY }), 404);
    for (const data of [{}, { userId: 1 }, { userId: null }]) {
      expectJsonError(await sendUsers(request, 'follow', data), 400);
      expectJsonError(await sendUsers(request, 'unfollow', data), 400);
    }
    expect(await readList(request, 'getFollowing', alan.id)).toEqual({});
  });

  test('A11.4 many requests at once, or in the name of someone else @T-11.1', async ({
    page,
    browser,
  }) => {
    const grace = await signUp(page, 'Grace');
    const alan = await anotherUser(browser, 'Alan');
    const bob = await anotherUser(browser, 'Bob');
    const { request } = alan.page;

    const answers = await Promise.all(
      Array.from({ length: 10 }, () => sendUsers(request, 'follow', { userId: grace.id })),
    );
    const statuses = answers.map((answer) => answer.status());
    expect(statuses.filter((status) => status === 200)).toHaveLength(1);
    expect(statuses.filter((status) => status >= 500)).toEqual([]);
    expect(await readList(request, 'getFollowers', grace.id)).toEqual({ [alan.id]: alan.name });

    const response = await sendUsers(request, 'follow', {
      userId: bob.id,
      followerId: grace.id,
      followingId: grace.id,
      currentUserId: grace.id,
    });
    expect(response.status()).toBeLessThan(500);
    expect(await readList(request, 'getFollowing', grace.id)).toEqual({});
    expect(await readList(request, 'getFollowers', bob.id)).toEqual(
      response.ok() ? { [alan.id]: alan.name } : {},
    );
  });

  test('A11.5 a profile has the right numbers for the user who asks @T-11.2', async ({
    page,
    browser,
    request,
  }) => {
    const grace = await signUp(page, 'Grace');
    const alan = await anotherUser(browser, 'Alan');
    const bob = await anotherUser(browser, 'Bob');
    await newPost(page);
    await newPost(page);
    await follow(alan.page, grace.id);

    const numbers = { postCount: 2, followerCount: 1, followingCount: 0 };
    for (const { reader, isFollowing } of [
      { reader: alan, isFollowing: true },
      { reader: bob, isFollowing: false },
    ]) {
      const profile = await readProfile(reader.page.request, grace.id);
      expect(profile).toMatchObject({ id: grace.id, name: grace.name, ...numbers, isFollowing });
      expect(profile.bio ?? '').toBe('');
      expect(profile.website ?? '').toBe('');
      expect(JSON.stringify(profile)).not.toContain(grace.email);
    }
    expect(await readProfile(page.request, alan.id)).toMatchObject({
      id: alan.id,
      name: alan.name,
      postCount: 0,
      followerCount: 0,
      followingCount: 1,
      isFollowing: false,
    });

    expectJsonError(await requestUsers(page.request, 'getUserProfile', NOBODY), 404);
    expectJsonError(await requestUsers(request, 'getUserProfile', grace.id), 401);
  });

  test('A11.6 the server checks a changed profile @T-11.6', async ({ page, browser, request }) => {
    const grace = await signUp(page, 'Grace');
    const alan = await anotherUser(browser, 'Alan');
    const change = (data: Record<string, unknown>) =>
      sendUsers(page.request, 'updateProfile', data);
    const website = 'https://grace.example.com/';
    const name = `Grace ${uniqueTag()}`;
    expect((await change({ name, bio: 'Hello', website })).status()).toBe(200);

    const bio = 'b'.repeat(MAX_BIO);
    expect((await change({ bio })).status()).toBe(200);
    const saved = { id: grace.id, name, bio, website };
    expect(await readProfile(page.request, grace.id)).toMatchObject(saved);

    for (const wrong of [
      { bio: 'b'.repeat(MAX_BIO + 1) },
      { name: '' },
      { name: '   ' },
      { website: 'not a website' },
      { website: 'javascript:alert(1)' },
    ]) {
      expectJsonError(await change(wrong), 400);
    }
    expectJsonError(await sendUsers(request, 'updateProfile', { bio: 'Hi' }), 401);
    expect(await readProfile(page.request, grace.id)).toMatchObject(saved);

    const before = await readProfile(page.request, alan.id);
    const response = await change({ bio: 'Mine', userId: alan.id, id: alan.id });
    expect(response.status()).toBeLessThan(500);
    expect(await readProfile(page.request, alan.id)).toEqual(before);
    expect(await readProfile(page.request, grace.id)).toMatchObject(
      response.ok() ? { ...saved, bio: 'Mine' } : saved,
    );
  });
});

/** Alan is this page's user and has opened the profile of Grace. */
async function onProfileOfGrace(
  page: Page,
  browser: Browser,
  prepare?: (grace: User, alan: User) => Promise<void>,
): Promise<{ grace: User; alan: User }> {
  const grace = await anotherUser(browser, 'Grace');
  const alan = await signUp(page, 'Alan');
  await prepare?.(grace, alan);
  await openProfile(page, grace.id, grace.name);
  return { grace, alan };
}

test.describe('Epic 11 profile page', () => {
  test('A11.7 a profile shows who the user is @T-11.3', async ({ page, browser }) => {
    const grace = await anotherUser(browser, 'Grace');
    const alan = await anotherUser(browser, 'Alan');
    await openDashboard(grace.page);
    await expect(cardPicture(grace.page)).toBeVisible();
    const picture = await changeAvatar(grace.page);
    await newPost(grace.page);
    await newPost(grace.page);
    await follow(alan.page, grace.id);
    await signUp(page, 'Bob');

    await openProfile(page, grace.id, grace.name);
    await expectPicture(profilePicture(page), picture);
    await expectPictureLoaded(profilePicture(page));
    await expectNumbers(page, { posts: 2, followers: 1, following: 0 });
    await expectProfileFollowing(page, false);
    await expect(page.getByText(grace.email)).toHaveCount(0);

    await openProfile(page, alan.id, alan.name);
    await expect(profilePicture(page)).toBeVisible();
    await expectNumbers(page, { posts: 0, followers: 0, following: 1 });
  });

  test('A11.8 a user follows and unfollows from the profile @T-11.3', async ({ page, browser }) => {
    await onProfileOfGrace(page, browser);
    const expectState = async (following: boolean) => {
      await expectProfileFollowing(page, following);
      await expectNumbers(page, { followers: following ? 1 : 0, following: 0 });
    };
    await expectState(false);

    for (const following of [true, false]) {
      const loads = countLoads(page);
      await (following ? profileFollow(page) : profileUnfollow(page)).click();
      await expectState(following);
      expect(loads()).toBe(0);
      await reload(page);
      await expectState(following);
    }
  });

  test('A11.9 nobody can follow themselves @T-11.3', async ({ page }) => {
    const { id, name } = await signUp(page, 'Ada');
    await openProfile(page, id, name);
    await expectNumbers(page, { posts: 0, followers: 0, following: 0 });
    await expect(profileFollow(page)).toHaveCount(0);
    await expect(profileUnfollow(page)).toHaveCount(0);
  });

  test('A11.10 a follow that fails is not shown as done @T-11.3', async ({ page, browser }) => {
    await onProfileOfGrace(page, browser);
    await failChanges(page, 'connection');
    await profileFollow(page).click();
    await expect(errorMessage(page)).toBeVisible({ timeout: 15_000 });
    await expectProfileFollowing(page, false);
    await expectNumbers(page, { followers: 0 });
    await stopFailing(page);

    await profileFollow(page).click();
    await expectProfileFollowing(page, true);
    await expectNumbers(page, { followers: 1 });

    // Without the first message, so that the second one cannot be taken for it.
    await reload(page);
    await expect(errorMessage(page)).toHaveCount(0);
    await failChanges(page);
    await profileUnfollow(page).click();
    await expect(errorMessage(page)).toBeVisible({ timeout: 15_000 });
    await expectProfileFollowing(page, true);
    await expectNumbers(page, { followers: 1 });
    await stopFailing(page);
    await reload(page);
    await expectProfileFollowing(page, true);
    await expectNumbers(page, { followers: 1 });
  });

  test('A11.11 a double click on "Follow" leaves no mess @T-11.3', async ({ page, browser }) => {
    const { grace, alan } = await onProfileOfGrace(page, browser);
    await page.route(TRPC, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      await route.continue();
    });
    await profileFollow(page).dblclick();
    // Let every answer come in, also of what is read again after the change.
    await page.waitForTimeout(3000);
    await page.waitForLoadState('networkidle');
    await stopFailing(page);
    await expect(errorMessage(page)).toHaveCount(0);

    const followers = await readList(page.request, 'getFollowers', grace.id);
    const following = alan.id in followers;
    for (const again of [false, true]) {
      if (again) await reload(page);
      await expectProfileFollowing(page, following);
      await expectNumbers(page, { followers: following ? 1 : 0 });
    }
  });

  test('A11.12 profiles that cannot be shown @T-11.3', async ({ page, browser }) => {
    test.slow();
    const { grace } = await onProfileOfGrace(page, browser);
    await page.goto(`/users/${NOBODY}`);
    // The page may ask again a few times before it gives up.
    await expect(
      page.getByText(/not found|could ?n.t be found|does ?n.t exist|does not exist/i).first(),
    ).toBeVisible({ timeout: 30_000 });
    await expect(profileFollow(page)).toHaveCount(0);
    await expect(numberLines(page)).toHaveCount(0);

    const visitor = await (await browser.newContext()).newPage();
    await visitor.goto(`/users/${grace.id}`);
    await expect(visitor).toHaveURL(/\/login\b/, { timeout: 15_000 });

    await openProfile(page, grace.id, grace.name);
    await endSession(page);
    await profileFollow(page).click();
    await expect(page).toHaveURL(/\/login\b/, { timeout: 15_000 });
    expect(await readList(grace.page.request, 'getFollowers', grace.id)).toEqual({});
  });
});

test.describe('Epic 11 posts on the profile', () => {
  test('A11.13 the profile shows the posts of the user in a grid @T-11.4', async ({
    page,
    browser,
  }) => {
    const captions: string[] = [];
    let other = '';
    await onProfileOfGrace(page, browser, async (grace, alan) => {
      for (let added = 0; added < 4; added += 1) {
        const post = await newPost(grace.page);
        captions.unshift(post.caption);
        if (added !== 1) continue;
        await like(grace.page, post.id);
        await like(alan.page, post.id);
        for (let written = 0; written < 3; written += 1) {
          await addComment(alan.page, post.id, newText());
        }
      }
      other = (await newPost(alan.page)).caption;
    });

    await expect(tab(page, 'Posts')).toHaveAttribute('aria-selected', 'true');
    const boxes: { x: number; y: number }[] = [];
    for (const caption of captions) {
      await expect(tile(page, caption)).toHaveCount(1);
      await expectPictureLoaded(tile(page, caption).getByRole('img').first());
    }
    await expect(tile(page, other)).toHaveCount(0);
    await page.evaluate(() => window.scrollTo(0, 0));
    for (const caption of captions) {
      const box = await tile(page, caption).boundingBox();
      expect(box, 'the post is on the page').not.toBeNull();
      if (box) boxes.push(box);
    }
    const [first, second, third, fourth] = boxes as [
      { x: number; y: number },
      { x: number; y: number },
      { x: number; y: number },
      { x: number; y: number },
    ];
    expect(Math.abs(second.y - first.y)).toBeLessThan(2);
    expect(Math.abs(third.y - first.y)).toBeLessThan(2);
    expect(second.x).toBeGreaterThan(first.x);
    expect(third.x).toBeGreaterThan(second.x);
    expect(fourth.y).toBeGreaterThan(first.y + 2);
    expect(Math.abs(fourth.x - first.x)).toBeLessThan(2);

    // The second post of four is the third one from the top.
    await expectTileNumbers(page, captions[2] as string, { likes: 2, comments: 3 });
  });

  test('A11.14 empty tabs say so @T-11.4', async ({ page }) => {
    const { id, name } = await signUp(page, 'Ada');
    await openProfile(page, id, name);
    const noPosts = page.getByText(/no posts yet/i).first();
    const noSaved = page.getByText(/no saved posts/i).first();
    await expect(noPosts).toBeVisible();
    await expect(noSaved).toBeHidden();

    await tab(page, 'Saved').click();
    await expect(tab(page, 'Saved')).toHaveAttribute('aria-selected', 'true');
    await expect(noSaved).toBeVisible();
    await expect(noPosts).toBeHidden();

    await page.keyboard.press('ArrowLeft');
    await expect(tab(page, 'Posts')).toHaveAttribute('aria-selected', 'true');
    await expect(noPosts).toBeVisible();
    await expect(noSaved).toBeHidden();
  });

  test('A11.15 posts that cannot be loaded are not "no posts" @T-11.4', async ({
    page,
    browser,
  }) => {
    // The page may ask again a few times before it gives up.
    test.slow();
    const grace = await anotherUser(browser, 'Grace');
    const { caption } = await newPost(grace.page);
    await signUp(page, 'Alan');
    await failReading(page, 'posts.');

    await page.goto(`/users/${grace.id}`);
    const noPosts = page.getByText(/no posts yet/i);
    await expect(errorMessage(page).or(noPosts).first()).toBeVisible({ timeout: 30_000 });
    await expect(noPosts).toHaveCount(0);
    await expect(errorMessage(page)).toBeVisible();
    await stopFailing(page);

    await reload(page);
    await expect(tile(page, caption)).toBeVisible();
  });

  test('A11.16 the profile is accessible and fits a small screen @T-11.4', async ({
    page,
    browser,
  }) => {
    test.slow();
    let caption = '';
    await onProfileOfGrace(page, browser, async (grace) => {
      caption = (await newPost(grace.page)).caption;
    });
    await expect(tile(page, caption)).toBeVisible();
    await expectAccessible(page);

    await profileFollow(page).focus();
    await page.keyboard.press('Enter');
    await expectProfileFollowing(page, true);
    await expect(profileUnfollow(page)).toBeFocused();

    await page.setViewportSize(MOBILE);
    await expect(profileUnfollow(page)).toBeInViewport();
    await expectNumbers(page, { posts: 1, followers: 1, following: 0 });
    await expect(tile(page, caption)).toBeVisible();
    await expectNoSidewaysScroll(page);

    const context = await browser.newContext({ viewport: DESKTOP });
    const long = await context.newPage();
    const { name } = await signUpAs(long, `W${uniqueTag()}${'w'.repeat(51)}`);
    await openProfile(page, await userId(long), name);
    await expect(profileFollow(page)).toBeInViewport();
    await expectNoSidewaysScroll(page);
  });
});

test.describe('Epic 11 post dialog', () => {
  test('A11.17 a post of the profile opens in a dialog @T-11.5', async ({ page, browser }) => {
    const text = newText();
    const posts = { first: { caption: '', image: '' }, second: { caption: '', image: '' } };
    const { grace } = await onProfileOfGrace(page, browser, async (grace, alan) => {
      const first = await newPost(grace.page);
      posts.first = first;
      posts.second = await newPost(grace.page);
      await addComment(alan.page, first.id, text);
    });

    const dialog = await openPost(page, posts.first.caption);
    await expectPhoto(dialog, posts.first.image);
    await expectPictureLoaded(await postPhoto(dialog));
    await expect(dialog.getByText(grace.name).first()).toBeVisible();
    // Relative ("just now", "2 minutes ago") or a date with its year.
    await expect(dialog.getByText(/\b(ago|now|today)\b|\b\d{4}\b/i).first()).toBeVisible();
    await expectShown(dialog, { likes: 0, isLiked: false });
    await expectComments(dialog, [text]);
    await closeDialog(dialog);
    await expectOnProfile(page, grace.id, grace.name);

    await openPost(page, posts.second.caption);
    await expectPhoto(dialog, posts.second.image);
    await expectComments(dialog, []);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  });

  test('A11.18 likes in the dialog @T-11.5', async ({ page, browser }) => {
    let caption = '';
    await onProfileOfGrace(page, browser, async (grace) => {
      caption = (await newPost(grace.page)).caption;
    });
    const loads = countLoads(page);
    const dialog = await openPost(page, caption);
    await expectShown(dialog, { likes: 0, isLiked: false });
    await heart(dialog).click();
    await expectShown(dialog, { likes: 1, isLiked: true });
    await closeDialog(dialog);
    await expectTileNumbers(page, caption, { likes: 1, comments: 0 });
    expect(loads()).toBe(0);

    await reload(page);
    await openPost(page, caption);
    await expectShown(dialog, { likes: 1, isLiked: true });
    await heart(dialog).click();
    await expectShown(dialog, { likes: 0, isLiked: false });
  });

  test('A11.19 comments in the dialog @T-11.5', async ({ page, browser }) => {
    let caption = '';
    const [byGrace, byAlan] = [newText(), newText()];
    const { alan } = await onProfileOfGrace(page, browser, async (grace) => {
      const post = await newPost(grace.page);
      caption = post.caption;
      await addComment(grace.page, post.id, byGrace);
    });
    const loads = countLoads(page);
    const dialog = await openPost(page, caption);
    await expectComments(dialog, [byGrace]);
    await expect(deleteButton(commentWith(dialog, byGrace))).toHaveCount(0);
    await expect(sendButton(dialog)).toBeDisabled();

    await submitComment(dialog, byAlan);
    await expectComments(dialog, [byGrace, byAlan]);
    await expect(commentField(dialog)).toHaveValue('');
    await expect(commentWith(dialog, byAlan).getByText(alan.name).first()).toBeVisible();
    await closeDialog(dialog);
    await expectTileNumbers(page, caption, { likes: 0, comments: 2 });

    await openPost(page, caption);
    await expectComments(dialog, [byGrace, byAlan]);
    await confirmDelete(page, commentWith(dialog, byAlan));
    await expect(deleteDialog(page)).toBeHidden();
    await expect(dialog).toBeVisible();
    await expectComments(dialog, [byGrace]);
    expect(loads()).toBe(0);

    await reload(page);
    await openPost(page, caption);
    await expectComments(dialog, [byGrace]);
  });

  test('A11.20 a like that fails is taken back and the user is told @T-11.5', async ({
    page,
    browser,
  }) => {
    let caption = '';
    await onProfileOfGrace(page, browser, async (grace, alan) => {
      caption = (await newPost(grace.page)).caption;
      await follow(alan.page, grace.id);
    });
    const expectRefused = async (post: Locator) => {
      await expect(errorMessage(page)).toHaveCount(0);
      await failChanges(page);
      await heart(post).click();
      await expect(errorMessage(page)).toBeVisible({ timeout: 15_000 });
      await expectShown(post, { likes: 0, isLiked: false });
      await stopFailing(page);
    };

    await expectRefused(await openPost(page, caption));
    await openDashboard(page);
    const post = postWithCaption(page, caption);
    await expectShown(post, { likes: 0, isLiked: false });
    await expectRefused(post);
    await heart(post).click();
    await expectShown(post, { likes: 1, isLiked: true });
  });

  test('A11.21 a feed that is read again does not confuse a pending like @T-11.5', async ({
    page,
  }) => {
    await signUp(page, 'Ada');
    const second = await newPost(page);
    const first = await newPost(page);
    await openDashboard(page);
    const [slow, quick] = [first, second].map(({ caption }) => postWithCaption(page, caption)) as [
      Locator,
      Locator,
    ];
    await expectShown(slow, { likes: 0, isLiked: false });

    let answer = () => {};
    const held = new Promise<void>((resolve) => (answer = resolve));
    let asked = false;
    await page.route(TRPC, async (route) => {
      const request = route.request();
      if (request.method() !== 'POST' || !request.postData()?.includes(first.id)) {
        return route.fallback();
      }
      asked = true;
      await held;
      return route.fulfill({ status: 500, contentType: 'application/json', body: '{}' });
    });

    await heart(slow).click();
    await expect.poll(() => asked).toBe(true);
    await expectShown(slow, { likes: 1, isLiked: true });
    await heart(quick).click();
    await expectShown(quick, { likes: 1, isLiked: true });
    // Time for the feed to be read again.
    await page.waitForTimeout(1500);
    await expectShown(slow, { likes: 1, isLiked: true });
    await expectShown(quick, { likes: 1, isLiked: true });

    const loads = countLoads(page);
    answer();
    await expect(errorMessage(page)).toBeVisible({ timeout: 15_000 });
    await expectShown(slow, { likes: 0, isLiked: false });
    await page.waitForTimeout(1500);
    await expectShown(slow, { likes: 0, isLiked: false });
    await expectShown(quick, { likes: 1, isLiked: true });
    expect(loads()).toBe(0);
  });

  test('A11.22 the post dialog works with the keyboard and on a small screen @T-11.5', async ({
    page,
    browser,
  }) => {
    test.slow();
    let caption = '';
    const [text, onMobile] = [newText(), newText()];
    await onProfileOfGrace(page, browser, async (grace, alan) => {
      const post = await newPost(grace.page);
      caption = post.caption;
      await addComment(alan.page, post.id, text);
    });
    await tile(page, caption).focus();
    await page.keyboard.press('Enter');
    const dialog = openedPost(page);
    await expect(dialog).toBeVisible();
    await expect.poll(() => hasFocusInside(dialog)).toBe(true);
    await expectComments(dialog, [text]);
    await expectAccessible(page);

    const question = await askToDelete(page, commentWith(dialog, text));
    await page.keyboard.press('Escape');
    await expect(question).toBeHidden();
    await expect(dialog).toBeVisible();
    await expectComments(dialog, [text]);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(tile(page, caption)).toBeFocused();

    await page.setViewportSize(MOBILE);
    await openPost(page, caption);
    await expectFitsMobile(page, dialog);
    await heart(dialog).click();
    await expect(heart(dialog)).toBeInViewport();
    await expectShown(dialog, { likes: 1, isLiked: true });
    await submitComment(dialog, onMobile);
    await expect(commentField(dialog)).toBeInViewport();
    await expectComments(dialog, [text, onMobile]);
  });
});

test.describe('Epic 11 ways to a profile and editing it', () => {
  test('A11.23 every name leads to the profile @T-11.6', async ({ page, browser }) => {
    test.slow();
    const grace = await anotherUser(browser, 'Grace');
    const bob = await anotherUser(browser, 'Bob');
    const { id, caption } = await newPost(grace.page);
    const text = newText();
    await addComment(bob.page, id, text);
    // More than one, so that the viewer does not close by itself too early.
    for (let added = 0; added < 3; added += 1) await newStory(grace.page);
    const alan = await signUp(page, 'Alan');
    await follow(page, grace.id);
    await openDashboard(page);
    const loads = countLoads(page);
    const post = postWithCaption(page, caption);
    const goHome = async () => {
      await homeLink(page).click();
      await expect(page).toHaveURL('/');
      await waitForStories(page);
    };

    await profileLink(post, grace.name).click();
    await expectOnProfile(page, grace.id, grace.name);
    await goHome();

    await openComments(post);
    await profileLink(commentWith(post, text), bob.name).click();
    await expectOnProfile(page, bob.id, bob.name);
    await goHome();

    const viewer = await openViewer(page, openEntryButton(page, grace.name));
    await profileLink(viewer, grace.name).click();
    await expectOnProfile(page, grace.id, grace.name);
    await goHome();

    await profileLink(page.getByRole('complementary'), alan.name).click();
    await expectOnProfile(page, alan.id, alan.name);
    expect(loads()).toBe(0);

    await openProfile(page, grace.id, grace.name);
    const dialog = await openPost(page, caption);
    await profileLink(commentWith(dialog, text), bob.name).click();
    await expectOnProfile(page, bob.id, bob.name);
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/users/${grace.id}\\b`));
    await expect(page.getByText(grace.name).first()).toBeVisible();
  });

  test('A11.24 the feed and the profile agree @T-11.6', async ({ page, browser }) => {
    const grace = await anotherUser(browser, 'Grace');
    const { caption } = await newPost(grace.page);
    await signUp(page, 'Alan');
    await follow(page, grace.id);
    await openDashboard(page);
    const post = postWithCaption(page, caption);
    await expectShown(post, { likes: 0, isLiked: false });
    await expectCount(post, 0);

    const loads = countLoads(page);
    await profileLink(post, grace.name).click();
    await expectOnProfile(page, grace.id, grace.name);
    const dialog = await openPost(page, caption);
    await heart(dialog).click();
    await expectShown(dialog, { likes: 1, isLiked: true });
    const text = newText();
    await submitComment(dialog, text);
    await expectComments(dialog, [text]);
    await closeDialog(dialog);

    await homeLink(page).click();
    await expect(page).toHaveURL('/');
    await expectShown(post, { likes: 1, isLiked: true });
    await expectCount(post, 1);
    expect(loads()).toBe(0);
  });

  test('A11.25 the comment count opens the comments @T-11.6', async ({ page }) => {
    await signUp(page, 'Ada');
    const { id, caption } = await newPost(page);
    const texts = [newText(), newText()];
    for (const text of texts) await addComment(page, id, text);
    await openDashboard(page);
    const post = postWithCaption(page, caption);
    await expect(commentButton(post, { expanded: false })).toBeVisible();
    await post.getByRole('button', { name: /^view all 2 comments$/i }).click();
    await expect(commentButton(post, { expanded: true })).toBeVisible();
    await expectComments(post, texts);
  });

  test('A11.26 a user edits their profile @T-11.6', async ({ page, browser }) => {
    test.slow();
    const grace = await signUp(page, 'Grace');
    const { caption } = await newPost(page);
    const tag = uniqueTag();
    const name = `Hopper ${tag}`;
    const bio = `I write <b>compilers</b> ${tag}`;
    const website = `https://grace-${tag}.example.com/`;
    const websiteLink = (reader: Page) =>
      reader.getByRole('main').getByRole('link', { name: new RegExp(`grace-${tag}`) });
    await openProfile(page, grace.id, grace.name);
    const loads = countLoads(page);

    const dialog = await openEditProfile(page);
    await expect(editField(dialog, 'Name')).toHaveValue(grace.name);
    await expect(editField(dialog, 'Bio')).toHaveValue('');
    await expect(editField(dialog, 'Website')).toHaveValue('');
    await editField(dialog, 'Bio').fill('Hello');
    await expect(dialog.getByText(/\b5\s*(\/|of|out of)\s*150\b/i).first()).toBeVisible();
    await editField(dialog, 'Name').fill(name);
    await editField(dialog, 'Bio').fill(bio);
    await editField(dialog, 'Website').fill(website);
    await saveButton(dialog).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });
    await expect(profileHeading(page, name)).toBeVisible();
    await expect(page.getByRole('main').getByText(bio)).toBeVisible();
    await expect(websiteLink(page)).toBeVisible();
    expect(loads()).toBe(0);

    await page
      .context()
      .route(`${website}**`, (route) =>
        route.fulfill({ contentType: 'text/html', body: '<title>Grace</title>' }),
      );
    const opened = page.context().waitForEvent('page');
    await websiteLink(page).click();
    const other = await opened;
    await expect(other).toHaveURL(website);
    await other.close();
    await expect(page).toHaveURL(new RegExp(`/users/${grace.id}\\b`));

    await openDashboard(page);
    await expect(page.getByRole('complementary').getByText(name).first()).toBeVisible();
    await expect(postWithCaption(page, caption).getByText(name).first()).toBeVisible();

    const alan = await anotherUser(browser, 'Alan');
    await openProfile(alan.page, grace.id, name);
    await expect(alan.page.getByRole('main').getByText(bio)).toBeVisible();
    await expect(websiteLink(alan.page)).toBeVisible();
    await expect(editControls(alan.page)).toHaveCount(0);

    await openProfile(page, grace.id, name);
    await openEditProfile(page);
    await editField(dialog, 'Bio').fill('');
    await editField(dialog, 'Website').fill('');
    await saveButton(dialog).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });
    for (const again of [false, true]) {
      if (again) await reload(page);
      await expect(profileHeading(page, name)).toBeVisible();
      await expect(page.getByText(bio)).toHaveCount(0);
      await expect(websiteLink(page)).toHaveCount(0);
    }
  });

  test('A11.27 wrong input is not saved @T-11.6', async ({ page }) => {
    const { id, name } = await signUp(page, 'Grace');
    const bio = `Navy ${uniqueTag()}`;
    expect((await sendUsers(page.request, 'updateProfile', { bio })).status()).toBe(200);
    await openProfile(page, id, name);
    const before = await readProfile(page.request, id);
    const dialog = await openEditProfile(page);
    const isInvalid = async (field: 'Name' | 'Bio' | 'Website') => {
      await saveButton(dialog).click();
      // The field may still be marked from the wrong input before this one.
      await page.waitForTimeout(500);
      await expect(editField(dialog, field)).toHaveAttribute('aria-invalid', 'true');
      await expect(dialog).toBeVisible();
    };

    await editField(dialog, 'Name').fill('');
    await isInvalid('Name');
    await editField(dialog, 'Name').fill(name);
    for (const wrong of ['not a website', 'javascript:alert(1)']) {
      await editField(dialog, 'Website').fill(wrong);
      await isInvalid('Website');
    }
    await editField(dialog, 'Website').fill('');

    // Typed, not filled: a field with a limit cuts only what the user types.
    await editField(dialog, 'Bio').fill('');
    await editField(dialog, 'Bio').focus();
    await page.keyboard.insertText('b'.repeat(MAX_BIO + 1));
    const { length } = await editField(dialog, 'Bio').inputValue();
    if (length !== MAX_BIO) {
      expect(length).toBe(MAX_BIO + 1);
      await isInvalid('Bio');
    }

    await dialog.getByRole('button', { name: /^cancel$/i }).click();
    await expect(dialog).toBeHidden();
    await openEditProfile(page);
    await expect(editField(dialog, 'Name')).toHaveValue(name);
    await expect(editField(dialog, 'Bio')).toHaveValue(bio);
    await expect(editField(dialog, 'Website')).toHaveValue('');
    expect(await readProfile(page.request, id)).toEqual(before);
  });

  test('A11.28 changes that cannot be saved are not lost @T-11.6', async ({ page }) => {
    const { id, name } = await signUp(page, 'Grace');
    await openProfile(page, id, name);
    const bio = `Navy ${uniqueTag()}`;
    const dialog = await openEditProfile(page);
    await editField(dialog, 'Bio').fill(bio);
    await failChanges(page);
    await saveButton(dialog).click();
    await expect(errorMessage(page)).toBeVisible({ timeout: 15_000 });
    await expect(dialog).toBeVisible();
    await expect(editField(dialog, 'Bio')).toHaveValue(bio);
    await stopFailing(page);

    await saveButton(dialog).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });
    await expect(page.getByRole('main').getByText(bio)).toBeVisible();
  });

  test('A11.29 the edit dialog is accessible and fits a small screen @T-11.6', async ({ page }) => {
    test.slow();
    const { id, name } = await signUp(page, 'Grace');
    await openProfile(page, id, name);
    const dialog = await openEditProfile(page);
    await expect.poll(() => hasFocusInside(dialog)).toBe(true);
    await expectAccessible(page);
    await page.keyboard.press('Escape');
    await expect(editDialog(page)).toBeHidden();
    await expectAccessible(page);

    await page.setViewportSize(MOBILE);
    await openEditProfile(page);
    await expectFitsMobile(page, dialog);
    await saveButton(dialog).scrollIntoViewIfNeeded();
    await expect(saveButton(dialog)).toBeInViewport();
  });
});

test.describe('Epic 11 followers and following', () => {
  test('A11.30 the lists show who follows whom @T-11.7', async ({ page, browser }) => {
    test.slow();
    const grace = await anotherUser(browser, 'Grace');
    const alan = await anotherUser(browser, 'Alan');
    const bob = await signUp(page, 'Bob');
    const bio = `Navy ${uniqueTag()}`;
    expect((await sendUsers(grace.page.request, 'updateProfile', { bio })).status()).toBe(200);
    await openDashboard(grace.page);
    await expect(cardPicture(grace.page)).toBeVisible();
    const picture = await changeAvatar(grace.page);
    await follow(alan.page, grace.id);
    await follow(page, grace.id);
    await follow(grace.page, alan.id);

    await openProfile(page, grace.id, grace.name);
    await expectNumbers(page, { followers: 2, following: 1 });
    const followers = await openList(page, 'followers');
    await expectEntries(followers, [alan.name, bob.name]);
    await expectFollowing(listEntry(followers, alan.name), false);
    await expect(followButton(listEntry(followers, bob.name))).toHaveCount(0);
    await expect(unfollowButton(listEntry(followers, bob.name))).toHaveCount(0);
    await closeDialog(followers);
    await expectEntries(await openList(page, 'following'), [alan.name]);

    await openProfile(page, alan.id, alan.name);
    const following = await openList(page, 'following');
    await expectEntries(following, [grace.name]);
    const entry = listEntry(following, grace.name);
    await expectPicture(authorPicture(entry), picture);
    await expect(entry.getByText(bio)).toBeVisible();
    await expectFollowing(entry, true);
    await profileLink(entry, grace.name).click();
    await expectOnProfile(page, grace.id, grace.name);

    await openProfile(page, bob.id, bob.name);
    const none = await openList(page, 'followers');
    await expect(none.getByText(/no followers yet/i)).toBeVisible();
    await expectEntries(none, []);
  });

  test('A11.31 a user follows and unfollows from the lists @T-11.7', async ({ page, browser }) => {
    const grace = await anotherUser(browser, 'Grace');
    const alan = await anotherUser(browser, 'Alan');
    const bob = await signUp(page, 'Bob');
    await follow(alan.page, grace.id);
    await follow(page, grace.id);

    await openProfile(page, grace.id, grace.name);
    const loads = countLoads(page);
    const followers = await openList(page, 'followers');
    await followButton(listEntry(followers, alan.name)).click();
    await expectFollowing(listEntry(followers, alan.name), true);
    await expectEntries(followers, [alan.name, bob.name]);
    expect(loads()).toBe(0);

    await openProfile(page, bob.id, bob.name);
    await expectNumbers(page, { followers: 0, following: 2 });
    const loadsAfter = countLoads(page);
    const following = await openList(page, 'following');
    await expectEntries(following, [grace.name, alan.name]);
    await unfollowButton(listEntry(following, alan.name)).click();
    await expect(unfollowButton(listEntry(following, alan.name))).toHaveCount(0);
    await expect(unfollowButton(listEntry(following, grace.name))).toBeVisible();
    await closeDialog(following);
    await expectNumbers(page, { following: 1 });
    await openList(page, 'following');
    await expectEntries(following, [grace.name]);
    expect(loadsAfter()).toBe(0);
  });

  test('A11.32 a list that fails says so @T-11.7', async ({ page, browser }) => {
    // The page may ask again a few times before it gives up.
    test.slow();
    const grace = await anotherUser(browser, 'Grace');
    const alan = await anotherUser(browser, 'Alan');
    await follow(alan.page, grace.id);
    await signUp(page, 'Bob');
    await openProfile(page, grace.id, grace.name);
    await failReading(page, 'users.getFollow');

    await listButton(page, 'followers').click();
    const nobody = page.getByText(/no followers yet/i);
    await expect(errorMessage(page).or(nobody).first()).toBeVisible({ timeout: 30_000 });
    await expect(nobody).toHaveCount(0);
    await expect(errorMessage(page)).toBeVisible();
    await stopFailing(page);

    await reload(page);
    const followers = await openList(page, 'followers');
    await expectEntries(followers, [alan.name]);
    await expect(errorMessage(page)).toHaveCount(0);
    await failChanges(page);
    await followButton(listEntry(followers, alan.name)).click();
    await expect(errorMessage(page)).toBeVisible({ timeout: 15_000 });
    await expectFollowing(listEntry(followers, alan.name), false);
  });

  test('A11.33 following somebody from the first click to the feed @T-11.7', async ({
    page,
    browser,
  }) => {
    let caption = '';
    const { grace, alan } = await onProfileOfGrace(page, browser, async (grace) => {
      caption = (await newPost(grace.page)).caption;
    });
    await profileFollow(page).click();
    await expectProfileFollowing(page, true);
    await expectNumbers(page, { followers: 1, following: 0 });

    await openDashboard(page);
    await profileLink(page.getByRole('complementary'), alan.name).click();
    await expectOnProfile(page, alan.id, alan.name);
    await expectNumbers(page, { followers: 0, following: 1 });
    await openDashboard(page);
    await expect(postWithCaption(page, caption)).toBeVisible();

    await openProfile(grace.page, grace.id, grace.name);
    await expectNumbers(grace.page, { followers: 1 });
    await expectEntries(await openList(grace.page, 'followers'), [alan.name]);
  });

  test('A11.34 the lists are accessible and fit a small screen @T-11.7', async ({
    page,
    browser,
  }) => {
    test.slow();
    const grace = await anotherUser(browser, 'Grace');
    const alan = await anotherUser(browser, 'Alan');
    await follow(alan.page, grace.id);
    await signUp(page, 'Bob');
    await openProfile(page, grace.id, grace.name);
    await listButton(page, 'followers').focus();
    await page.keyboard.press('Enter');
    const dialog = listDialog(page, 'followers');
    await expect(dialog).toBeVisible();
    await expect.poll(() => hasFocusInside(dialog)).toBe(true);
    await expectEntries(dialog, [alan.name]);
    await expectAccessible(page);

    await followButton(listEntry(dialog, alan.name)).focus();
    await page.keyboard.press('Enter');
    await expectFollowing(listEntry(dialog, alan.name), true);
    // And it stays there: a list that is read again must not take the focus away.
    await page.waitForTimeout(500);
    expect(await hasFocusInside(dialog)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(listButton(page, 'followers')).toBeFocused();

    await page.setViewportSize(MOBILE);
    await openList(page, 'followers');
    await expectFitsMobile(page, dialog);
    await expect(closeDialogButton(dialog)).toBeInViewport();
  });
});
