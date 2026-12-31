// Code inside evaluate() runs in the browser, so this file needs the DOM types.
/// <reference lib="dom" />

import {
  expect,
  type APIRequestContext,
  type APIResponse,
  type Locator,
  type Page,
} from '@playwright/test';

import { WEB_URL } from '../../support/urls.ts';
import { listIn } from './api.ts';
import {
  canvasImage,
  choosePhoto,
  openCreatePost,
  photo,
  postDialog,
  shareButton,
  uniqueTag,
  type TestFile,
} from './posts.ts';
import { editButton, editControls, settingsButton } from './profiles.ts';
import { uploadFile } from './stories.ts';

// Helpers for Motion, as a user sees it in the "Create new post" dialog and on a post, and as a
// developer sees it in the API (Epic B). Locators use only roles, labels and text. The one exception
// is the video itself: HTML gives it no role, so the helpers look for `video` inside a post or dialog.
//
// epic-b.md leaves the names in the API to this spec. Those of the loops are the contracts of T-B.2
// (`@repo/trpc/schemas`). New here, and fixed by these tests:
// - `animations.consent` takes the consent: `{ version, isAdult }`;
// - `animations.withdrawConsent` takes the consent back. It needs no input (T-B.8);
// - `posts.create` takes `{ animationId, caption }` and shares a loop as a post;
// - `posts.reportPost` takes `{ postId, reason }` (T-B.8).

// --- The API --------------------------------------------------------------------------------

export const FAL_PRESETS = ['subtle_motion', 'water_and_sky', 'custom_prompt'] as const;
export const FREE_PRESETS = ['slow_zoom', 'parallax'] as const;
export type Preset = (typeof FAL_PRESETS)[number] | (typeof FREE_PRESETS)[number];

type Status = 'queued' | 'processing' | 'succeeded' | 'failed' | 'canceled';

export interface ApiLoop {
  id: string;
  status: Status;
  files: { video: string; gif: string; poster: string } | null;
  expiresAt: string | null;
}

/** How long a loop of the fake provider may take: `test:slow`, the queue and the files. */
export const LOOP_READY = { timeout: 40_000 };

const send = (
  request: APIRequestContext,
  procedure: string,
  data: Record<string, unknown>,
): Promise<APIResponse> =>
  request.post(`/api/trpc/${procedure}`, { data, headers: { Origin: WEB_URL } });

/** Asks for a loop. `data` is the raw request body, so it can be wrong. */
export const sendCreate = (
  request: APIRequestContext,
  data: Record<string, unknown>,
): Promise<APIResponse> => send(request, 'animations.create', data);

export const sendCancel = (request: APIRequestContext, id: string): Promise<APIResponse> =>
  send(request, 'animations.cancel', { id });

export const sendConsent = (
  request: APIRequestContext,
  data: Record<string, unknown>,
): Promise<APIResponse> => send(request, 'animations.consent', data);

export const sendWithdrawal = (
  request: APIRequestContext,
  data: Record<string, unknown> = {},
): Promise<APIResponse> => send(request, 'animations.withdrawConsent', data);

/** Shares a loop as a post. */
export const sendShare = (
  request: APIRequestContext,
  animationId: string,
  caption: string,
): Promise<APIResponse> => send(request, 'posts.create', { animationId, caption });

export const sendReport = (
  request: APIRequestContext,
  data: Record<string, unknown>,
): Promise<APIResponse> => send(request, 'posts.reportPost', data);

export const requestLoop = (request: APIRequestContext, id: string): Promise<APIResponse> =>
  request.get('/api/trpc/animations.get', { params: { input: JSON.stringify({ id }) } });

export const requestLoops = (request: APIRequestContext): Promise<APIResponse> =>
  request.get('/api/trpc/animations.list');

async function loopIn(response: APIResponse): Promise<ApiLoop> {
  expect(response.status(), await response.text()).toBe(200);
  return ((await response.json()) as { result: { data: ApiLoop } }).result.data;
}

export const readLoop = async (request: APIRequestContext, id: string): Promise<ApiLoop> =>
  loopIn(await requestLoop(request, id));

/** The user's own loops, in the order of the answer. */
export async function readLoops(request: APIRequestContext): Promise<ApiLoop[]> {
  const response = await requestLoops(request);
  expect(response.status()).toBe(200);
  const { data } = ((await response.json()) as { result: { data: unknown } }).result;
  return listIn(data, 'loops') as ApiLoop[];
}

/** A JSON error of the request, not of the server. Returns what it says. */
export async function expectRefusal(response: APIResponse, status?: number): Promise<string> {
  const text = await response.text();
  if (status === undefined) {
    expect(response.status(), text).toBeGreaterThanOrEqual(400);
    expect(response.status(), text).toBeLessThan(500);
    expect(response.status(), text).not.toBe(401);
  } else {
    expect(response.status(), text).toBe(status);
  }
  expect(response.headers()['content-type'] ?? '').toContain('application/json');
  const { error } = JSON.parse(text) as { error: { message: string } };
  expect(error.message).toMatch(/\w/);
  return error.message;
}

/**
 * This user agrees that photos go to the companies of the fal styles. Which version of the text is
 * the current one does not matter to most scenarios, so this finds it. Returns that version.
 */
export async function agree(request: APIRequestContext): Promise<number> {
  let answer = '';
  for (let version = 1; version <= 20; version += 1) {
    const response = await sendConsent(request, { version, isAdult: true });
    if (response.ok()) return version;
    answer = `${response.status()} ${await response.text()}`;
  }
  throw new Error(`no version of the consent is accepted: ${answer}`);
}

/** A style, and the text of "Custom prompt". A word like `test:slow` tells the fakes what to do. */
export interface LoopRequest {
  preset: Preset;
  prompt?: string;
}

export const custom = (prompt: string): LoopRequest => ({ preset: 'custom_prompt', prompt });
/** What a request for this style needs: only "Custom prompt" takes a text. */
export const withStyle = (preset: Preset): LoopRequest =>
  preset === 'custom_prompt' ? custom('The leaves move in the wind') : { preset };

/** Asks for a loop that has to start, and returns its id. */
export async function startLoop(
  request: APIRequestContext,
  image: string,
  loop: LoopRequest,
): Promise<string> {
  return (await loopIn(await sendCreate(request, { image, ...loop }))).id;
}

/** Waits until a loop has reached this status, and stops early when it can no longer get there. */
export async function expectStatus(
  request: APIRequestContext,
  id: string,
  status: Status,
  { timeout } = LOOP_READY,
): Promise<void> {
  let current: Status = 'queued';
  await expect
    .poll(
      async () => {
        current = (await readLoop(request, id)).status;
        return current === status || ['succeeded', 'failed', 'canceled'].includes(current);
      },
      { message: `the loop is ${status}`, timeout },
    )
    .toBe(true);
  expect(current).toBe(status);
}

/** Makes a loop through the API and waits until it is ready. Returns its id. */
export async function makeLoop(
  request: APIRequestContext,
  image: string,
  loop: LoopRequest = { preset: 'slow_zoom' },
): Promise<string> {
  const id = await startLoop(request, image, loop);
  await expectStatus(request, id, 'succeeded');
  return id;
}

export async function shareLoop(
  request: APIRequestContext,
  id: string,
  caption = `Loop ${uniqueTag()}`,
): Promise<string> {
  const response = await sendShare(request, id, caption);
  expect(response.status(), await response.text()).toBe(200);
  return caption;
}

/** This page's user makes a loop and shares it, through the API. Returns the caption. */
export async function newAnimatedPost(
  page: Page,
  { file, loop }: { file?: TestFile; loop?: LoopRequest } = {},
): Promise<string> {
  const image = await uploadFile(page.request, file ?? (await photo(page)));
  return shareLoop(page.request, await makeLoop(page.request, image, loop));
}

/**
 * The one photo that the fake safety check refuses: 64 × 64 pixels, all of them #ff00ff. The upload
 * encodes a photo again, so the fake has to look at the colour, not at the bytes of the file.
 */
export async function refusedPhoto(page: Page): Promise<TestFile> {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no 2d canvas');
    context.fillStyle = '#ff00ff';
    context.fillRect(0, 0, 64, 64);
    return canvas.toDataURL('image/png').split(',')[1] ?? '';
  });
  return { name: 'refused.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') };
}

/** A photo of this size. */
export const photoOf = async (page: Page, width: number, height: number): Promise<TestFile> => ({
  name: `photo-${width}x${height}.png`,
  mimeType: 'image/png',
  buffer: await canvasImage(page, { width, height }),
});

// --- The Motion step ------------------------------------------------------------------------

export const STYLES = [
  'Subtle motion',
  'Slow zoom',
  'Parallax',
  'Water and sky',
  'Custom prompt',
] as const;
export type Style = (typeof STYLES)[number];
export const FAL_STYLES = ['Subtle motion', 'Water and sky', 'Custom prompt'] as const;
export const FREE_STYLES = ['Slow zoom', 'Parallax'] as const;

const button = (scope: Locator, name: string): Locator =>
  scope.getByRole('button', { name, exact: true });

export const animateButton = (dialog: Locator): Locator => button(dialog, 'Animate');
export const createLoopButton = (dialog: Locator): Locator => button(dialog, 'Create loop');
export const withoutMotionButton = (dialog: Locator): Locator =>
  button(dialog, 'Use photo without motion');
export const cancelLoopButton = (dialog: Locator): Locator => button(dialog, 'Cancel');
export const discardButton = (dialog: Locator): Locator => button(dialog, 'Discard');
export const newPhotoButton = (dialog: Locator): Locator => button(dialog, 'New photo');
export const showLoopButton = (dialog: Locator): Locator => button(dialog, 'Show loop');
export const tryAgainButton = (dialog: Locator): Locator => button(dialog, 'Try again');

export const captionField = (dialog: Locator): Locator => dialog.getByLabel('Caption');
export const promptField = (dialog: Locator): Locator =>
  dialog.getByRole('textbox', { name: /^prompt\b/i });

export const styleOption = (dialog: Locator, style: Style): Locator =>
  dialog
    .getByRole('radiogroup', { name: /^style\b/i })
    .getByRole('radio', { name: new RegExp(`^${style}\\b`, 'i') });

/** What the app says while a loop is being made. */
export const MAKING = /being (made|created)|\b(making|creating)\b/i;
/** The limit of today, not the one for many attempts in a short time. */
export const DAY_LIMIT = /\b(limit|no loops left)\b/i;

/** An error message with text in it, wherever on the page it is announced. */
export const errorMessage = (page: Page): Locator =>
  page.getByRole('alert').filter({ hasText: /\S/ }).first();

/** Opens the "Create new post" dialog with a new photo and a caption in it. */
export async function startPost(
  page: Page,
  { caption = `Caption ${uniqueTag()}`, file }: { caption?: string; file?: TestFile } = {},
): Promise<{ dialog: Locator; caption: string }> {
  const dialog = await openCreatePost(page);
  await fillPost(page, dialog, caption, file);
  return { dialog, caption };
}

/** Puts a photo and a caption into the empty form. */
export async function fillPost(
  page: Page,
  dialog: Locator,
  caption: string,
  file?: TestFile,
): Promise<void> {
  await choosePhoto(page, dialog, file ?? (await photo(page)));
  await captionField(dialog).fill(caption);
}

export async function openMotionStep(dialog: Locator): Promise<void> {
  await animateButton(dialog).click();
  await expect(styleOption(dialog, 'Slow zoom')).toBeVisible();
}

export async function chooseStyle(dialog: Locator, style: Style, prompt?: string): Promise<void> {
  await styleOption(dialog, style).click();
  await expect(styleOption(dialog, style)).toBeChecked();
  if (prompt !== undefined) await promptField(dialog).fill(prompt);
}

/** From the photo to a click on "Create loop", without waiting for the loop. */
export async function askForLoop(dialog: Locator, style: Style, prompt?: string): Promise<void> {
  await openMotionStep(dialog);
  await chooseStyle(dialog, style, prompt);
  await createLoopButton(dialog).click();
}

/** Waits until the dialog says how many loops are left today: "2 left", "2 of 3 loops left". */
export async function expectLoopsLeft(dialog: Locator, count: number): Promise<void> {
  const number = count === 0 ? '(?:0|no)' : String(count);
  const text = new RegExp(
    `(?<!\\bof )\\b${number}\\b[^.]*\\bleft\\b|\\bleft\\b[^.]*(?<!\\bof )\\b${number}\\b`,
    'i',
  );
  await expect(dialog.getByText(text).first()).toBeVisible();
}

/** Waits until the dialog, or a live region of the page, says that the loop is being made. */
export async function expectMaking(page: Page): Promise<void> {
  await expect(page.getByRole('status').filter({ hasText: MAKING }).first()).toBeAttached();
  await expect(cancelLoopButton(postDialog(page))).toBeVisible();
}

/** Waits for the finished loop, with everything that belongs to its preview. */
export async function expectPreview(dialog: Locator): Promise<void> {
  await expect(discardButton(dialog)).toBeVisible(LOOP_READY);
  await expect(aiLabel(dialog)).toBeVisible();
  await expect(captionField(dialog)).toBeVisible();
  await expect(cancelLoopButton(dialog)).toHaveCount(0);
}

/** Shares what is in the dialog and waits until it closes. */
export async function shareFrom(dialog: Locator, caption?: string): Promise<void> {
  if (caption !== undefined) await captionField(dialog).fill(caption);
  await shareButton(dialog).click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });
}

/** Closes the "Create new post" dialog as a user does with the keyboard. */
export async function leaveDialog(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(postDialog(page)).toBeHidden();
}

/** The question before a loop is discarded. */
export const discardQuestion = (page: Page): Locator =>
  page
    .getByRole('alertdialog', { name: /discard/i })
    .or(page.getByRole('dialog', { name: /discard/i }));

/** Discards the finished loop and says yes. */
export async function discardLoop(page: Page, dialog: Locator): Promise<void> {
  await discardButton(dialog).click();
  await discardQuestion(page)
    .getByRole('button', { name: /^(yes|discard)\b/i })
    .click();
  await expect(discardQuestion(page)).toBeHidden();
  await expect(createLoopButton(dialog)).toBeVisible();
}

// --- The consent ----------------------------------------------------------------------------

export const consentDialog = (page: Page): Locator =>
  page
    .getByRole('dialog')
    .or(page.getByRole('alertdialog'))
    .filter({ has: page.getByRole('checkbox', { name: /18 or older/i }) })
    .last();

export const adultCheckbox = (consent: Locator): Locator =>
  consent.getByRole('checkbox', { name: /18 or older/i });
export const agreeButton = (consent: Locator): Locator => button(consent, 'Agree');
export const notNowButton = (consent: Locator): Locator => button(consent, 'Not now');

/** The line that belongs to "Agree". */
export const RIGHTS = 'I have the right to use the photos I animate, and the people in them agree.';

/** The part "Motion" in the settings of the user's own profile. */
export const motionPart = (page: Page): Locator =>
  page
    .getByRole('region', { name: 'Motion', exact: true })
    .or(page.getByRole('group', { name: 'Motion', exact: true }))
    .or(page.getByRole('dialog', { name: 'Motion', exact: true }))
    .last();

/** Opens it, on the user's own profile page. The settings may be a menu, a dialog or "Edit profile". */
export async function openMotionPart(page: Page): Promise<Locator> {
  await expect(editControls(page).first()).toBeVisible();
  const hasSettings = (await settingsButton(page).count()) > 0;
  await (hasSettings ? settingsButton(page) : editButton(page)).click();
  const part = motionPart(page);
  const entry = page
    .getByRole('menuitem', { name: 'Motion', exact: true })
    .or(page.getByRole('tab', { name: 'Motion', exact: true }));
  await expect(part.or(entry).first()).toBeVisible();
  if (!(await part.isVisible())) await entry.click();
  await expect(part).toBeVisible();
  return part;
}

export const takeBackButton = (part: Locator): Locator => button(part, 'Take back consent');

/** The question before the consent is taken back. */
export const takeBackQuestion = (page: Page): Locator =>
  page
    .getByRole('alertdialog', { name: /take back/i })
    .or(page.getByRole('dialog', { name: /take back/i }));

export const confirmTakeBack = (page: Page): Locator =>
  takeBackQuestion(page).getByRole('button', { name: /^(yes|take back)\b/i });

// --- A post with a loop ---------------------------------------------------------------------

export const aiLabel = (scope: Locator): Locator =>
  scope.getByText(/^\s*ai[- ]generated\s*$/i).first();
export const playButton = (scope: Locator): Locator => button(scope, 'Play loop');
export const pauseLoopButton = (scope: Locator): Locator => button(scope, 'Pause loop');
export const gifButton = (scope: Locator): Locator =>
  button(scope, 'Download GIF').or(scope.getByRole('link', { name: 'Download GIF', exact: true }));
export const reportButton = (scope: Locator): Locator => button(scope, 'Report');

export interface VideoState {
  isPaused: boolean;
  isSilent: boolean;
  isFullscreen: boolean;
  time: number;
  duration: number;
  width: number;
  height: number;
  /** Whether the drawn picture has the shape of the video, or is cut, but never stretched. */
  isStretched: boolean;
  source: string;
}

/** The videos in a post, a dialog or a page, as they are at this moment. */
export const videosIn = (scope: Locator): Promise<VideoState[]> =>
  scope.evaluate((element) =>
    [...element.querySelectorAll('video')].map((video) => {
      const box = video.getBoundingClientRect();
      const difference = box.width / box.height / (video.videoWidth / video.videoHeight);
      return {
        isPaused: video.paused,
        isSilent: video.muted || video.volume === 0,
        isFullscreen: document.fullscreenElement !== null,
        time: video.currentTime,
        duration: video.duration,
        width: video.videoWidth,
        height: video.videoHeight,
        isStretched:
          getComputedStyle(video).objectFit === 'fill' && Math.abs(difference - 1) > 0.05,
        source: video.currentSrc,
      };
    }),
  );

export async function videoIn(scope: Locator): Promise<VideoState> {
  await expect
    .poll(async () => (await videosIn(scope))[0]?.width ?? 0, 'there is a video that has loaded')
    .toBeGreaterThan(0);
  const [video] = await videosIn(scope);
  if (!video) throw new Error('the video is gone');
  return video;
}

/** Whether a picture of the video changes within a third of a second. */
async function moves(scope: Locator): Promise<boolean> {
  const before = await videosIn(scope);
  await scope.page().waitForTimeout(300);
  const after = await videosIn(scope);
  return after.some((video, index) => !video.isPaused && video.time !== before[index]?.time);
}

/** Waits until the loop plays: silent, and in its place in the page. */
export async function expectPlaying(scope: Locator): Promise<void> {
  await expect(pauseLoopButton(scope)).toBeVisible();
  await expect.poll(() => moves(scope), 'the loop plays').toBe(true);
  const video = await videoIn(scope);
  expect(video.isSilent, 'without sound').toBe(true);
  expect(video.isFullscreen, 'not in full screen').toBe(false);
}

/** Waits until no video in this part of the page plays. */
export const expectNothingPlays = (scope: Locator): Promise<void> =>
  expect
    .poll(async () => (await videosIn(scope)).every(({ isPaused }) => isPaused), 'nothing plays')
    .toBe(true);

/** Waits until the loop stands still and can be started, and checks that it stays like that. */
export async function expectStill(scope: Locator): Promise<void> {
  await expect(playButton(scope)).toBeVisible();
  await expect(pauseLoopButton(scope)).toHaveCount(0);
  await expectNothingPlays(scope);
  expect(await moves(scope), 'the picture stands still').toBe(false);
}

/** The loop starts again at its end by itself. */
export async function expectRepeats(scope: Locator): Promise<void> {
  let last = (await videoIn(scope)).time;
  await expect
    .poll(
      async () => {
        const { time } = await videoIn(scope);
        const hasStartedAgain = time < last;
        last = time;
        return hasStartedAgain;
      },
      { message: 'the loop starts again', intervals: [100], timeout: 10_000 },
    )
    .toBe(true);
  await expectPlaying(scope);
}

/** The post shows a still picture that has loaded, and no broken one. */
export async function expectStillPicture(post: Locator): Promise<void> {
  await expect
    .poll(
      () =>
        post.evaluate(async (element) => {
          const loads = (address: string) =>
            new Promise<boolean>((resolve) => {
              const image = new Image();
              image.onload = () => resolve(image.naturalWidth > 0);
              image.onerror = () => resolve(false);
              image.src = address;
            });
          const isLarge = (part: Element) => {
            const { width, height } = part.getBoundingClientRect();
            return width >= element.clientWidth / 2 && height > 50;
          };
          const images = [...element.querySelectorAll('img')];
          if (images.some((image) => image.complete && image.naturalWidth === 0)) return 'broken';
          if (images.some((image) => isLarge(image) && image.complete)) return 'shown';
          for (const video of element.querySelectorAll('video')) {
            if (isLarge(video) && video.poster && (await loads(video.poster))) return 'shown';
          }
          return 'empty';
        }),
      'the still picture of the loop',
    )
    .toBe('shown');
}

/** Everything that a post with a loop has, and an ordinary one does not. */
export async function expectAnimated(post: Locator): Promise<void> {
  await expect(aiLabel(post)).toBeVisible();
  await expect(gifButton(post)).toBeVisible();
  await expect(playButton(post).or(pauseLoopButton(post))).toBeVisible();
}

export async function expectOrdinary(post: Locator): Promise<void> {
  await expect(post).toBeVisible();
  await expect(aiLabel(post)).toHaveCount(0);
  await expect(gifButton(post)).toHaveCount(0);
  await expect(playButton(post).or(pauseLoopButton(post))).toHaveCount(0);
}
