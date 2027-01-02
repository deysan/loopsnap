// Code inside page.evaluate() runs in the browser, so this file needs the DOM types.
/// <reference lib="dom" />

import { expect, type APIResponse, type Locator, type Page } from '@playwright/test';

import { SESSION_COOKIE } from '../support/auth.ts';
import { WEB_URL } from '../support/urls.ts';
import { expectAnimationsOver } from './helpers/animations.ts';
import { follow, userId } from './helpers/api.ts';
import { expectComments, submitComment } from './helpers/comments.ts';
import { expectShown, heart } from './helpers/likes.ts';
import {
  askForLoop,
  expectAnimated,
  expectOrdinary,
  expectPreview,
  expectStillPicture,
  makeLoop,
  sendShare,
  shareFrom,
  startPost,
} from './helpers/motion.ts';
import {
  EXIF_HEADER,
  TINY_GIF,
  canvasImage,
  choosePhoto,
  createPost,
  createPostButton,
  dropPhoto,
  expectPictureLoaded,
  hugeDimensionsPng,
  jpegWithLocation,
  openCreatePost,
  photo,
  postDialog,
  postPhoto,
  postWithCaption,
  posts,
  removePhotoButton,
  selectPhotoButton,
  shareButton,
  signUpAs,
  storedImageUrl,
  uniqueTag,
  uploadImage,
  waitForFeed,
  postPhotoUrl,
  postPhotoUrls,
  type TestFile,
} from './helpers/posts.ts';
import { closeDialog, openProfile, openedPost, tab } from './helpers/profiles.ts';
import { bookmark, expectSaved } from './helpers/saved.ts';
import { uploadFile } from './helpers/stories.ts';
import { test } from './helpers/test.ts';

// Acceptance scenarios of Epic 6, one test per scenario in epic-6.md (A6.1 is a developer check
// without a test, A6.16 is withdrawn). Locators use only roles, labels and text, so these tests do not depend on our
// markup.

const DESKTOP = { width: 1280, height: 800 };
const MOBILE = { width: 390, height: 844 };
const FIVE_MB = 5 * 1024 * 1024;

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

/** A short JSON error: JSON, a message, and nothing that looks like a stack trace. */
async function expectShortJsonError(response: APIResponse, meaning?: RegExp): Promise<void> {
  expect(response.headers()['content-type'] ?? '').toContain('application/json');
  const text = await response.text();
  expect(text.length).toBeLessThan(2000);
  expect(text).not.toMatch(/\bat \S+ \(|\.[cm]?[jt]s:\d+|node_modules/);
  if (meaning) expect(text).toMatch(meaning);
}

async function expectBackendUp(page: Page): Promise<void> {
  const health = await page.request.get('/api/health');
  expect(health.status()).toBe(200);
}

/** Counts navigations of the main frame, to prove that something happened without a reload. */
function countNavigations(page: Page): () => number {
  let navigations = 0;
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) navigations += 1;
  });
  return () => navigations;
}

/** The index of the first post in the feed that matches, or -1. */
async function indexOfPost(page: Page, matches: (post: Locator) => Promise<boolean>) {
  const all = await posts(page).all();
  for (const [index, post] of all.entries()) {
    if (await matches(post)) return index;
  }
  return -1;
}

/** The first error message announced in the dialog that has some text. */
const alertIn = (dialog: Locator, text: RegExp = /\S/): Locator =>
  dialog.getByRole('alert').filter({ hasText: text }).first();

test.describe('Epic 6 upload endpoint', () => {
  test('A6.2 a signed-in user can upload an image @T-6.4', async ({ page }) => {
    await signUpAs(page);
    const files: TestFile[] = [
      { name: 'a.png', mimeType: 'image/png', buffer: await canvasImage(page) },
      {
        name: 'b.jpg',
        mimeType: 'image/jpeg',
        buffer: await canvasImage(page, { type: 'image/jpeg' }),
      },
      {
        name: 'c.webp',
        mimeType: 'image/webp',
        buffer: await canvasImage(page, { type: 'image/webp' }),
      },
      { name: 'd.gif', mimeType: 'image/gif', buffer: TINY_GIF },
    ];
    for (const file of files) {
      const response = await uploadImage(page.request, file);
      expect(response.status(), file.name).toBeGreaterThanOrEqual(200);
      expect(response.status(), file.name).toBeLessThan(300);
      const body: unknown = await response.json();
      expect(JSON.stringify(body), file.name).toMatch(
        /"[^"]+\.[a-z0-9]{3,4}"|"(https?:)?\/[^"]+"/i,
      );
    }
  });

  test('A6.3 uploading needs a session @T-6.4', async ({ request, page }) => {
    const file = { name: 'a.png', mimeType: 'image/png', buffer: await canvasImage(page) };
    const response = await uploadImage(request, file);
    expect(response.status()).toBe(401);
  });

  test('A6.4 a file that is not really an image is refused @T-6.4', async ({ page }) => {
    await signUpAs(page);
    const fakes: TestFile[] = [
      {
        name: 'photo.jpg',
        mimeType: 'image/jpeg',
        buffer: Buffer.from('This is a text file, not a photo.\n'),
      },
      {
        name: 'drawing.svg',
        mimeType: 'image/svg+xml',
        buffer: Buffer.from(
          '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>1</script></svg>',
        ),
      },
      { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.alloc(0) },
    ];
    for (const fake of fakes) {
      const response = await uploadImage(page.request, fake);
      expect(response.status(), fake.name).toBe(400);
      await expectShortJsonError(response, /image|type|format|file/i);
    }
    await expectBackendUp(page);
  });

  test('A6.5 a file over the size limit is refused @T-6.4', async ({ page }) => {
    await signUpAs(page);
    const buffer = await canvasImage(page, { width: 1400, height: 1400, noise: true });
    expect(buffer.length).toBeGreaterThan(FIVE_MB);

    const response = await uploadImage(page.request, {
      name: 'big.png',
      mimeType: 'image/png',
      buffer,
    });
    expect([400, 413]).toContain(response.status());
    expect(await response.text()).toMatch(/too large|exceeds|size|limit|5\s?MB/i);
  });

  test('A6.6 an upload without a file is refused @T-6.4', async ({ page }) => {
    await signUpAs(page);
    const response = await uploadImage(page.request, null);
    expect(response.status()).toBe(400);
    await expectShortJsonError(response, /file|image|required|missing|no /i);
  });

  test('A6.7 an image with absurd pixel dimensions is refused safely @T-6.4', async ({ page }) => {
    await signUpAs(page);
    const response = await uploadImage(page.request, {
      name: 'huge.png',
      mimeType: 'image/png',
      buffer: hugeDimensionsPng(),
    });
    expect(response.status()).toBeGreaterThanOrEqual(400);
    expect(response.status()).toBeLessThan(500);
    // Not 401 (the user is signed in) and not 404 (the endpoint exists).
    expect([401, 404]).not.toContain(response.status());
    await expectBackendUp(page);
  });
});

test.describe('Epic 6 create-post dialog', () => {
  test.use({ viewport: DESKTOP });

  test('A6.8 the dashboard has a button that opens the dialog @T-6.5', async ({ page }) => {
    await signedInOnDashboard(page);
    await expect(createPostButton(page)).toBeInViewport();

    const dialog = await openCreatePost(page);
    await expect(dialog.getByText(/drag/i).first()).toBeVisible();
    await expect(selectPhotoButton(dialog)).toBeVisible();
    await expect(dialog.getByLabel('Caption')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Back', exact: true })).toBeVisible();
    await expect(shareButton(dialog)).toBeDisabled();

    // A caption alone is not enough.
    await dialog.getByLabel('Caption').fill('Only words');
    await expect(shareButton(dialog)).toBeDisabled();

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    await page.setViewportSize(MOBILE);
    await expect(createPostButton(page)).toBeInViewport();
    const mobileDialog = await openCreatePost(page);
    const box = await mobileDialog.boundingBox();
    expect(box).not.toBeNull();
    expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 0) <= MOBILE.width).toBe(true);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('A6.9 choosing a photo shows a preview that can be removed @T-6.5', async ({ page }) => {
    await signedInOnDashboard(page);
    const dialog = await openCreatePost(page);

    await choosePhoto(page, dialog, await photo(page));
    const preview = dialog.getByRole('img');
    await expect(preview.first()).toBeVisible();
    await expectPictureLoaded(preview.first());
    await expect(selectPhotoButton(dialog)).toBeHidden();

    await dialog.getByLabel('Caption').fill('A sunny day');
    await expect(shareButton(dialog)).toBeEnabled();

    await removePhotoButton(dialog).click();
    await expect(preview).toHaveCount(0);
    await expect(selectPhotoButton(dialog)).toBeVisible();
    await expect(shareButton(dialog)).toBeDisabled();

    await choosePhoto(page, dialog, await photo(page));
    await dialog.getByLabel('Caption').fill('Another day');
    await dialog.getByRole('button', { name: 'Back', exact: true }).click();
    // "Back" may also close the dialog; either way nothing is kept.
    if (await dialog.isHidden()) await openCreatePost(page);
    await expect(postDialog(page).getByRole('img')).toHaveCount(0);
    await expect(postDialog(page).getByLabel('Caption')).toHaveValue('');
  });

  test('A6.10 dragging a photo onto the dialog shows a preview @T-6.5', async ({ page }) => {
    await signedInOnDashboard(page);
    const dialog = await openCreatePost(page);
    const jpeg: TestFile = {
      name: 'dropped.jpg',
      mimeType: 'image/jpeg',
      buffer: await canvasImage(page, { type: 'image/jpeg' }),
    };
    await dropPhoto(page, dialog, jpeg);
    const preview = dialog.getByRole('img').first();
    await expect(preview).toBeVisible();
    await expectPictureLoaded(preview);
  });

  test('A6.11 a file that is not an image is not taken as the photo @T-6.5', async ({ page }) => {
    await signedInOnDashboard(page);
    const dialog = await openCreatePost(page);
    await choosePhoto(page, dialog, {
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('shopping list'),
    });
    await dialog.getByLabel('Caption').fill('Not a photo');
    await expect(dialog.getByRole('img')).toHaveCount(0);
    await expect(shareButton(dialog)).toBeDisabled();
  });

  test('A6.20 the create-post dialog is accessible @T-6.5', async ({ page }) => {
    await signedInOnDashboard(page);
    await createPostButton(page).focus();
    await page.keyboard.press('Enter');
    const dialog = postDialog(page);
    await expect(dialog).toBeVisible();
    await expect
      .poll(() => dialog.evaluate((element) => element.contains(document.activeElement)))
      .toBe(true);

    expect(await seriousViolations(page)).toEqual([]);

    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(createPostButton(page)).toBeFocused();
  });
});

test.describe('Epic 6 creating posts', () => {
  test.use({ viewport: DESKTOP });

  test('A6.12 a new post appears at the top of the feed @T-6.6', async ({ page }) => {
    await signedInOnDashboard(page);
    await waitForFeed(page);
    // The posts that were there before, by photo. On an empty feed, make one first, so "above
    // every earlier post" is always checked. Posts that parallel tests add meanwhile may land
    // anywhere above these, so only the order against these earlier posts is checked.
    if ((await posts(page).count()) === 0) await createPost(page);
    const earlier = await postPhotoUrls(page, 5);
    expect(earlier.length).toBeGreaterThan(0);
    const navigations = countNavigations(page);

    const caption = `Sunset over the bay ${uniqueTag()}`;
    await createPost(page, { caption });
    expect(navigations()).toBe(0);

    const post = postWithCaption(page, caption);
    await expect(post).toHaveCount(1);
    await expectPictureLoaded(await postPhoto(post));
    await expect(post.getByText(/^0 likes$/i)).toBeVisible();
    await expect(post.getByText(/just now|\bago\b/i)).toBeVisible();
    await expect(post.getByText(/view all 0 comments?/i)).toHaveCount(0);
    // "<author> <caption>": the author is checked in A6.21, here only that one comes first.
    const captionLine = (await post.innerText())
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line.endsWith(` ${caption}`));
    expect(captionLine?.length ?? 0).toBeGreaterThan(caption.length + 1);

    const ownIndex = await indexOfPost(page, async (candidate) =>
      (await candidate.innerText()).includes(caption),
    );
    expect(ownIndex).toBeGreaterThanOrEqual(0);
    const earlierIndexes: number[] = [];
    for (const url of earlier) {
      const index = await indexOfPost(
        page,
        async (candidate) => (await postPhotoUrl(candidate)) === url,
      );
      if (index >= 0) earlierIndexes.push(index);
    }
    expect(earlierIndexes.length).toBeGreaterThan(0);
    expect(ownIndex).toBeLessThan(Math.min(...earlierIndexes));

    const dialog = await openCreatePost(page);
    await expect(dialog.getByRole('img')).toHaveCount(0);
    await expect(dialog.getByLabel('Caption')).toHaveValue('');
  });

  test('A6.13 posts are saved and followers see them newest first @T-6.6', async ({
    page,
    browser,
  }) => {
    await signedInOnDashboard(page);
    const captionA = `From A ${uniqueTag()}`;
    await createPost(page, { caption: captionA });

    const contextB = await browser.newContext({ viewport: DESKTOP });
    const pageB = await contextB.newPage();
    await signedInOnDashboard(pageB);
    const captionB = `From B ${uniqueTag()}`;
    await createPost(pageB, { caption: captionB });
    await follow(page, await userId(pageB));
    await follow(pageB, await userId(page));

    for (const viewer of [page, pageB]) {
      await viewer.reload();
      await expect(postWithCaption(viewer, captionA)).toBeVisible();
      await expect(postWithCaption(viewer, captionB)).toBeVisible();
      const indexA = await indexOfPost(viewer, async (p) =>
        (await p.innerText()).includes(captionA),
      );
      const indexB = await indexOfPost(viewer, async (p) =>
        (await p.innerText()).includes(captionB),
      );
      expect(indexB).toBeLessThan(indexA);
    }
    await expectPictureLoaded(await postPhoto(postWithCaption(page, captionA)));
    await contextB.close();
  });

  test('A6.14 a post cannot be shared twice by a double click @T-6.6', async ({ page }) => {
    await signedInOnDashboard(page);
    // A slow connection: every request to the API waits a little before it goes out.
    await page.route('**/api/**', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 800));
      await route.continue();
    });

    const dialog = await openCreatePost(page);
    await choosePhoto(page, dialog, await photo(page));
    const caption = `Only once ${uniqueTag()}`;
    await dialog.getByLabel('Caption').fill(caption);
    await shareButton(dialog).dblclick();
    // The button may say "Sharing…" meanwhile.
    await expect(dialog.getByRole('button', { name: /^shar(e|ing)\b/i })).toBeDisabled();
    await expect(dialog).toBeHidden({ timeout: 20_000 });

    await expect(postWithCaption(page, caption)).toHaveCount(1);
    await page.unrouteAll({ behavior: 'wait' });
    await page.reload();
    await expect(postWithCaption(page, caption)).toHaveCount(1);
  });

  test('A6.15 upload errors are shown in the dialog @T-6.6', async ({ page }) => {
    await signedInOnDashboard(page);
    const dialog = await openCreatePost(page);
    const caption = `Should fail ${uniqueTag()}`;

    await choosePhoto(page, dialog, {
      name: 'photo.png',
      mimeType: 'image/png',
      buffer: Buffer.from('This is a text file, not a photo.\n'),
    });
    await dialog.getByLabel('Caption').fill(caption);
    if (await shareButton(dialog).isEnabled()) await shareButton(dialog).click();
    await expect(alertIn(dialog)).toBeVisible({ timeout: 15_000 });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel('Caption')).toHaveValue(caption);
    await expect(postWithCaption(page, caption)).toHaveCount(0);

    // A real photo over the limit.
    if (await removePhotoButton(dialog).isVisible()) await removePhotoButton(dialog).click();
    const big = await canvasImage(page, { width: 1400, height: 1400, noise: true });
    expect(big.length).toBeGreaterThan(FIVE_MB);
    await choosePhoto(page, dialog, { name: 'big.png', mimeType: 'image/png', buffer: big });
    await dialog.getByLabel('Caption').fill(caption);
    if (await shareButton(dialog).isEnabled()) await shareButton(dialog).click();
    await expect(alertIn(dialog, /too large|too big|exceeds|5\s?MB|size/i)).toBeVisible({
      timeout: 15_000,
    });
    await expect(dialog).toBeVisible();

    await page.reload();
    await expect(page.getByRole('main')).toBeVisible();
    await expect(postWithCaption(page, caption)).toHaveCount(0);
  });

  test('A6.17 a caption is shown as plain text @T-6.6', async ({ page }) => {
    await signedInOnDashboard(page);
    const tag = uniqueTag();
    const caption = `<b>Bold?</b> <i>no</i> & "quotes" ${tag}`;
    await createPost(page, { caption });

    const post = postWithCaption(page, tag);
    expect(await post.innerText()).toContain(caption);
    const styled = await post.evaluate((element) =>
      Array.from(element.querySelectorAll('*')).some((child) => {
        const style = getComputedStyle(child);
        return (
          child.textContent?.trim() === 'Bold?' &&
          (Number(style.fontWeight) >= 600 || style.fontStyle === 'italic')
        );
      }),
    );
    expect(styled).toBe(false);
  });

  test('A6.18 a shared photo carries no location data @T-6.6', async ({ page }) => {
    await signedInOnDashboard(page);
    const file = await jpegWithLocation(page);
    expect(file.buffer.includes(EXIF_HEADER)).toBe(true);

    const { caption } = await createPost(page, { file });
    const image = await postPhoto(postWithCaption(page, caption));
    await expectPictureLoaded(image);

    const stored = await page.request.get(await storedImageUrl(image));
    expect(stored.ok()).toBe(true);
    expect(stored.headers()['content-type'] ?? '').toMatch(/^image\//);
    const bytes = await stored.body();
    expect(bytes.length).toBeGreaterThan(0);
    expect(bytes.includes(EXIF_HEADER)).toBe(false);
  });

  test('A6.19 a session cookie that is not valid leads to the sign-in page @T-6.6', async ({
    context,
    page,
  }) => {
    await context.addCookies([
      { name: SESSION_COOKIE, value: `forged.${uniqueTag()}`, url: WEB_URL },
    ]);
    await page.goto('/');
    await expect(page).toHaveURL('/login', { timeout: 15_000 });
  });
});

test.describe('Epic 6 authorship', () => {
  test.use({ viewport: DESKTOP });

  test('A6.21 a post shows its real author @T-6.6', async ({ page, browser }) => {
    const { name } = await signedInOnDashboard(page, `Grace ${uniqueTag()}`);
    const { caption } = await createPost(page);

    const expectAuthor = async (viewer: Page) => {
      const post = postWithCaption(viewer, caption);
      const lines = (await post.innerText())
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
      expect(lines[0]).toBe(name);
      expect(lines.some((line) => line === `${name} ${caption}`)).toBe(true);
    };
    await expectAuthor(page);

    const other = await browser.newContext({ viewport: DESKTOP });
    const otherPage = await other.newPage();
    await signUpAs(otherPage);
    await follow(otherPage, await userId(page));
    await openDashboard(otherPage);
    await expect(postWithCaption(otherPage, caption)).toBeVisible();
    await expectAuthor(otherPage);
    await other.close();
  });
});

/** What the name of a post or its photo has to say when there is no caption to name it. */
const SAYS_WHAT_IT_IS = /\b(photo|picture|image|post|loop)\b/i;
/** What is left of a name when a text is put together around a caption that is not there. */
const BROKEN_NAME = /\b(undefined|null)\b|""|''|“”|‘’|«»|[:,]\s*[:,.]|[:,–—-]\s*$|^\s*[:,.–—-]/i;

async function expectNameWithoutCaption(element: Locator): Promise<void> {
  await expect(element).toHaveAccessibleName(SAYS_WHAT_IT_IS);
  await expect(element).not.toHaveAccessibleName(BROKEN_NAME);
}

/** The author's name stands there once, as the author, and not again where the caption would be. */
async function expectNoCaption(post: Locator, author: string): Promise<void> {
  await expect(post.getByText(author).first()).toBeVisible();
  const lines = (await post.innerText()).split('\n').map((line) => line.trim());
  expect(
    lines.filter((line) => line === author || line.startsWith(`${author} `)),
    'the name of the author is there once',
  ).toEqual([author]);
}

/** The same for a post in the feed, where the photo stands between the author and the caption. */
async function expectNoCaptionInFeed(post: Locator, author: string): Promise<void> {
  await expectNoCaption(post, author);
  const photoBox = await (await postPhoto(post)).boundingBox();
  const nameBox = await post.getByText(author).first().boundingBox();
  expect(nameBox?.y ?? Infinity, 'the name stands above the photo').toBeLessThan(photoBox?.y ?? 0);
  await expect(post.getByText(/^0 likes$/i)).toBeVisible();
  await expect(post.getByText(/just now|\bago\b/i)).toBeVisible();
}

const heightOf = async (post: Locator): Promise<number> =>
  (await post.boundingBox())?.height ?? Number.NaN;

test.describe('Epic 6 posts without a caption', () => {
  test.use({ viewport: DESKTOP });
  // Two of these tests wait for loops.
  test.describe.configure({ timeout: 120_000 });

  test('A6.22 a photo can be shared without a caption @T-6.7', async ({ page, browser }) => {
    const { name } = await signedInOnDashboard(page, `Ada ${uniqueTag()}`);
    await waitForFeed(page);
    const { caption } = await createPost(page);
    const navigations = countNavigations(page);

    // Her feed holds only her own posts, so the number of posts tells when a new one is there.
    for (const [index, blank] of ['', '     '].entries()) {
      const dialog = await openCreatePost(page);
      await choosePhoto(page, dialog, await photo(page));
      if (blank) await dialog.getByLabel('Caption').fill(blank);
      await expect(shareButton(dialog)).toBeEnabled();
      await shareButton(dialog).click();
      await expect(dialog).toBeHidden({ timeout: 15_000 });
      await expect(posts(page)).toHaveCount(index + 2);
      await expect(posts(page).last()).toContainText(caption);
    }
    expect(navigations()).toBe(0);

    const expectFeed = async (viewer: Page) => {
      await expect(posts(viewer)).toHaveCount(3);
      const withCaption = posts(viewer).last();
      await expect(withCaption).toContainText(`${name} ${caption}`);
      for (const post of [posts(viewer).nth(0), posts(viewer).nth(1)]) {
        const image = await postPhoto(post);
        await expectPictureLoaded(image);
        await expectNoCaptionInFeed(post, name);
        await expectNameWithoutCaption(image);
        // All photos have the same size, so the only difference in height is the caption.
        expect(await heightOf(post), 'no empty line').toBeLessThan(
          (await heightOf(withCaption)) - 10,
        );
      }
    };
    await expectFeed(page);
    await page.reload();
    await expectFeed(page);

    const context = await browser.newContext({ viewport: DESKTOP });
    const alan = await context.newPage();
    await signUpAs(alan, `Alan ${uniqueTag()}`);
    await follow(alan, await userId(page));
    await openDashboard(alan);
    await expectFeed(alan);
  });

  test('A6.23 a loop can be shared without a caption @T-6.7', async ({ page }) => {
    const { name } = await signedInOnDashboard(page, `Ada ${uniqueTag()}`);
    await waitForFeed(page);
    const navigations = countNavigations(page);

    const expectLoops = async (count: number) => {
      await expect(posts(page)).toHaveCount(count);
      for (const post of await posts(page).all()) {
        await post.scrollIntoViewIfNeeded();
        await expectAnimated(post);
        await expectNoCaptionInFeed(post, name);
      }
    };
    for (const [index, blank] of [undefined, '     '].entries()) {
      const { dialog } = await startPost(page, { caption: '' });
      await askForLoop(dialog, 'Slow zoom');
      await expectPreview(dialog);
      await expect(shareButton(dialog)).toBeEnabled();
      await shareFrom(dialog, blank);
      await expectLoops(index + 1);
    }
    expect(navigations()).toBe(0);

    await page.reload();
    await expectLoops(2);
  });

  test('A6.24 a post without a caption works on the profile and in the dialog @T-6.7', async ({
    page,
    browser,
  }) => {
    const context = await browser.newContext({ viewport: DESKTOP });
    const grace = await context.newPage();
    const { name } = await signUpAs(grace, `Grace ${uniqueTag()}`);
    const shared = await grace.request.post('/api/trpc/posts.create', {
      data: { image: await uploadFile(grace.request, await photo(grace)), caption: '' },
      headers: { Origin: WEB_URL },
    });
    expect(shared.status(), await shared.text()).toBe(200);
    const image = await uploadFile(grace.request, await photo(grace));
    const loopId = await makeLoop(grace.request, image);
    const sharedLoop = await sendShare(grace.request, loopId, '     ');
    expect(sharedLoop.status(), await sharedLoop.text()).toBe(200);

    const alan = await signUpAs(page, `Alan ${uniqueTag()}`);
    await openProfile(page, await userId(grace), name);
    // Without a caption nothing tells the posts apart but their order: the newest is the first.
    const panel = page.getByRole('main').getByRole('tabpanel');
    const tiles = panel.getByRole('button').or(panel.getByRole('link'));
    await expect(tiles).toHaveCount(2);
    const [loopTile, photoTile] = [tiles.nth(0), tiles.nth(1)];
    for (const tile of [loopTile, photoTile]) {
      await expectStillPicture(tile);
      await expectNameWithoutCaption(tile);
    }
    const loopSign = /\b(loop|animated|animation|motion|ai[- ]generated)\b/i;
    await expect(loopTile).toHaveAccessibleName(loopSign);
    await expect(photoTile).not.toHaveAccessibleName(loopSign);
    await expectAnimationsOver(page);
    expect(await seriousViolations(page)).toEqual([]);

    const dialog = openedPost(page);
    await photoTile.click();
    await expect(dialog).toBeVisible();
    const opened = await postPhoto(dialog);
    await expectPictureLoaded(opened);
    await expectNameWithoutCaption(opened);
    await expectOrdinary(dialog);
    await expectShown(dialog, { likes: 0, isLiked: false });
    await expectComments(dialog, []);
    await expectNoCaption(dialog, name);
    await expectAnimationsOver(page);
    expect(await seriousViolations(page)).toEqual([]);

    await heart(dialog).click();
    await expectShown(dialog, { likes: 1, isLiked: true });
    const comment = `Nice ${uniqueTag()}`;
    await submitComment(dialog, comment);
    await expectComments(dialog, [comment]);
    await bookmark(dialog).click();
    await expectSaved(dialog, true);
    await closeDialog(dialog);

    await loopTile.click();
    await expect(dialog).toBeVisible();
    await expectAnimated(dialog);
    await expectNoCaption(dialog, name);
    await closeDialog(dialog);

    await openProfile(page, await userId(page), alan.name);
    await tab(page, 'Saved').click();
    await expect(tiles).toHaveCount(1);
    await expectNameWithoutCaption(tiles);
    await tiles.click();
    await expect(dialog).toBeVisible();
    await expectSaved(dialog, true);
    await expectComments(dialog, [comment]);
    await expectNoCaption(dialog, name);
  });
});

interface AxeViolation {
  id: string;
  impact?: string | null;
  help: string;
  nodes: unknown[];
}

interface AxeBuilderConstructor {
  new (options: { page: Page }): { analyze(): Promise<{ violations: AxeViolation[] }> };
}

/** Serious and critical axe findings for the page (the same check as Epic 5's A5.15). */
async function seriousViolations(page: Page): Promise<string[]> {
  const axePackage = '@axe-core/playwright';
  const { default: AxeBuilder } = (await import(axePackage)) as { default: AxeBuilderConstructor };
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map((violation) => `${violation.id}: ${violation.help} (${violation.nodes.length})`);
}
