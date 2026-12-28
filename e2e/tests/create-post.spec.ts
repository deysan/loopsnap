import { randomUUID } from 'node:crypto';
import { deflateSync, crc32 } from 'node:zlib';

import { expect, test, type Locator, type Page } from '@playwright/test';

import { registerUser } from '../support/auth.ts';

// Sharing from the create-post dialog against the real backend: the photo goes to the upload
// endpoint as form data, posts.create stores the post, and failures of either reach the dialog.

const UPLOAD = '**/api/upload/image';
const CREATE = '**/api/trpc/posts.create*';

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/** A real 2 × 2 grey PNG. */
function tinyPng(): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(2, 0);
  header.writeUInt32BE(2, 4);
  header.writeUInt8(8, 8); // bit depth
  header.writeUInt8(0, 9); // greyscale
  const rows = Buffer.from([0, 128, 128, 0, 128, 128]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

async function openDialog(page: Page) {
  await registerUser(page.request);
  await page.goto('/');
  await page.getByRole('button', { name: 'Create post' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create new post' });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function pickAndCaption(
  page: Page,
  file: { name: string; mimeType: string; buffer: Buffer },
  caption = 'Sunset over the bay',
) {
  const dialog = page.getByRole('dialog', { name: 'Create new post' });
  const chooser = page.waitForEvent('filechooser');
  await dialog.getByRole('button', { name: 'Select from computer' }).click();
  await (await chooser).setFiles(file);
  await dialog.getByLabel('Caption').fill(caption);
}

test('Share uploads the photo as form data and the post appears in the feed', async ({ page }) => {
  const dialog = await openDialog(page);
  const caption = `Sunset ${randomUUID()}`;
  await pickAndCaption(
    page,
    { name: 'sunset.png', mimeType: 'image/png', buffer: tinyPng() },
    caption,
  );

  const upload = page.waitForResponse(UPLOAD);
  await dialog.getByRole('button', { name: 'Share' }).click();
  const response = await upload;

  expect(response.status()).toBe(201);
  expect(response.request().headers()['content-type']).toMatch(/^multipart\/form-data; boundary=/);
  expect(await response.json()).toEqual({
    key: expect.stringMatching(/\.webp$/),
    url: expect.stringMatching(/^\/api\/uploads\//),
  });
  await expect(dialog).toBeHidden();
  const post = page.getByRole('main').getByRole('article').filter({ hasText: caption });
  await expect(post).toHaveCount(1);
  await expect(post.getByText('just now')).toBeVisible();
});

test('a connection lost while creating the post is reported, and sharing again works', async ({
  page,
}) => {
  const dialog = await openDialog(page);
  const caption = `Second try ${randomUUID()}`;
  await pickAndCaption(
    page,
    { name: 'sunset.png', mimeType: 'image/png', buffer: tinyPng() },
    caption,
  );
  await page.route(CREATE, (route) => route.abort('connectionreset'));
  await dialog.getByRole('button', { name: 'Share' }).click();

  await expect(dialog.getByRole('alert')).toContainText(/could not reach the server/i);
  await expect(dialog.getByLabel('Caption')).toHaveValue(caption);

  await page.unroute(CREATE);
  await dialog.getByRole('button', { name: 'Share' }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole('main').getByRole('article').filter({ hasText: caption }),
  ).toHaveCount(1);
});

test("a file the backend refuses shows the backend's reason in the dialog", async ({ page }) => {
  const dialog = await openDialog(page);
  // Named and typed as a PNG, so the dialog takes it; the backend reads the bytes.
  await pickAndCaption(page, {
    name: 'photo.png',
    mimeType: 'image/png',
    buffer: Buffer.from('not really a picture'),
  });

  await dialog.getByRole('button', { name: 'Share' }).click();

  await expect(dialog.getByRole('alert')).toContainText(/not a supported image/i);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel('Caption')).toHaveValue('Sunset over the bay');
  await expect(dialog.getByRole('button', { name: 'Share' })).toBeEnabled();
});

test('a dropped connection is reported in the dialog', async ({ page }) => {
  const dialog = await openDialog(page);
  await pickAndCaption(page, { name: 'sunset.png', mimeType: 'image/png', buffer: tinyPng() });
  await page.route(UPLOAD, (route) => route.abort('internetdisconnected'));

  await dialog.getByRole('button', { name: 'Share' }).click();

  await expect(dialog.getByRole('alert')).toContainText(/could not reach the server/i);
  await expect(dialog).toBeVisible();
});

// Where the "Create post" button is. It must not cover the controls of the page, and jsdom has no
// layout, so only a browser can tell.

const PHONE = { width: 390, height: 844 };
/** From this width on the button is fixed at the bottom right; below it, in a bar at the top. */
const DESKTOP_WIDTH = 1024;
/** Height of the bar at the top. What has scrolled behind it counts as off the screen. */
const TOP_BAR = 61;
/** The button at the bottom right: its size and its distance from both edges. */
const CORNER = { size: 56, gap: 24 };

const createPostButton = (page: Page) => page.getByRole('button', { name: 'Create post' });

/** Shares two posts and opens the comments of the lower one, with a comment typed in. */
async function writeComment(page: Page, comment: string) {
  await openDialog(page);
  const captions = [`Lower ${randomUUID()}`, `Upper ${randomUUID()}`];
  for (const [index, caption] of captions.entries()) {
    if (index > 0) await createPostButton(page).click();
    await pickAndCaption(
      page,
      { name: 'sunset.png', mimeType: 'image/png', buffer: tinyPng() },
      caption,
    );
    const dialog = page.getByRole('dialog', { name: 'Create new post' });
    await dialog.getByRole('button', { name: 'Share' }).click();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('article').filter({ hasText: caption })).toBeVisible();
  }
  const post = page.getByRole('article').filter({ hasText: captions[0] });
  await post.getByRole('button', { name: 'Comment', exact: true }).click();
  await post.getByLabel('Add a comment').fill(comment);
  await expect(post.getByRole('button', { name: 'Post', exact: true })).toBeEnabled();
  return post;
}

/** Scrolls the page until the middle of the element is at this height, and returns the middle. */
function scrollMiddleTo(element: Locator, y: number) {
  return element.evaluate((node, target) => {
    const middle = () => {
      const box = node.getBoundingClientRect();
      return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    };
    window.scrollBy(0, middle().y - target);
    return middle();
  }, y);
}

test('on a phone a tap on "Post" in the bottom right corner posts the comment', async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  const comment = `Lovely ${randomUUID()}`;
  const post = await writeComment(page, comment);

  // The middle of the corner where a fixed button would be.
  const corner = CORNER.gap + CORNER.size / 2;
  const button = post.getByRole('button', { name: 'Post', exact: true });
  const middle = await scrollMiddleTo(button, PHONE.height - corner);
  expect(Math.abs(middle.y - (PHONE.height - corner))).toBeLessThan(2);
  expect(Math.abs(middle.x - (PHONE.width - corner))).toBeLessThan(CORNER.size / 2);
  // Not `button.click()`: it scrolls a covered button free by itself, which a finger does not do.
  await page.mouse.click(middle.x, middle.y);

  await expect(post.getByRole('list', { name: 'Comments' })).toContainText(comment);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

for (const width of [PHONE.width, 768]) {
  test(`"Create post" covers no control at any scroll position, ${width} px wide`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: PHONE.height });
    await writeComment(page, 'Lovely');

    // In one go, so that no older posts load and move the page in between.
    const { seen, covered } = await page.evaluate((topBar) => {
      const nameOf = (element: Element) =>
        element.getAttribute('aria-label') ?? element.textContent.trim();
      const createPost = document.querySelector('button[aria-label="Create post"]');
      if (!createPost) throw new Error('There is no "Create post" button');
      const controls = [...document.querySelectorAll('a, button, input, textarea')].filter(
        (control) => control !== createPost,
      );
      const seen = new Set<string>();
      const covered = new Set<string>();
      const end = document.documentElement.scrollHeight - window.innerHeight;
      for (let top = 0; top < end + 8; top += 8) {
        window.scrollTo(0, top);
        for (const control of controls) {
          const box = control.getBoundingClientRect();
          const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
          if (y <= topBar) continue;
          const hit = document.elementFromPoint(x, y);
          if (hit && control.contains(hit)) seen.add(nameOf(control));
          if (hit && createPost.contains(hit)) covered.add(nameOf(control));
        }
      }
      return { seen: [...seen], covered: [...covered] };
    }, TOP_BAR);

    expect(covered).toEqual([]);
    expect(seen).toEqual(expect.arrayContaining(['Post', 'Save', 'Sign out']));
  });
}

test('on a phone "Create post" is in reach at the end of the page', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await writeComment(page, 'Lovely');
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(PHONE.height);

  const button = createPostButton(page);
  await expect(button).toBeInViewport({ ratio: 1 });
  const box = await button.boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(44);
  expect(box?.height).toBeGreaterThanOrEqual(44);

  await button.click();
  await expect(page.getByRole('dialog', { name: 'Create new post' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(button).toBeFocused();
});

test('on a phone a control behind the top bar comes out when it gets the focus', async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await writeComment(page, 'Lovely');
  // The upper post: the page is long enough to scroll it behind the bar.
  const post = page.getByRole('article').first();
  const save = post.getByRole('button', { name: 'Save' });
  // The link after "Save": the author's name in front of the caption.
  await post
    .getByRole('link')
    .last()
    .evaluate((link: HTMLElement) => link.focus({ preventScroll: true }));
  const middle = await scrollMiddleTo(save, TOP_BAR / 2);
  expect(Math.abs(middle.y - TOP_BAR / 2)).toBeLessThan(2);

  await page.keyboard.press('Shift+Tab');

  await expect(save).toBeFocused();
  await expect
    .poll(() => save.evaluate((button) => button.getBoundingClientRect().top))
    .toBeGreaterThanOrEqual(TOP_BAR);
});

test('"Create post" moves from the top bar to the bottom right corner on a desktop', async ({
  page,
}) => {
  const height = 768;
  await page.setViewportSize({ width: DESKTOP_WIDTH - 1, height });
  await writeComment(page, 'Lovely');
  const button = createPostButton(page);
  const box = await button.boundingBox();
  expect((box?.y ?? Infinity) + (box?.height ?? 0)).toBeLessThan(TOP_BAR);

  await page.setViewportSize({ width: DESKTOP_WIDTH, height });
  const corner = {
    x: DESKTOP_WIDTH - CORNER.gap - CORNER.size,
    y: height - CORNER.gap - CORNER.size,
    width: CORNER.size,
    height: CORNER.size,
  };
  await expect.poll(() => button.boundingBox()).toEqual(corner);
  await page.evaluate(() => window.scrollBy(0, 400));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  expect(await button.boundingBox()).toEqual(corner);
});
