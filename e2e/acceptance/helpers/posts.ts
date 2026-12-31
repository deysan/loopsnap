// Code inside page.evaluate() runs in the browser, so this file needs the DOM types.
/// <reference lib="dom" />

import { randomUUID } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';

import {
  expect,
  type APIRequestContext,
  type APIResponse,
  type Locator,
  type Page,
} from '@playwright/test';

import { PASSWORD, freshEmail } from '../../support/auth.ts';
import { WEB_URL } from '../../support/urls.ts';
import { ADULT } from './sign-up.ts';

// Helpers shared by the acceptance specs from Epic 6 on: test images, sign-up with a chosen name,
// and the create-post flow as a user sees it. Locators use only roles, labels and text.

export interface TestFile {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

/** A short random tag, so captions and names are unique to one test run. */
export function uniqueTag(): string {
  return randomUUID().slice(0, 8);
}

/**
 * Signs up a fresh user with the given name in this page's browser context (sign-up also signs
 * in). The Origin header is the web app's, as a browser on the web app would send it.
 */
export async function signUpAs(
  page: Page,
  name = `Ada ${uniqueTag()}`,
): Promise<{ name: string; email: string }> {
  const email = freshEmail();
  const response = await page.request.post('/api/auth/sign-up/email', {
    data: { name, email, password: PASSWORD, ...ADULT },
    headers: { Origin: WEB_URL },
  });
  expect(response.ok()).toBe(true);
  return { name, email };
}

interface CanvasImageOptions {
  type?: 'image/png' | 'image/jpeg' | 'image/webp';
  width?: number;
  height?: number;
  /** Random pixels, which do not compress: used to build a file over the size limit. */
  noise?: boolean;
}

/** A real image drawn on a canvas in the browser and encoded by it (PNG, JPEG or WebP). */
export async function canvasImage(page: Page, options: CanvasImageOptions = {}): Promise<Buffer> {
  const { type = 'image/png', width = 96, height = 64, noise = false } = options;
  const dataUrl = await page.evaluate(
    ({ type, width, height, noise }) => {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('no 2d canvas');
      if (noise) {
        const image = context.createImageData(width, height);
        const chunk = 65_536;
        for (let offset = 0; offset < image.data.length; offset += chunk) {
          crypto.getRandomValues(image.data.subarray(offset, offset + chunk));
        }
        for (let index = 3; index < image.data.length; index += 4) image.data[index] = 255;
        context.putImageData(image, 0, 0);
      } else {
        const gradient = context.createLinearGradient(0, 0, width, height);
        gradient.addColorStop(0, `hsl(${Math.floor(Math.random() * 360)} 80% 50%)`);
        gradient.addColorStop(1, `hsl(${Math.floor(Math.random() * 360)} 80% 50%)`);
        context.fillStyle = gradient;
        context.fillRect(0, 0, width, height);
      }
      return canvas.toDataURL(type, 0.9);
    },
    { type, width, height, noise },
  );
  return Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
}

/** A small PNG photo ready for a file chooser or an upload. */
export async function photo(page: Page, name = `photo-${uniqueTag()}.png`): Promise<TestFile> {
  return { name, mimeType: 'image/png', buffer: await canvasImage(page) };
}

/** A 1 × 1 GIF. */
export const TINY_GIF = Buffer.from(
  'R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw==',
  'base64',
);

/** The bytes that open an EXIF block in a JPEG. */
export const EXIF_HEADER = Buffer.from('Exif\0\0', 'latin1');

/**
 * An EXIF block (JPEG APP1 segment) that holds a GPS position, 51°30'0" N: the kind of location
 * data a phone writes into every photo.
 */
function gpsExifSegment(): Buffer {
  const tiff = Buffer.alloc(80);
  tiff.write('MM', 0, 'latin1');
  tiff.writeUInt16BE(42, 2);
  tiff.writeUInt32BE(8, 4);
  // IFD0: one entry, the pointer to the GPS IFD at offset 26.
  tiff.writeUInt16BE(1, 8);
  tiff.writeUInt16BE(0x8825, 10);
  tiff.writeUInt16BE(4, 12);
  tiff.writeUInt32BE(1, 14);
  tiff.writeUInt32BE(26, 18);
  tiff.writeUInt32BE(0, 22);
  // GPS IFD: latitude reference "N" and latitude 51/1, 30/1, 0/1 stored at offset 56.
  tiff.writeUInt16BE(2, 26);
  tiff.writeUInt16BE(0x0001, 28);
  tiff.writeUInt16BE(2, 30);
  tiff.writeUInt32BE(2, 32);
  tiff.write('N\0', 36, 'latin1');
  tiff.writeUInt16BE(0x0002, 40);
  tiff.writeUInt16BE(5, 42);
  tiff.writeUInt32BE(3, 44);
  tiff.writeUInt32BE(56, 48);
  tiff.writeUInt32BE(0, 52);
  [51, 1, 30, 1, 0, 1].forEach((value, index) => tiff.writeUInt32BE(value, 56 + index * 4));
  const payload = Buffer.concat([EXIF_HEADER, tiff]);
  const header = Buffer.alloc(4);
  header.writeUInt16BE(0xffe1, 0);
  header.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([header, payload]);
}

/** A real JPEG photo with a GPS position in its EXIF data. */
export async function jpegWithLocation(page: Page): Promise<TestFile> {
  const jpeg = await canvasImage(page, { type: 'image/jpeg', width: 120, height: 80 });
  // Put the EXIF block after the JFIF segment (FFD8 FFE0 <length> …), where cameras put it.
  const afterJfif = jpeg[3] === 0xe0 ? 4 + jpeg.readUInt16BE(4) : 2;
  const buffer = Buffer.concat([
    jpeg.subarray(0, afterJfif),
    gpsExifSegment(),
    jpeg.subarray(afterJfif),
  ]);
  return { name: `trip-${uniqueTag()}.jpg`, mimeType: 'image/jpeg', buffer };
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([length, body, crc]);
}

/**
 * A small PNG file that claims to be 30 000 × 30 000 pixels (a "decompression bomb": decoding it
 * in full would need gigabytes of memory). Only its first rows are present.
 */
export function hugeDimensionsPng(): Buffer {
  const size = 30_000;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.writeUInt8(8, 8); // bit depth
  header.writeUInt8(0, 9); // greyscale
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(Buffer.alloc((size + 1) * 4))),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Sends a file to the image upload endpoint as a browser form would, under the field `image`. */
export async function uploadImage(
  request: APIRequestContext,
  file: TestFile | null,
): Promise<APIResponse> {
  return request.post('/api/upload/image', {
    headers: { Origin: WEB_URL },
    multipart: file ? { image: file } : { caption: 'no file attached' },
  });
}

// --- The create-post flow -------------------------------------------------------------------

export const posts = (page: Page): Locator => page.getByRole('main').getByRole('article');

export const createPostButton = (page: Page): Locator =>
  page.getByRole('button', { name: /^(create (a |new )?post|new post)$/i });

export const postDialog = (page: Page): Locator =>
  page.getByRole('dialog', { name: /create (a )?(new )?post/i });

export const shareButton = (dialog: Locator): Locator =>
  dialog.getByRole('button', { name: 'Share', exact: true });

export const selectPhotoButton = (dialog: Locator): Locator =>
  dialog.getByRole('button', { name: /select from (your )?computer/i });

export const removePhotoButton = (dialog: Locator): Locator =>
  dialog.getByRole('button', { name: /remove|clear|discard/i });

/** The post in the feed whose caption contains this text. */
export const postWithCaption = (page: Page, caption: string): Locator =>
  posts(page).filter({ hasText: caption });

export async function openCreatePost(page: Page): Promise<Locator> {
  await createPostButton(page).click();
  const dialog = postDialog(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Picks a file through the dialog's file chooser, as a user would. */
export async function choosePhoto(page: Page, dialog: Locator, file: TestFile): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await selectPhotoButton(dialog).click();
  await (await chooser).setFiles(file);
}

/** Drops a file onto the dialog's drop area, as a drag and drop from the desktop would. */
export async function dropPhoto(page: Page, dialog: Locator, file: TestFile): Promise<void> {
  const dataTransfer = await page.evaluateHandle(
    ({ base64, name, mimeType }) => {
      const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
      const transfer = new DataTransfer();
      transfer.items.add(new File([bytes], name, { type: mimeType }));
      return transfer;
    },
    { base64: file.buffer.toString('base64'), name: file.name, mimeType: file.mimeType },
  );
  const target = dialog.getByText(/drag/i).first();
  for (const type of ['dragenter', 'dragover', 'drop']) {
    await target.dispatchEvent(type, { dataTransfer });
  }
}

/** Creates a post through the dialog and waits until it shows in the feed. */
export async function createPost(
  page: Page,
  { caption = `Caption ${uniqueTag()}`, file }: { caption?: string; file?: TestFile } = {},
): Promise<{ caption: string }> {
  const dialog = await openCreatePost(page);
  await choosePhoto(page, dialog, file ?? (await photo(page)));
  await dialog.getByLabel('Caption').fill(caption);
  await shareButton(dialog).click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });
  await expect(postWithCaption(page, caption)).toBeVisible();
  return { caption };
}

/**
 * Makes sure the feed on the open dashboard shows at least `count` posts, creating posts through
 * the dialog when it does not. While the feed is placeholder data (Epic 5) it already has enough,
 * so nothing is created.
 */
export async function ensurePosts(page: Page, count: number): Promise<void> {
  // Either may show first; once both show, `.or()` matches two elements, so take the first.
  await expect(posts(page).first().or(createPostButton(page)).first()).toBeVisible();
  await waitForFeed(page);
  for (let existing = await posts(page).count(); existing < count; existing += 1) {
    await createPost(page);
  }
  await expect.poll(() => posts(page).count()).toBeGreaterThanOrEqual(count);
}

/**
 * Waits until the feed on the open dashboard has loaded: no request in flight, and the number of
 * posts unchanged across two looks half a second apart. An empty feed settles too, so this never
 * waits for a post that will not come.
 */
export async function waitForFeed(page: Page): Promise<void> {
  await expect(page.getByRole('main')).toBeVisible();
  await page.waitForLoadState('networkidle');
  let previous = -1;
  await expect
    .poll(
      async () => {
        const current = await posts(page).count();
        const settled = current === previous;
        previous = current;
        return settled;
      },
      { intervals: [500] },
    )
    .toBe(true);
}

/**
 * The stored-image addresses of the first `limit` posts in the feed. Every upload is stored under
 * its own name, so the address identifies a post even when other tests add posts meanwhile.
 */
export async function postPhotoUrls(page: Page, limit = 20): Promise<string[]> {
  const urls: string[] = [];
  for (const post of (await posts(page).all()).slice(0, limit)) {
    urls.push(await postPhotoUrl(post));
  }
  return urls;
}

/**
 * The stored-image address of one post in the feed. Photos further down load only when the reader
 * comes near them, and have no address until then, so this scrolls to the photo first.
 */
export async function postPhotoUrl(post: Locator): Promise<string> {
  const image = await postPhoto(post);
  await image.scrollIntoViewIfNeeded();
  return storedImageUrl(image);
}

/** The biggest picture of a post: its photo. */
export async function postPhoto(post: Locator): Promise<Locator> {
  const images = await post.getByRole('img').all();
  let biggest: Locator | undefined;
  let biggestArea = -1;
  for (const image of images) {
    const box = await image.boundingBox();
    const area = box ? box.width * box.height : 0;
    if (area > biggestArea) {
      biggest = image;
      biggestArea = area;
    }
  }
  expect(biggest, 'the post has a photo').toBeDefined();
  return biggest as Locator;
}

/**
 * The address of the stored image behind a photo in the page. When the web app serves it through
 * its image optimiser (`/_next/image?url=…`), this is the original address in `url`.
 *
 * A picture that has only just appeared has no address yet, which would read as the address of the
 * site. So this waits for one. It takes the first address there is and never waits for a certain
 * one: a wrong picture is still reported as wrong.
 */
export async function storedImageUrl(image: Locator): Promise<string> {
  let source = '';
  await expect
    .poll(
      async () =>
        (source = await image.evaluate((element) => (element as HTMLImageElement).currentSrc)),
      { message: 'the picture has an address', timeout: 15_000 },
    )
    .not.toBe('');
  const url = new URL(source, WEB_URL);
  const original = url.pathname.endsWith('/_next/image') ? url.searchParams.get('url') : null;
  return original ? new URL(original, WEB_URL).toString() : url.toString();
}

/** Waits until a picture has loaded (a real `<img>`) or is shown (any other picture element). */
export async function expectPictureLoaded(image: Locator): Promise<void> {
  await image.scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      image.evaluate((element) => {
        if (!(element instanceof HTMLImageElement)) return true;
        return element.complete && element.naturalWidth > 0;
      }),
    )
    .toBe(true);
}
