import { randomUUID } from 'node:crypto';

import AxeBuilder from '@axe-core/playwright';
import {
  expect,
  type APIResponse,
  type Browser,
  type Locator,
  type Page,
  type Request,
  type Route,
} from '@playwright/test';

import { WEB_URL } from '../support/urls.ts';
import { follow, userId } from './helpers/api.ts';
import {
  expectLikes,
  expectShown,
  heart,
  readPost,
  sendLike,
  shownLikes,
} from './helpers/likes.ts';
import { photo, postWithCaption, signUpAs, uniqueTag, uploadImage } from './helpers/posts.ts';
import { test } from './helpers/test.ts';

// Acceptance scenarios of Epic 8, one test per scenario in epic-8.md. Locators use only roles,
// labels and text, so these tests do not depend on our markup.

const DESKTOP = { width: 1280, height: 800 };
const NONE = { likes: 0, isLiked: false };
const MINE = { likes: 1, isLiked: true };

test.use({ viewport: DESKTOP });

async function openDashboard(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('main')).toBeVisible();
}

/** A second user in a browser of their own. */
async function anotherUser(browser: Browser, name?: string) {
  const context = await browser.newContext({ viewport: DESKTOP });
  const page = await context.newPage();
  const user = await signUpAs(page, name);
  return { context, page, ...user };
}

/** Creates a post through the API as this page's user (Epic 6 covers the dialog). */
async function newPost(page: Page): Promise<string> {
  const upload = await uploadImage(page.request, await photo(page));
  expect(upload.ok()).toBe(true);
  const image = /[\w-]+\.(?:avif|gif|jpg|png|webp)\b/.exec(await upload.text())?.[0];
  expect(image, 'the upload answers with a stored name').toBeDefined();
  const caption = `Likes ${uniqueTag()}`;
  const response = await page.request.post('/api/trpc/posts.create', {
    data: { image, caption },
    headers: { Origin: WEB_URL },
  });
  expect(response.ok()).toBe(true);
  return caption;
}

/** Signs up a user with one new post and opens the feed. */
async function signedInWithPost(page: Page): Promise<{ caption: string; post: Locator }> {
  await signUpAs(page);
  const caption = await newPost(page);
  await openDashboard(page);
  const post = postWithCaption(page, caption);
  await expectShown(post, NONE);
  return { caption, post };
}

function expectJsonError(response: APIResponse, status: number): void {
  expect(response.status()).toBe(status);
  expect(response.headers()['content-type'] ?? '').toContain('application/json');
}

/** Counts how often the page itself is loaded or left from now on. */
function countNavigations(page: Page): () => number {
  let navigations = 0;
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) navigations += 1;
  });
  return () => navigations;
}

const TRPC = '**/api/trpc/**';

/** Holds back every change sent to the posts API until `release` is called, then handles it. */
async function holdChanges(
  page: Page,
  handle: (route: Route) => Promise<void>,
): Promise<{ release: () => void }> {
  let release = (): void => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(TRPC, async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    await released;
    await handle(route);
  });
  return { release };
}

test.describe('Epic 8 likes API', () => {
  test('A8.1 liking needs a session @T-8.1', async ({ page, request }) => {
    await signUpAs(page);
    const caption = await newPost(page);
    const { id } = await readPost(page.request, caption);

    expectJsonError(await sendLike(request, { postId: id }), 401);
    await expectLikes(page.request, caption, NONE);
  });

  test('A8.2 a like is saved and a second one takes it back @T-8.1', async ({ page }) => {
    await signUpAs(page);
    const caption = await newPost(page);
    const { id } = await readPost(page.request, caption);
    await expectLikes(page.request, caption, NONE);

    for (const expected of [MINE, NONE, MINE]) {
      expect((await sendLike(page.request, { postId: id })).status()).toBe(200);
      await expectLikes(page.request, caption, expected);
    }
  });

  test('A8.3 likes are counted per user @T-8.1', async ({ page, browser }) => {
    await signUpAs(page, `Grace ${uniqueTag()}`);
    const alan = await anotherUser(browser, `Alan ${uniqueTag()}`);
    await follow(alan.page, await userId(page));
    const first = await newPost(page);
    const second = await newPost(page);
    const { id } = await readPost(page.request, first);

    expect((await sendLike(page.request, { postId: id })).ok()).toBe(true);
    await expectLikes(page.request, first, MINE);
    await expectLikes(alan.page.request, first, { likes: 1, isLiked: false });

    expect((await sendLike(alan.page.request, { postId: id })).ok()).toBe(true);
    await expectLikes(page.request, first, { likes: 2, isLiked: true });
    await expectLikes(alan.page.request, first, { likes: 2, isLiked: true });
    await expectLikes(page.request, second, NONE);

    expect((await sendLike(page.request, { postId: id })).ok()).toBe(true);
    await expectLikes(page.request, first, { likes: 1, isLiked: false });
    await expectLikes(alan.page.request, first, MINE);
    await expectLikes(alan.page.request, second, NONE);
    await alan.context.close();
  });

  test('A8.4 many requests at once never count one user twice @T-8.1', async ({ page }) => {
    await signUpAs(page);
    const caption = await newPost(page);
    const { id } = await readPost(page.request, caption);

    const answers = await Promise.all(
      Array.from({ length: 10 }, () => sendLike(page.request, { postId: id })),
    );
    for (const answer of answers) expect(answer.status()).toBeLessThan(500);

    const { likes } = await readPost(page.request, caption);
    expect([0, 1]).toContain(likes);
    await expectLikes(page.request, caption, likes === 1 ? MINE : NONE);

    expect((await sendLike(page.request, { postId: id })).ok()).toBe(true);
    await expectLikes(page.request, caption, likes === 1 ? NONE : MINE);
  });

  test('A8.5 a post that does not exist cannot be liked @T-8.1', async ({ page }) => {
    await signUpAs(page);
    // Post ids are UUIDs (roadmap, T-6.3).
    expectJsonError(await sendLike(page.request, { postId: randomUUID() }), 404);
    for (const body of [{ postId: 'not-an-id' }, { postId: 1 }, { postId: null }, {}]) {
      expectJsonError(await sendLike(page.request, body), 400);
    }
  });

  test('A8.6 a user cannot like in the name of someone else @T-8.1', async ({ page, browser }) => {
    await signUpAs(page, `Grace ${uniqueTag()}`);
    const alan = await anotherUser(browser, `Alan ${uniqueTag()}`);
    await follow(alan.page, await userId(page));
    const caption = await newPost(page);
    const { id } = await readPost(page.request, caption);
    const session = (await (await alan.page.request.get('/api/auth/get-session')).json()) as {
      user: { id: string };
    };
    expect(session.user.id).toBeTruthy();

    const response = await sendLike(page.request, { postId: id, userId: session.user.id });
    expect(response.status()).toBeLessThan(500);
    await expectLikes(page.request, caption, response.ok() ? MINE : NONE);
    await expectLikes(alan.page.request, caption, {
      likes: response.ok() ? 1 : 0,
      isLiked: false,
    });
    await alan.context.close();
  });
});

test.describe('Epic 8 likes in the feed', () => {
  test('A8.7 liking a post fills the heart and adds one like @T-8.2', async ({ page }) => {
    await signUpAs(page);
    const other = postWithCaption(page, await newPost(page));
    const post = postWithCaption(page, await newPost(page));
    await openDashboard(page);
    await expectShown(post, NONE);
    await expectShown(other, NONE);
    await page.mouse.move(0, 0);
    const before = await heart(post).screenshot({ animations: 'disabled' });
    const navigations = countNavigations(page);

    await heart(post).click();
    await expectShown(post, MINE);
    await expectShown(other, NONE);
    // Without the pointer on it, so that this is not only a hover effect.
    await page.mouse.move(0, 0);
    await expect
      .poll(async () => before.equals(await heart(post).screenshot({ animations: 'disabled' })))
      .toBe(false);
    expect(navigations()).toBe(0);

    await page.reload();
    await expectShown(post, MINE);
    await expectShown(other, NONE);
  });

  test('A8.8 clicking again takes the like back @T-8.2', async ({ page }) => {
    const { caption, post } = await signedInWithPost(page);
    await page.mouse.move(0, 0);
    const before = await heart(post).screenshot({ animations: 'disabled' });
    await heart(post).click();
    await expectShown(post, MINE);
    await expect.poll(async () => (await readPost(page.request, caption)).likes).toBe(1);
    const navigations = countNavigations(page);

    await heart(post).click();
    await expectShown(post, NONE);
    await page.mouse.move(0, 0);
    await expect
      .poll(async () => before.equals(await heart(post).screenshot({ animations: 'disabled' })))
      .toBe(true);
    await expect.poll(async () => (await readPost(page.request, caption)).likes).toBe(0);
    expect(navigations()).toBe(0);

    await page.reload();
    await expectShown(post, NONE);
  });

  test('A8.9 the heart answers at once on a slow connection @T-8.2', async ({ page }) => {
    const { caption, post } = await signedInWithPost(page);
    const { release } = await holdChanges(page, (route) => route.continue());

    await heart(post).click();
    await expectShown(post, MINE);
    // The server has not even seen the like yet.
    await expectLikes(page.request, caption, NONE);

    release();
    await expect.poll(async () => (await readPost(page.request, caption)).likes).toBe(1);
    await page.unrouteAll({ behavior: 'wait' });
    await expectShown(post, MINE);
    await page.reload();
    await expectShown(post, MINE);
  });

  test('A8.10 a like that fails is taken back @T-8.2', async ({ page }) => {
    const { caption, post } = await signedInWithPost(page);

    // The whole connection breaks, so reading the feed again cannot repair the heart.
    const broken = await holdChanges(page, (route) => route.abort('connectionreset'));
    await heart(post).click();
    await expectShown(post, MINE);
    await page.route(TRPC, (route) =>
      route.request().method() === 'POST' ? route.fallback() : route.abort('connectionreset'),
    );
    broken.release();
    await expectShown(post, NONE);
    await page.unrouteAll({ behavior: 'wait' });
    await expectLikes(page.request, caption, NONE);

    await heart(post).click();
    await expectShown(post, MINE);
    await expect.poll(async () => (await readPost(page.request, caption)).likes).toBe(1);
    await page.reload();
    await expectShown(post, MINE);

    const failing = await holdChanges(page, (route) =>
      route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }),
    );
    await heart(post).click();
    await expectShown(post, NONE);
    failing.release();
    await expectShown(post, MINE);
    await page.unrouteAll({ behavior: 'wait' });
    await page.reload();
    await expectShown(post, MINE);
  });

  test('A8.11 a double click never counts twice @T-8.2', async ({ page }) => {
    const { caption, post } = await signedInWithPost(page);
    const open = new Set<Request>();
    await page.route(TRPC, async (route) => {
      open.add(route.request());
      await new Promise((resolve) => setTimeout(resolve, 300));
      await route.continue();
    });
    page.on('requestfinished', (request) => open.delete(request));
    page.on('requestfailed', (request) => open.delete(request));

    await heart(post).dblclick();
    // Everything is answered when nothing is open and the post is unchanged for a second.
    let previous = '';
    await expect
      .poll(
        async () => {
          const current = JSON.stringify(await shownLikes(post));
          const settled = open.size === 0 && current === previous;
          previous = current;
          return settled;
        },
        { intervals: [1000], timeout: 15_000 },
      )
      .toBe(true);

    const shown = await shownLikes(post);
    expect([MINE, NONE]).toContainEqual(shown);
    await expectLikes(page.request, caption, shown);
    await page.unrouteAll({ behavior: 'wait' });
    await page.reload();
    await expectShown(post, shown);
  });

  test('A8.12 every user sees the likes of the others @T-8.2', async ({ page, browser }) => {
    const { caption, post } = await signedInWithPost(page);
    await heart(post).click();
    await expectShown(post, MINE);
    await expect.poll(async () => (await readPost(page.request, caption)).likes).toBe(1);

    const alan = await anotherUser(browser);
    await follow(alan.page, await userId(page));
    await openDashboard(alan.page);
    const seen = postWithCaption(alan.page, caption);
    await expectShown(seen, { likes: 1, isLiked: false });

    await heart(post).click();
    await expectShown(post, NONE);
    await expect.poll(async () => (await readPost(page.request, caption)).likes).toBe(0);

    await heart(seen).click();
    await expectShown(seen, MINE);
    await expect.poll(async () => (await readPost(page.request, caption)).likes).toBe(1);

    await heart(post).click();
    await expectShown(post, { likes: 2, isLiked: true });
    await alan.context.close();
  });

  test('A8.13 a like after the session has ended leads to login @T-8.2', async ({
    page,
    browser,
  }) => {
    const { caption, post } = await signedInWithPost(page);
    const author = await userId(page);
    const signOut = await page.request.post('/api/auth/sign-out', {
      data: {},
      headers: { Origin: WEB_URL },
    });
    expect(signOut.ok()).toBe(true);

    await heart(post).click();
    await expect(page).toHaveURL(/\/login\b/, { timeout: 15_000 });

    const alan = await anotherUser(browser);
    await follow(alan.page, author);
    await openDashboard(alan.page);
    await expectShown(postWithCaption(alan.page, caption), NONE);
    await alan.context.close();
  });

  test('A8.14 likes work with the keyboard and a screen reader @T-8.2', async ({ page }) => {
    const { caption, post } = await signedInWithPost(page);
    await heart(post).focus();
    await page.keyboard.press('Enter');
    await expectShown(post, MINE);
    await expect.poll(async () => (await readPost(page.request, caption)).likes).toBe(1);
    await expect(heart(post)).toBeFocused();

    for (const colorScheme of ['light', 'dark'] as const) {
      // The theme follows the system until the user chooses one.
      await page.emulateMedia({ colorScheme });
      const { violations } = await new AxeBuilder({ page }).analyze();
      const serious = violations
        .filter(({ impact }) => impact === 'serious' || impact === 'critical')
        .map(({ id, help, nodes }) => `${id}: ${help} (${nodes.length})`);
      expect(serious, colorScheme).toEqual([]);
    }

    await page.keyboard.press('Space');
    await expectShown(post, NONE);
    await expect(heart(post)).toBeFocused();
  });
});
