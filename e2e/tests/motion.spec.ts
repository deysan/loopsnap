// Code inside evaluate() runs in the browser, so this file needs the DOM types.
/// <reference lib="dom" />

import { randomUUID } from 'node:crypto';

import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page, type Route } from '@playwright/test';

import { registerUser } from '../support/auth.ts';
import { tinyPng } from '../support/photo.ts';
import { WEB_URL } from '../support/urls.ts';

// Motion against the real backend, the worker and the mock provider: from a photo to a loop that plays
// in the feed, a double click on "Create loop", and answers of the server that never arrive.

const CREATE_LOOP = '**/api/trpc/animations.create*';
const CREATE_POST = '**/api/trpc/posts.create*';

/** The mock provider and ffmpeg need some seconds for a loop. */
const LOOP_READY = { timeout: 40_000 };

test.describe.configure({ timeout: 90_000 });

/** A signed-in user with a photo and a caption, at the Motion step. */
async function openMotionStep(page: Page): Promise<{ dialog: Locator; caption: string }> {
  await registerUser(page.request);
  await page.goto('/');
  await page.getByRole('button', { name: 'Create post' }).click();
  const dialog = page.getByRole('dialog', { name: 'Create new post' });
  const caption = await fillForm(page, dialog);
  await dialog.getByRole('button', { name: 'Animate' }).click();
  await expect(dialog.getByRole('button', { name: 'Create loop' })).toBeEnabled();
  return { dialog, caption };
}

/** Chooses a photo and writes a caption, which is returned. */
async function fillForm(page: Page, dialog: Locator): Promise<string> {
  const chooser = page.waitForEvent('filechooser');
  await dialog.getByRole('button', { name: 'Select from computer' }).click();
  await (await chooser).setFiles({ name: 'sunset.png', mimeType: 'image/png', buffer: tinyPng() });
  const caption = `Sunset ${randomUUID()}`;
  await dialog.getByLabel('Caption').fill(caption);
  return caption;
}

const postWith = (page: Page, caption: string): Locator =>
  page.getByRole('main').getByRole('article').filter({ hasText: caption });

interface Loop {
  id: string;
  status: string;
  imageKey: string;
}

/** The loops of the user, the newest first. */
async function loopsOf(page: Page): Promise<Loop[]> {
  const response = await page.request.get('/api/trpc/animations.list');
  const body = (await response.json()) as { result: { data: { items: Loop[] } } };
  return body.result.data.items;
}

const statuses = async (page: Page): Promise<string[]> =>
  (await loopsOf(page)).map(({ status }) => status);

/** A change that this page does not know about, as from another tab. */
async function changeElsewhere(page: Page, procedure: string, data: object): Promise<void> {
  const headers = { Origin: WEB_URL };
  const response = await page.request.post(`/api/trpc/${procedure}`, { data, headers });
  expect(response.status(), await response.text()).toBe(200);
}

/** The request reaches the server, but the page never gets the answer. */
async function loseAnswer(route: Route): Promise<void> {
  await route.fetch();
  await route.abort('connectionreset');
}

test('a photo becomes a loop that plays in the feed', async ({ page }) => {
  const { dialog, caption } = await openMotionStep(page);
  await dialog.getByRole('button', { name: 'Create loop' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Your loop is being made.');
  await expect(dialog.getByRole('status')).toHaveText('Your loop is ready.', LOOP_READY);
  await dialog.getByRole('button', { name: 'Share' }).click();
  await expect(dialog).toBeHidden();

  const post = postWith(page, caption);
  await expect(post.getByText('AI-generated')).toBeVisible();
  await expect(post.getByRole('button', { name: 'Pause loop' })).toBeVisible();
  const time = () =>
    post.locator('video').evaluate((video) => (video as HTMLVideoElement).currentTime);
  await expect.poll(time).toBeGreaterThan(0.2);
});

test('with reduced motion the buttons do not fade in when the loop has started', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  let answer = () => {};
  const isHeld = new Promise<void>((resolve) => (answer = resolve));
  await page.route(CREATE_LOOP, async (route) => {
    await isHeld;
    await route.continue();
  });
  const { dialog } = await openMotionStep(page);
  await dialog.getByRole('button', { name: 'Create loop' }).click();
  const cancel = dialog.getByRole('button', { name: 'Cancel' });
  await expect(cancel).toBeDisabled();
  await dialog.evaluate((element) => {
    element.addEventListener('transitionrun', (event) => {
      const { target, propertyName } = event as TransitionEvent;
      const faded = element.dataset.faded ?? '';
      element.dataset.faded = `${faded}${(target as Element).textContent}: ${propertyName}. `;
    });
  });

  answer();
  await expect(cancel).toBeEnabled();
  // The style is computed with the next frames.
  await page.waitForTimeout(300);
  await expect(dialog).not.toHaveAttribute('data-faded');
});

for (const width of [390, 1280]) {
  test(`a double click makes one loop and does not cancel it, ${width} pixels wide`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    const { dialog } = await openMotionStep(page);
    await dialog.getByRole('button', { name: 'Create loop' }).dblclick();
    await expect(dialog.getByRole('status')).toHaveText('Your loop is ready.', LOOP_READY);
    expect(await statuses(page)).toEqual(['succeeded']);
  });
}

test('a lost answer makes neither a second loop nor a second post', async ({ page }) => {
  const { dialog, caption } = await openMotionStep(page);
  await page.route(CREATE_LOOP, loseAnswer, { times: 1 });
  await dialog.getByRole('button', { name: 'Create loop' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Your loop is ready.', LOOP_READY);
  expect(await statuses(page)).toEqual(['succeeded']);

  await page.route(CREATE_POST, loseAnswer, { times: 1 });
  await dialog.getByRole('button', { name: 'Share' }).click();
  await expect(dialog).toBeHidden();
  await expect(postWith(page, caption)).toHaveCount(1);
});

test('a loop starts although the connection is lost for some seconds', async ({ page }) => {
  const { dialog } = await openMotionStep(page);
  await page.context().setOffline(true);
  await dialog.getByRole('button', { name: 'Create loop' }).click();
  await page.waitForTimeout(3_000);
  await expect(dialog.getByRole('status')).toHaveText('Your loop is being made.');
  await page.context().setOffline(false);
  await expect(dialog.getByRole('status')).toHaveText('Your loop is ready.', LOOP_READY);
  expect(await statuses(page)).toEqual(['succeeded']);
});

test('a browser that starts a video only for a click shows the picture and "Play loop"', async ({
  page,
}) => {
  // Looks at the click itself. `navigator.userActivation` does not work for this: Playwright counts as
  // a user, so it is active from the start.
  await page.addInitScript(() => {
    let isInClick = false;
    window.addEventListener('click', () => (isInClick = true), { capture: true });
    window.addEventListener('click', () => (isInClick = false));
    const play = Reflect.get<HTMLMediaElement, 'play'>(HTMLMediaElement.prototype, 'play');
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      if (isInClick) return play.call(this);
      return Promise.reject(new DOMException('no click', 'NotAllowedError'));
    };
  });
  const { dialog } = await openMotionStep(page);
  await dialog.getByRole('button', { name: 'Create loop' }).click();
  const video = dialog.locator('video');
  await expect(video).toBeVisible(LOOP_READY);
  await expect(video).toHaveAttribute('poster', /^\/api\/uploads\//);
  await page.waitForTimeout(500);
  await expect(dialog.getByRole('button', { name: 'Pause loop' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Play loop' }).click();
  await expect(dialog.getByRole('button', { name: 'Pause loop' })).toBeVisible();
});

test('the question "Drop your other photo?" has no serious accessibility problem', async ({
  page,
}) => {
  const { dialog } = await openMotionStep(page);
  await dialog.getByRole('button', { name: 'Create loop' }).click();
  await dialog.getByRole('button', { name: 'New photo' }).click();
  await fillForm(page, dialog);

  // Now both photos have something to lose, and the open loop belongs to neither of them.
  await expect.poll(() => statuses(page), LOOP_READY).toEqual(['succeeded']);
  const [first] = await loopsOf(page);
  if (!first) throw new Error('the loop is in the list');
  await changeElsewhere(page, 'animations.discard', { id: first.id });
  await changeElsewhere(page, 'animations.create', { image: first.imageKey, preset: 'parallax' });
  await dialog.getByRole('button', { name: 'Animate' }).click();
  // The page may know the new loop already, or learns about it from the refusal.
  const create = dialog.getByRole('button', { name: 'Create loop' });
  const show = dialog.getByRole('button', { name: 'Show loop' });
  await expect(async () => {
    if (!(await show.isVisible())) await create.click({ timeout: 1_000 });
    await expect(show).toBeVisible({ timeout: 2_000 });
  }).toPass();
  await expect(dialog.getByRole('button', { name: 'Show other photo' })).toBeVisible();
  await show.click();
  await expect(page.getByRole('dialog', { name: 'Drop your other photo?' })).toBeVisible();

  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    // Half-faded text has too little contrast. Endless animations, such as a spinner, never end.
    await page.waitForFunction(() =>
      document
        .getAnimations()
        .every((animation) => animation.effect?.getComputedTiming().endTime === Infinity),
    );
    const { violations } = await new AxeBuilder({ page }).analyze();
    const serious = violations.filter(
      ({ impact }) => impact === 'serious' || impact === 'critical',
    );
    expect(
      serious.map(({ id, help }) => `${id}: ${help}`),
      colorScheme,
    ).toEqual([]);
  }
});
