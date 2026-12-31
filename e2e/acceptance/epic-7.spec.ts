// Code inside page.evaluate() runs in the browser, so this file needs the DOM types.
/// <reference lib="dom" />

import AxeBuilder from '@axe-core/playwright';
import {
  expect,
  type APIRequestContext,
  type APIResponse,
  type Browser,
  type Page,
} from '@playwright/test';

import { PASSWORD, SESSION_COOKIE, freshEmail } from '../support/auth.ts';
import { WEB_URL } from '../support/urls.ts';
import { expectAnimationsOver } from './helpers/animations.ts';
import { follow, userId } from './helpers/api.ts';
import {
  authorPicture,
  avatarDialog,
  busyAvatarButton,
  cardPicture,
  changeAvatar,
  changeAvatarButton,
  clearChosenPhoto,
  expectPicture,
  openAvatarDialog,
  picturePath,
  storyPicture,
  submitAvatar,
  updateAvatarButton,
  yourStory,
} from './helpers/avatar.ts';
import {
  EXIF_HEADER,
  canvasImage,
  choosePhoto,
  createPost,
  dropPhoto,
  expectPictureLoaded,
  jpegWithLocation,
  photo,
  postWithCaption,
  removePhotoButton,
  selectPhotoButton,
  signUpAs,
  storedImageUrl,
  uniqueTag,
  uploadImage,
} from './helpers/posts.ts';
import { ADULT } from './helpers/sign-up.ts';
import { test } from './helpers/test.ts';

// Acceptance scenarios of Epic 7, one test per scenario in epic-7.md. Locators use only roles,
// labels and text, so these tests do not depend on our markup.

const DESKTOP = { width: 1280, height: 800 };
const MOBILE = { width: 390, height: 844 };
const FIVE_MB = 5 * 1024 * 1024;

test.use({ viewport: DESKTOP });

async function openDashboard(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('main')).toBeVisible();
}

/** Signs up a fresh user and opens the dashboard. */
async function signedInOnDashboard(page: Page, name?: string) {
  const user = await signUpAs(page, name);
  await openDashboard(page);
  return user;
}

/** A second user in a browser of their own. */
async function anotherUser(browser: Browser, name?: string) {
  const context = await browser.newContext({ viewport: DESKTOP });
  const page = await context.newPage();
  const user = await signUpAs(page, name);
  return { context, page, ...user };
}

// --- The posts API --------------------------------------------------------------------------

type Headers = Record<string, string>;

const readFeed = (request: APIRequestContext, headers: Headers = {}): Promise<APIResponse> =>
  request.get('/api/trpc/posts.findAll', { headers });

const sendPost = (
  request: APIRequestContext,
  data: { image: string; caption: string; [extra: string]: string },
  headers: Headers = {},
): Promise<APIResponse> =>
  request.post('/api/trpc/posts.create', { data, headers: { Origin: WEB_URL, ...headers } });

/** Uploads a photo as this page's user and returns its stored name. */
async function uploadedPhoto(page: Page): Promise<string> {
  const response = await uploadImage(page.request, await photo(page));
  expect(response.ok()).toBe(true);
  const name = /[\w-]+\.(?:avif|gif|jpg|png|webp)\b/.exec(await response.text())?.[0];
  expect(name, 'the upload answers with a stored name').toBeDefined();
  return name as string;
}

function expectUnauthorized(response: APIResponse): void {
  expect(response.status()).toBe(401);
  expect(response.headers()['content-type'] ?? '').toContain('application/json');
}

/** The post with this caption in the feed that this page's user reads, as JSON text, or null. */
async function postInFeed(page: Page, caption: string): Promise<string | null> {
  const response = await readFeed(page.request);
  expect(response.status()).toBe(200);
  const find = (value: unknown): object | null => {
    if (typeof value !== 'object' || value === null) return null;
    if ('caption' in value && value.caption === caption) return value;
    for (const child of Object.values(value)) {
      const found = find(child);
      if (found) return found;
    }
    return null;
  };
  const post = find(await response.json());
  return post ? JSON.stringify(post) : null;
}

test.describe('Epic 7 posts API needs a signed-in user', () => {
  test('A7.1 reading the feed needs a session @T-7.2', async ({ page, request }) => {
    const refused = await readFeed(request);
    expectUnauthorized(refused);
    expect(await refused.text()).not.toContain('"caption"');

    await signUpAs(page);
    expect((await readFeed(page.request)).status()).toBe(200);
  });

  test('A7.2 creating a post needs a session @T-7.2', async ({ page, request }) => {
    await signUpAs(page);
    const image = await uploadedPhoto(page);
    const caption = `Nobody wrote this ${uniqueTag()}`;

    expectUnauthorized(await sendPost(request, { image, caption }));
    expect(await postInFeed(page, caption)).toBeNull();
  });

  test('A7.3 a session that is made up or has ended does not work @T-7.2', async ({
    page,
    request,
  }) => {
    await signUpAs(page);
    const image = await uploadedPhoto(page);
    const author = await userId(page);
    const caption = `No session ${uniqueTag()}`;

    const forged = { Cookie: `${SESSION_COOKIE}=forged.${uniqueTag()}` };
    expectUnauthorized(await readFeed(request, forged));
    expectUnauthorized(await sendPost(request, { image, caption }, forged));

    const cookies = await page.context().cookies(WEB_URL);
    const session = cookies.find((cookie) => cookie.name === SESSION_COOKIE);
    expect(session).toBeDefined();
    const old = { Cookie: `${SESSION_COOKIE}=${session?.value ?? ''}` };
    expect((await readFeed(request, old)).status()).toBe(200);

    const signOut = await page.request.post('/api/auth/sign-out', {
      data: {},
      headers: { Origin: WEB_URL },
    });
    expect(signOut.ok()).toBe(true);
    expectUnauthorized(await readFeed(request, old));
    expectUnauthorized(await sendPost(request, { image, caption }, old));

    await signUpAs(page);
    await follow(page, author);
    expect(await postInFeed(page, caption)).toBeNull();
  });

  test('A7.4 a post belongs to the user who created it @T-7.2', async ({ page, browser }) => {
    const grace = await signUpAs(page, `Grace ${uniqueTag()}`);
    const alan = await anotherUser(browser, `Alan ${uniqueTag()}`);
    await follow(alan.page, await userId(page));
    const image = await uploadedPhoto(page);

    const caption = `By Grace ${uniqueTag()}`;
    expect((await sendPost(page.request, { image, caption })).ok()).toBe(true);
    const post = await postInFeed(alan.page, caption);
    expect(post).toContain(grace.name);
    expect(post).not.toContain(alan.name);

    const session = (await (await alan.page.request.get('/api/auth/get-session')).json()) as {
      user: { id: string };
    };
    expect(session.user.id).toBeTruthy();
    const faked = `In Alan's name ${uniqueTag()}`;
    const response = await sendPost(page.request, {
      image,
      caption: faked,
      userId: session.user.id,
    });
    expect(response.status()).toBeLessThan(500);
    const fakedPost = await postInFeed(alan.page, faked);
    if (response.ok()) {
      expect(fakedPost).toContain(grace.name);
      expect(fakedPost).not.toContain(alan.name);
    } else {
      expect(fakedPost).toBeNull();
    }
    await alan.context.close();
  });

  test('A7.5 a user cannot post a photo that someone else uploaded @T-7.2', async ({
    page,
    browser,
  }) => {
    await signUpAs(page);
    const image = await uploadedPhoto(page);
    const alan = await anotherUser(browser);

    const caption = `Not my photo ${uniqueTag()}`;
    const response = await sendPost(alan.page.request, { image, caption });
    expect(response.status()).toBeGreaterThanOrEqual(400);
    expect(response.status()).toBeLessThan(500);
    expect(response.status()).not.toBe(401);
    expect(await postInFeed(alan.page, caption)).toBeNull();
    await alan.context.close();
  });
});

test.describe('Epic 7 profile picture', () => {
  test('A7.6 a user without a picture is shown with a default picture @T-7.1', async ({ page }) => {
    await signedInOnDashboard(page);
    await expect(yourStory(page)).toContainText(/your story/i);
    await expectPictureLoaded(cardPicture(page));
    await expectPictureLoaded(storyPicture(page));

    const { caption } = await createPost(page);
    const post = postWithCaption(page, caption);
    // The author's picture and the photo: two pictures, each with a text alternative.
    await expect(post.getByRole('img')).toHaveCount(2);
    await expectPictureLoaded(authorPicture(post));
  });

  test('A7.7 the profile card has a button that opens the dialog @T-7.1', async ({ page }) => {
    await signedInOnDashboard(page);
    const before = await picturePath(cardPicture(page));

    const dialog = await openAvatarDialog(page);
    await expect(dialog.getByText(/drag/i).first()).toBeVisible();
    await expect(selectPhotoButton(dialog)).toBeVisible();
    await expect(updateAvatarButton(dialog)).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    expect(await picturePath(cardPicture(page))).toBe(before);

    await page.setViewportSize(MOBILE);
    const mobileDialog = await openAvatarDialog(page);
    const box = await mobileDialog.boundingBox();
    expect(box).not.toBeNull();
    expect(box?.x ?? -1).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(MOBILE.width);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('A7.8 choosing a photo shows a preview that can be removed @T-7.1', async ({ page }) => {
    await signedInOnDashboard(page);
    const before = await picturePath(cardPicture(page));
    const dialog = await openAvatarDialog(page);

    await choosePhoto(page, dialog, {
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('shopping list'),
    });
    await expect(updateAvatarButton(dialog)).toBeDisabled();
    await expect(removePhotoButton(dialog)).toBeHidden();

    const expectPreview = async () => {
      await expect(removePhotoButton(dialog)).toBeVisible();
      await expect(selectPhotoButton(dialog)).toBeHidden();
      await expectPictureLoaded(dialog.getByRole('img').last());
      await expect(updateAvatarButton(dialog)).toBeEnabled();
    };
    const expectNoPreview = async () => {
      await expect(selectPhotoButton(dialog)).toBeVisible();
      await expect(removePhotoButton(dialog)).toBeHidden();
      await expect(updateAvatarButton(dialog)).toBeDisabled();
    };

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

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    expect(await picturePath(cardPicture(page))).toBe(before);
    await openAvatarDialog(page);
    await expectNoPreview();
  });

  test('A7.9 a new profile picture shows everywhere at once @T-7.1', async ({ page }) => {
    await signedInOnDashboard(page);
    const { caption } = await createPost(page);
    const post = postWithCaption(page, caption);
    let navigations = 0;
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) navigations += 1;
    });

    const picture = await changeAvatar(page);
    const expectEverywhere = async () => {
      for (const place of [cardPicture(page), storyPicture(page), authorPicture(post)]) {
        await expectPicture(place, picture);
        await expectPictureLoaded(place);
      }
    };
    await expectEverywhere();
    expect(navigations).toBe(0);

    await page.reload();
    await expectEverywhere();

    const next = await createPost(page);
    await expectPicture(authorPicture(postWithCaption(page, next.caption)), picture);
  });

  test('A7.10 other users see the new picture on the posts only @T-7.1', async ({
    page,
    browser,
  }) => {
    await signedInOnDashboard(page);
    const byDefault = await picturePath(cardPicture(page));
    const { caption } = await createPost(page);
    const picture = await changeAvatar(page);

    const alan = await anotherUser(browser);
    await follow(alan.page, await userId(page));
    await openDashboard(alan.page);
    const seen = authorPicture(postWithCaption(alan.page, caption));
    await expectPicture(seen, picture);
    await expectPictureLoaded(seen);
    await expectPicture(cardPicture(alan.page), byDefault);
    expect(await picturePath(storyPicture(alan.page))).not.toBe(picture);
    await alan.context.close();
  });

  test('A7.11 a profile picture can be replaced @T-7.1', async ({ page }) => {
    await signedInOnDashboard(page);
    const { caption } = await createPost(page);
    const first = await changeAvatar(page);

    const dialog = await openAvatarDialog(page);
    await expectPicture(dialog.getByRole('img').first(), first);
    await expectPictureLoaded(dialog.getByRole('img').first());
    await expect(selectPhotoButton(dialog)).toBeVisible();
    await submitAvatar(page, dialog);

    await expect.poll(() => picturePath(cardPicture(page))).not.toBe(first);
    const second = await picturePath(cardPicture(page));
    const post = postWithCaption(page, caption);
    for (const reload of [false, true]) {
      if (reload) await page.reload();
      for (const place of [cardPicture(page), storyPicture(page), authorPicture(post)]) {
        await expectPicture(place, second);
        await expectPictureLoaded(place);
      }
    }
  });

  test('A7.12 errors are shown in the dialog and the old picture stays @T-7.1', async ({
    page,
  }) => {
    await signedInOnDashboard(page);
    const old = await changeAvatar(page);
    const dialog = await openAvatarDialog(page);
    const alert = (text: RegExp) => dialog.getByRole('alert').filter({ hasText: text }).first();
    const sendIfPossible = async () => {
      if (await updateAvatarButton(dialog).isEnabled()) await updateAvatarButton(dialog).click();
    };

    await choosePhoto(page, dialog, {
      name: 'photo.png',
      mimeType: 'image/png',
      buffer: Buffer.from('This is a text file, not a photo.\n'),
    });
    await sendIfPossible();
    await expect(alert(/\S/)).toBeVisible({ timeout: 15_000 });
    await expect(dialog).toBeVisible();

    await clearChosenPhoto(dialog);
    const big = await canvasImage(page, { width: 1400, height: 1400, noise: true });
    expect(big.length).toBeGreaterThan(FIVE_MB);
    await choosePhoto(page, dialog, { name: 'big.png', mimeType: 'image/png', buffer: big });
    await sendIfPossible();
    await expect(alert(/too large|too big|exceeds|5\s?MB|size/i)).toBeVisible({ timeout: 15_000 });
    await expect(dialog).toBeVisible();

    await clearChosenPhoto(dialog);
    await page.route('**/api/upload/image', (route) => route.abort('connectionreset'));
    await choosePhoto(page, dialog, await photo(page));
    // The message about the big file is gone, so the next alert is about the connection.
    await expect(dialog.getByRole('alert').filter({ hasText: /\S/ })).toHaveCount(0);
    await updateAvatarButton(dialog).click();
    await expect(alert(/\S/)).toBeVisible({ timeout: 15_000 });
    await expect(dialog).toBeVisible();
    await page.unrouteAll({ behavior: 'wait' });
    // The page behind an open dialog is hidden from roles, so look at the card in a new tab.
    const stillOld = await page.context().newPage();
    await openDashboard(stillOld);
    await expectPicture(cardPicture(stillOld), old);
    await stillOld.close();

    await updateAvatarButton(dialog).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });
    await expect.poll(() => picturePath(cardPicture(page))).not.toBe(old);
    await expectPictureLoaded(cardPicture(page));
  });

  test('A7.13 a picture is sent only once on a double click @T-7.1', async ({ page }) => {
    await signedInOnDashboard(page);
    const before = await picturePath(cardPicture(page));
    let uploads = 0;
    // A slow connection: every request to the API waits a little before it goes out.
    await page.route('**/api/**', async (route) => {
      if (new URL(route.request().url()).pathname === '/api/upload/image') uploads += 1;
      await new Promise((resolve) => setTimeout(resolve, 800));
      await route.continue();
    });

    const dialog = await openAvatarDialog(page);
    await choosePhoto(page, dialog, await photo(page));
    await updateAvatarButton(dialog).dblclick();
    await expect(busyAvatarButton(dialog)).toBeDisabled();
    await expect(dialog).toBeHidden({ timeout: 20_000 });
    await expect.poll(() => picturePath(cardPicture(page)), { timeout: 15_000 }).not.toBe(before);
    expect(uploads).toBe(1);
    await page.unrouteAll({ behavior: 'wait' });
  });

  test('A7.14 a profile picture carries no location data @T-7.1', async ({ page }) => {
    await signedInOnDashboard(page);
    const file = await jpegWithLocation(page);
    expect(file.buffer.includes(EXIF_HEADER)).toBe(true);
    await changeAvatar(page, file);
    await expectPictureLoaded(cardPicture(page));

    const stored = await page.request.get(await storedImageUrl(cardPicture(page)));
    expect(stored.ok()).toBe(true);
    expect(stored.headers()['content-type'] ?? '').toMatch(/^image\//);
    const bytes = await stored.body();
    expect(bytes.length).toBeGreaterThan(0);
    expect(bytes.includes(EXIF_HEADER)).toBe(false);
  });

  test('A7.15 the profile picture dialog is accessible @T-7.1', async ({ page }) => {
    await signedInOnDashboard(page);
    await changeAvatarButton(page).focus();
    await page.keyboard.press('Enter');
    const dialog = avatarDialog(page);
    await expect(dialog).toBeVisible();
    await expect
      .poll(() => dialog.evaluate((element) => element.contains(document.activeElement)))
      .toBe(true);

    await expectAnimationsOver(page);
    const { violations } = await new AxeBuilder({ page }).analyze();
    const serious = violations
      .filter(({ impact }) => impact === 'serious' || impact === 'critical')
      .map(({ id, help, nodes }) => `${id}: ${help} (${nodes.length})`);
    expect(serious).toEqual([]);

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(changeAvatarButton(page)).toBeFocused();
  });

  test('A7.16 a profile picture can only be the own upload @T-7.1', async ({ page, browser }) => {
    await signUpAs(page);
    const graces = await uploadedPhoto(page);
    const alan = await anotherUser(browser);
    await openDashboard(alan.page);
    await expectPictureLoaded(cardPicture(alan.page));
    const byDefault = await picturePath(cardPicture(alan.page));

    const elsewhere = 'https://pictures.example.com/me.png';
    for (const image of [elsewhere, graces, `/api/uploads/${graces}`]) {
      const response = await alan.page.request.post('/api/auth/update-user', {
        data: { image },
        headers: { Origin: WEB_URL },
      });
      expect(response.status(), image).toBeLessThan(500);
      await openDashboard(alan.page);
      await expectPicture(cardPicture(alan.page), byDefault);
    }

    const { caption } = await createPost(alan.page);
    await follow(page, await userId(alan.page));
    await openDashboard(page);
    const seen = authorPicture(postWithCaption(page, caption));
    await expectPicture(seen, byDefault);
    await expectPictureLoaded(seen);
    await alan.context.close();

    const context = await browser.newContext({ viewport: DESKTOP });
    const newcomer = await context.newPage();
    const signUp = await newcomer.request.post('/api/auth/sign-up/email', {
      data: {
        name: 'Mallory',
        email: freshEmail(),
        password: PASSWORD,
        image: elsewhere,
        ...ADULT,
      },
      headers: { Origin: WEB_URL },
    });
    expect(signUp.status()).toBeLessThan(500);
    if (signUp.ok()) {
      await openDashboard(newcomer);
      await expectPicture(cardPicture(newcomer), byDefault);
    }
    await context.close();
  });
});
