import { randomUUID } from 'node:crypto';
import { deflateSync, crc32 } from 'node:zlib';

import { expect, test, type Page } from '@playwright/test';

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
