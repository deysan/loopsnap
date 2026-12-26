import { randomUUID } from 'node:crypto';

import AxeBuilder from '@axe-core/playwright';
import { expect, type APIResponse, type Browser, type Locator, type Page } from '@playwright/test';

import { WEB_URL } from '../support/urls.ts';
import { expectAnimationsOver } from './helpers/animations.ts';
import { follow } from './helpers/api.ts';
import { authorPicture, cardPicture, changeAvatar, expectPicture } from './helpers/avatar.ts';
import {
  askToDelete,
  cancelButton,
  commentButton,
  commentField,
  comments,
  commentTexts,
  commentWith,
  confirmButton,
  confirmDelete,
  deleteButton,
  deleteDialog,
  expectComments,
  expectCount,
  hasFocusInEmptySection,
  hasFocusInside,
  noComments,
  openComments,
  readComments,
  requestComments,
  sendButton,
  sendComment,
  sendDelete,
  submitComment,
  textOverflow,
} from './helpers/comments.ts';
import { readPost } from './helpers/likes.ts';
import { photo, postWithCaption, signUpAs, uniqueTag, uploadImage } from './helpers/posts.ts';
import { test } from './helpers/test.ts';

// Acceptance scenarios of Epic 9, one test per scenario in epic-9.md. Locators use only roles,
// labels and text, so these tests do not depend on our markup.

const DESKTOP = { width: 1280, height: 800 };
const MAX_LENGTH = 2200;
const TRPC = '**/api/trpc/**';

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
async function newPost(page: Page): Promise<{ id: string; caption: string }> {
  const upload = await uploadImage(page.request, await photo(page));
  expect(upload.ok()).toBe(true);
  const image = /[\w-]+\.(?:avif|gif|jpg|png|webp)\b/.exec(await upload.text())?.[0];
  expect(image, 'the upload answers with a stored name').toBeDefined();
  const caption = `Talk ${uniqueTag()}`;
  const response = await page.request.post('/api/trpc/posts.create', {
    data: { image, caption },
    headers: { Origin: WEB_URL },
  });
  expect(response.ok()).toBe(true);
  const { id } = await readPost(page.request, caption);
  return { id, caption };
}

async function addComment(page: Page, postId: string, text: string): Promise<void> {
  expect((await sendComment(page.request, { postId, text })).status()).toBe(200);
}

const newText = (): string => `Nice ${uniqueTag()}`;

/** Signs up a user with one new post that has these comments, and opens them in the feed. */
async function signedInWithComments(
  page: Page,
  texts: string[] = [],
): Promise<{ id: string; caption: string; post: Locator; name: string }> {
  const { name } = await signUpAs(page);
  const { id, caption } = await newPost(page);
  for (const text of texts) await addComment(page, id, text);
  await openDashboard(page);
  const post = postWithCaption(page, caption);
  await openComments(post);
  await expectComments(post, texts);
  return { id, caption, post, name };
}

async function reloadComments(page: Page, post: Locator): Promise<void> {
  await page.reload();
  await openComments(post);
}

async function userId(page: Page): Promise<string> {
  const response = await page.request.get('/api/auth/get-session');
  const session = (await response.json()) as { user: { id: string } };
  expect(session.user.id).toBeTruthy();
  return session.user.id;
}

function expectJsonError(response: APIResponse, ...statuses: number[]): void {
  expect(statuses).toContain(response.status());
  expect(response.headers()['content-type'] ?? '').toContain('application/json');
}

/** An error message with text in it, wherever on the page it is announced. */
const errorMessage = (page: Page): Locator =>
  page.getByRole('alert').filter({ hasText: /\S/ }).first();

/** Counts how often the page itself is loaded or left from now on. */
function countNavigations(page: Page): () => number {
  let navigations = 0;
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) navigations += 1;
  });
  return () => navigations;
}

/** Scans the page with axe in both themes, each time when nothing fades or moves any more. */
async function expectAccessible(page: Page): Promise<void> {
  for (const colorScheme of ['light', 'dark'] as const) {
    // The theme follows the system until the user chooses one.
    await page.emulateMedia({ colorScheme });
    await expectAnimationsOver(page);
    const { violations } = await new AxeBuilder({ page }).analyze();
    const serious = violations
      .filter(({ impact }) => impact === 'serious' || impact === 'critical')
      .map(({ id, help, nodes }) => `${id}: ${help} (${nodes.length})`);
    expect(serious, colorScheme).toEqual([]);
  }
}

test.describe('Epic 9 comments API', () => {
  test('A9.1 comments need a session @T-9.1', async ({ page, request }) => {
    await signUpAs(page);
    const { id } = await newPost(page);
    const text = newText();
    await addComment(page, id, text);
    const [comment] = await readComments(page.request, id);

    expectJsonError(await sendComment(request, { postId: id, text: newText() }), 401);
    expectJsonError(await requestComments(request, { postId: id }), 401);
    expectJsonError(await sendDelete(request, { commentId: comment?.id }), 401);
    expect(await commentTexts(page.request, id)).toEqual([text]);
  });

  test('A9.2 comments are saved and listed oldest first @T-9.1', async ({ page, browser }) => {
    const grace = await signUpAs(page, `Grace ${uniqueTag()}`);
    const alan = await anotherUser(browser, `Alan ${uniqueTag()}`);
    const first = await newPost(page);
    const second = await newPost(page);
    expect(await readComments(page.request, first.id)).toEqual([]);
    expect(await readComments(page.request, second.id)).toEqual([]);

    const texts = [newText(), newText(), newText()] as const;
    await addComment(page, first.id, texts[0]);
    await addComment(alan.page, first.id, texts[1]);
    await addComment(page, first.id, texts[2]);

    const graceUser = { id: await userId(page), username: grace.name };
    const alanUser = { id: await userId(alan.page), username: alan.name };
    for (const reader of [page, alan.page]) {
      const found = await readComments(reader.request, first.id);
      expect(found).toMatchObject([
        { text: texts[0], user: graceUser },
        { text: texts[1], user: alanUser },
        { text: texts[2], user: graceUser },
      ]);
      const times = found.map(({ createdAt }) => Date.parse(createdAt));
      for (const time of times) expect(time).not.toBeNaN();
      expect(times).toEqual([...times].sort((a, b) => a - b));
      expect(new Set(found.map(({ id }) => id)).size).toBe(3);
    }
    expect(await readComments(alan.page.request, second.id)).toEqual([]);
    await alan.context.close();
  });

  test('A9.3 a comment has 1 to 2,200 characters without spaces around it @T-9.1', async ({
    page,
  }) => {
    await signUpAs(page);
    const { id } = await newPost(page);
    const text = newText();
    const longest = 'a'.repeat(MAX_LENGTH);
    await addComment(page, id, ` \n ${text} \n `);
    await addComment(page, id, longest);
    expect(await commentTexts(page.request, id)).toEqual([text, longest]);

    for (const wrong of ['', ' \n\t ', 'a'.repeat(MAX_LENGTH + 1), null, undefined]) {
      expectJsonError(await sendComment(page.request, { postId: id, text: wrong }), 400);
    }
    expect(await commentTexts(page.request, id)).toEqual([text, longest]);
  });

  test('A9.4 a post that does not exist cannot be commented on @T-9.1', async ({ page }) => {
    await signUpAs(page);
    // Post ids are UUIDs (roadmap, T-6.3).
    expectJsonError(await sendComment(page.request, { postId: randomUUID(), text: 'Hi' }), 404);
    for (const input of [{ postId: 'not-an-id' }, { postId: 1 }, { postId: null }, {}]) {
      expectJsonError(await sendComment(page.request, { ...input, text: 'Hi' }), 400);
      expectJsonError(await requestComments(page.request, input), 400);
    }
  });

  test('A9.5 a user cannot comment in the name of someone else @T-9.1', async ({
    page,
    browser,
  }) => {
    await signUpAs(page, `Grace ${uniqueTag()}`);
    const alan = await anotherUser(browser, `Alan ${uniqueTag()}`);
    const { id } = await newPost(page);
    const text = newText();

    const response = await sendComment(page.request, {
      postId: id,
      text,
      userId: await userId(alan.page),
    });
    expect(response.status()).toBeLessThan(500);
    const found = await readComments(page.request, id);
    if (response.ok()) {
      expect(found).toMatchObject([{ text, user: { id: await userId(page) } }]);
    } else {
      expect(found).toEqual([]);
    }
    await alan.context.close();
  });

  test('A9.6 only the author can delete a comment @T-9.1', async ({ page, browser }) => {
    await signUpAs(page, `Grace ${uniqueTag()}`);
    const alan = await anotherUser(browser, `Alan ${uniqueTag()}`);
    const { id } = await newPost(page);
    const texts = [newText(), newText()] as const;
    await addComment(page, id, texts[0]);
    await addComment(alan.page, id, texts[1]);
    const [byGrace, byAlan] = await readComments(page.request, id);

    expectJsonError(await sendDelete(alan.page.request, { commentId: byGrace?.id }), 403, 404);
    expectJsonError(await sendDelete(page.request, { commentId: byAlan?.id }), 403, 404);
    expect(await commentTexts(page.request, id)).toEqual(texts);

    expect((await sendDelete(alan.page.request, { commentId: byAlan?.id })).status()).toBe(200);
    expect(await commentTexts(page.request, id)).toEqual([texts[0]]);

    for (const input of [{ commentId: 'not-an-id' }, { commentId: null }, {}]) {
      expectJsonError(await sendDelete(page.request, input), 400);
    }
    expect(await commentTexts(page.request, id)).toEqual([texts[0]]);
    await alan.context.close();
  });
});

test.describe('Epic 9 comments in the feed', () => {
  test('A9.7 the button opens and closes the comments of one post @T-9.3', async ({ page }) => {
    await signUpAs(page);
    const other = postWithCaption(page, (await newPost(page)).caption);
    const post = postWithCaption(page, (await newPost(page)).caption);
    await openDashboard(page);
    for (const closed of [post, other]) {
      await expect(commentButton(closed, { expanded: false })).toBeVisible();
      await expect(commentField(closed)).toBeHidden();
    }

    await openComments(post);
    await expectComments(post, []);
    await expect(commentButton(other, { expanded: false })).toBeVisible();
    await expect(commentField(other)).toBeHidden();

    await expect(sendButton(post)).toBeDisabled();
    await commentField(post).fill('   ');
    await expect(sendButton(post)).toBeDisabled();
    await commentField(post).fill('Hello');
    await expect(sendButton(post)).toBeEnabled();

    await commentButton(post).click();
    await expect(commentButton(post, { expanded: false })).toBeVisible();
    await expect(commentField(post)).toBeHidden();
    await expect(noComments(post)).toBeHidden();
  });

  test('A9.8 a new comment appears at once and is counted @T-9.3', async ({ page }) => {
    const { name } = await signUpAs(page);
    const other = postWithCaption(page, (await newPost(page)).caption);
    const post = postWithCaption(page, (await newPost(page)).caption);
    await openDashboard(page);
    await openComments(post);
    await expectComments(post, []);
    await expectCount(post, 0);
    const navigations = countNavigations(page);
    const [first, second] = [newText(), newText()];

    await submitComment(post, first);
    await expectComments(post, [first]);
    await expect(commentField(post)).toHaveValue('');
    await expectCount(post, 1);
    const comment = commentWith(post, first);
    await expect(comment.getByText(name).first()).toBeVisible();
    await expect(comment.getByRole('img').first()).toBeVisible();
    // Relative ("just now", "2 minutes ago") or a date with its year.
    await expect(comment.getByText(/\b(ago|now|today)\b|\b\d{4}\b/i).first()).toBeVisible();

    await submitComment(post, second);
    await expectComments(post, [first, second]);
    await expectCount(post, 2);
    await expectCount(other, 0);
    expect(navigations()).toBe(0);

    await reloadComments(page, post);
    await expectComments(post, [first, second]);
    await expectCount(post, 2);
    await expectCount(other, 0);
  });

  test('A9.9 a user deletes their own comment @T-9.3', async ({ page }) => {
    const [first, second] = [newText(), newText()];
    const { id, post } = await signedInWithComments(page, [first, second]);
    await expectCount(post, 2);
    const navigations = countNavigations(page);
    let changes = 0;
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().includes('/api/trpc/')) changes += 1;
    });

    for (const close of ['Cancel', 'Escape'] as const) {
      const dialog = await askToDelete(page, commentWith(post, first));
      await expect(confirmButton(dialog)).toBeVisible();
      await expect(cancelButton(dialog)).toBeVisible();
      expect(await commentTexts(page.request, id)).toEqual([first, second]);
      if (close === 'Cancel') await cancelButton(dialog).click();
      else await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      // A delete that was sent by mistake would have reached the server by then.
      await page.waitForTimeout(500);
      expect(changes, `requests sent before "${close}" was done`).toBe(0);
      expect(await commentTexts(page.request, id)).toEqual([first, second]);
      await expectComments(post, [first, second]);
      await expectCount(post, 2);
    }

    await confirmDelete(page, commentWith(post, first));
    await expect(deleteDialog(page)).toBeHidden();
    await expectComments(post, [second]);
    await expectCount(post, 1);

    await confirmDelete(page, commentWith(post, second));
    await expectComments(post, []);
    await expectCount(post, 0);
    expect(navigations()).toBe(0);

    await reloadComments(page, post);
    await expectComments(post, []);
    await expectCount(post, 0);
  });

  test('A9.10 users read all comments but delete only their own @T-9.3', async ({
    page,
    browser,
  }) => {
    const grace = await signUpAs(page, `Grace ${uniqueTag()}`);
    await openDashboard(page);
    await expect(cardPicture(page)).toBeVisible();
    const picture = await changeAvatar(page);
    const { id, caption } = await newPost(page);
    const [byGrace, byAlan] = [newText(), newText()];
    await addComment(page, id, byGrace);

    const alan = await anotherUser(browser, `Alan ${uniqueTag()}`);
    await follow(alan.page, await userId(page));
    await openDashboard(alan.page);
    const seen = postWithCaption(alan.page, caption);
    await expectCount(seen, 1);
    await openComments(seen);
    await expectComments(seen, [byGrace]);
    await expect(commentWith(seen, byGrace).getByText(grace.name).first()).toBeVisible();
    await expectPicture(authorPicture(commentWith(seen, byGrace)), picture);

    await submitComment(seen, byAlan);
    await expectComments(seen, [byGrace, byAlan]);
    await expectCount(seen, 2);
    await expect(deleteButton(commentWith(seen, byAlan))).toBeVisible();
    await expect(deleteButton(commentWith(seen, byGrace))).toHaveCount(0);

    const post = postWithCaption(page, caption);
    await reloadComments(page, post);
    await expectComments(post, [byGrace, byAlan]);
    await expect(commentWith(post, byAlan).getByText(alan.name).first()).toBeVisible();
    await expect(deleteButton(commentWith(post, byGrace))).toBeVisible();
    await expect(deleteButton(commentWith(post, byAlan))).toHaveCount(0);
    await alan.context.close();
  });

  test('A9.11 a comment that cannot be sent is not lost @T-9.3', async ({ page }) => {
    const { id, post } = await signedInWithComments(page);
    const text = newText();
    await page.route(TRPC, (route) =>
      route.request().method() === 'POST' ? route.abort('connectionreset') : route.fallback(),
    );

    await submitComment(post, text);
    await expect(errorMessage(page)).toBeVisible({ timeout: 15_000 });
    await expect(commentField(post)).toHaveValue(text);
    await expectComments(post, []);
    await expectCount(post, 0);
    await page.unrouteAll({ behavior: 'wait' });
    expect(await commentTexts(page.request, id)).toEqual([]);

    await sendButton(post).click();
    await expectComments(post, [text]);
    await expectCount(post, 1);
    await reloadComments(page, post);
    await expectComments(post, [text]);
    await expectCount(post, 1);
  });

  test('A9.12 a comment that cannot be deleted stays @T-9.3', async ({ page }) => {
    const text = newText();
    const { post } = await signedInWithComments(page, [text]);
    await page.route(TRPC, (route) =>
      route.request().method() === 'POST'
        ? route.fulfill({ status: 500, contentType: 'application/json', body: '{}' })
        : route.fallback(),
    );

    await confirmDelete(page, commentWith(post, text));
    await expect(errorMessage(page)).toBeVisible({ timeout: 15_000 });
    // The dialog may close or stay open with the error in it.
    if (await deleteDialog(page).isVisible()) await page.keyboard.press('Escape');
    await expect(deleteDialog(page)).toBeHidden();
    await expectComments(post, [text]);
    await expectCount(post, 1);
    await page.unrouteAll({ behavior: 'wait' });

    await confirmDelete(page, commentWith(post, text));
    await expectComments(post, []);
    await expectCount(post, 0);
    await reloadComments(page, post);
    await expectComments(post, []);
  });

  test('A9.13 a double click never posts twice @T-9.3', async ({ page }) => {
    const { id, post } = await signedInWithComments(page);
    const text = newText();
    await page.route(TRPC, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      await route.continue();
    });

    await commentField(post).fill(text);
    await sendButton(post).dblclick();
    await expect.poll(() => commentTexts(page.request, id)).toEqual([text]);
    // A second request would have left with the first one: let every answer come in.
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(1500);
    await page.unrouteAll({ behavior: 'wait' });
    expect(await commentTexts(page.request, id)).toEqual([text]);
    await expectComments(post, [text]);
    await expectCount(post, 1);

    await reloadComments(page, post);
    await expectComments(post, [text]);
    await expectCount(post, 1);
  });

  test('A9.14 comments that cannot be loaded are not "no comments" @T-9.3', async ({ page }) => {
    // The page may ask again a few times before it gives up.
    test.slow();
    await signUpAs(page);
    const { id, caption } = await newPost(page);
    const text = newText();
    await addComment(page, id, text);
    await openDashboard(page);
    const post = postWithCaption(page, caption);
    await expectCount(post, 1);
    await page.route(TRPC, (route) =>
      route.request().url().includes('comments.')
        ? route.abort('connectionreset')
        : route.fallback(),
    );

    await commentButton(post).click();
    await expect(errorMessage(page).or(noComments(post)).first()).toBeVisible({ timeout: 30_000 });
    await expect(noComments(post)).toHaveCount(0);
    await expect(errorMessage(page)).toBeVisible();
    await page.unrouteAll({ behavior: 'wait' });

    await reloadComments(page, post);
    await expectComments(post, [text]);
  });

  test('A9.15 a comment after the session has ended leads to login @T-9.3', async ({
    page,
    browser,
  }) => {
    const { id, caption, post } = await signedInWithComments(page);
    const author = await userId(page);
    const signOut = await page.request.post('/api/auth/sign-out', {
      data: {},
      headers: { Origin: WEB_URL },
    });
    expect(signOut.ok()).toBe(true);

    await submitComment(post, newText());
    await expect(page).toHaveURL(/\/login\b/, { timeout: 15_000 });

    const alan = await anotherUser(browser);
    expect(await commentTexts(alan.page.request, id)).toEqual([]);
    await follow(alan.page, author);
    await openDashboard(alan.page);
    const seen = postWithCaption(alan.page, caption);
    await expect(seen).toBeVisible();
    await expectCount(seen, 0);
    await alan.context.close();
  });

  test('A9.16 a comment is shown exactly as written @T-9.3', async ({ page }) => {
    const { post } = await signedInWithComments(page);
    const html = `<b>bold</b> & <i>italic</i> ${uniqueTag()}`;
    await submitComment(post, html);
    await expectComments(post, [html]);
    await expect(commentWith(post, html).getByText(html)).toBeVisible();
    await expect(comments(post).getByText('bold', { exact: true })).toHaveCount(0);

    const word = 'w'.repeat(300);
    await submitComment(post, word);
    await expectComments(post, [html, word]);
    // One pixel of tolerance for rounding.
    expect(await textOverflow(post, word)).toBeLessThanOrEqual(1);
  });

  test('A9.17 comments work with the keyboard and a screen reader @T-9.3', async ({ page }) => {
    await signUpAs(page);
    const { caption } = await newPost(page);
    await openDashboard(page);
    const post = postWithCaption(page, caption);
    await expect(commentButton(post)).toBeVisible();
    await commentButton(post).focus();
    await page.keyboard.press('Enter');
    await expect(commentButton(post, { expanded: true })).toBeFocused();
    await expectComments(post, []);

    const text = newText();
    await commentField(post).focus();
    await page.keyboard.type(text);
    await page.keyboard.press('Enter');
    await expectComments(post, [text]);
    await expect(commentField(post)).toHaveValue('');
    await expect(commentField(post)).toBeFocused();

    await expectAccessible(page);

    const dialog = deleteDialog(page);
    await deleteButton(commentWith(post, text)).focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await expect.poll(() => hasFocusInside(dialog)).toBe(true);
    await expectAccessible(page);

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(deleteButton(commentWith(post, text))).toBeFocused();
    await expectComments(post, [text]);

    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await expect.poll(() => hasFocusInside(dialog)).toBe(true);
    const isFocused = () =>
      confirmButton(dialog).evaluate((button) => button === button.ownerDocument.activeElement);
    for (let tabs = 0; tabs < 5 && !(await isFocused()); tabs += 1) {
      await page.keyboard.press('Tab');
    }
    await expect(confirmButton(dialog)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    await expectComments(post, []);
    await expect.poll(() => hasFocusInEmptySection(post)).toBe(true);
    // And it stays there: a list that is read again must not take the focus away.
    await page.waitForTimeout(500);
    expect(await hasFocusInEmptySection(post)).toBe(true);
  });
});
