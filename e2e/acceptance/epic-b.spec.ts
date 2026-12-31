// Code inside evaluate() runs in the browser, so this file needs the DOM types.
/// <reference lib="dom" />

import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

import AxeBuilder from '@axe-core/playwright';
import {
  expect,
  type APIRequestContext,
  type APIResponse,
  type Browser,
  type BrowserContextOptions,
  type Download,
  type Locator,
  type Page,
} from '@playwright/test';

import { fillLogin, openLogin } from '../support/auth.ts';
import { expectAnimationsOver } from './helpers/animations.ts';
import { follow, userId } from './helpers/api.ts';
import { signIn } from './helpers/auth-forms.ts';
import { commentButton, hasFocusInside } from './helpers/comments.ts';
import { readPictures } from './helpers/gif.ts';
import { heart, readPost } from './helpers/likes.ts';
import {
  adultCheckbox,
  agree,
  agreeButton,
  animateButton,
  askForLoop,
  cancelLoopButton,
  captionField,
  chooseStyle,
  confirmTakeBack,
  consentDialog,
  createLoopButton,
  custom,
  DAY_LIMIT,
  discardButton,
  discardLoop,
  discardQuestion,
  errorMessage,
  expectAnimated,
  expectLoopsLeft,
  expectMaking,
  expectNothingPlays,
  expectOrdinary,
  expectPlaying,
  expectPreview,
  expectRefusal,
  expectRepeats,
  expectStatus,
  expectStill,
  expectStillPicture,
  FAL_PRESETS,
  FAL_STYLES,
  fillPost,
  FREE_PRESETS,
  FREE_STYLES,
  gifButton,
  leaveDialog,
  LOOP_READY,
  makeLoop,
  MAKING,
  motionPart,
  newAnimatedPost,
  newPhotoButton,
  notNowButton,
  openMotionPart,
  openMotionStep,
  pauseLoopButton,
  photoOf,
  playButton,
  promptField,
  readLoop,
  readLoops,
  refusedPhoto,
  reportButton,
  requestLoop,
  requestLoops,
  RIGHTS,
  sendCancel,
  sendConsent,
  sendCreate,
  sendReport,
  sendShare,
  sendWithdrawal,
  shareFrom,
  shareLoop,
  showLoopButton,
  startLoop,
  startPost,
  styleOption,
  STYLES,
  takeBackButton,
  takeBackQuestion,
  tryAgainButton,
  videoIn,
  withoutMotionButton,
  withStyle,
} from './helpers/motion.ts';
import {
  EXIF_HEADER,
  jpegWithLocation,
  openCreatePost,
  photo,
  posts,
  postWithCaption,
  selectPhotoButton,
  shareButton,
  signUpAs,
  uniqueTag,
  waitForFeed,
} from './helpers/posts.ts';
import {
  closeDialog,
  editControls,
  endSession,
  newPost,
  openPost,
  openProfile,
  tab,
  tile,
} from './helpers/profiles.ts';
import { answeredList, bookmark, expectSaved } from './helpers/saved.ts';
import { BUDGET, BUDGET_FOR_TWO, FAL_SWITCH, SecondApp } from './helpers/second-app.ts';
import { expectUnavailable, uploadFile } from './helpers/stories.ts';
import { test } from './helpers/test.ts';

// Acceptance scenarios of Epic B, one test per scenario in epic-b.md. AB.16, AB.28 and AB.31 are
// developer checks without a test; checked-elsewhere.md says what checks them, and the parts of the
// other scenarios that a browser cannot see. Locators use only roles, labels and text (and `video`,
// see helpers/motion.ts), so these tests do not depend on our markup.
//
// They need the worker, ffmpeg and the fake provider in the servers of the run.

const DESKTOP = { width: 1280, height: 800 };
const MOBILE = { width: 390, height: 844 };
const TRPC = '**/api/trpc/**';
/** An offset that no server has, so a time in the user's own zone cannot be right by chance. */
const TIME_ZONE = 'Asia/Kathmandu';
/** Midnight UTC there, when the limits start again. */
const MIDNIGHT_UTC = /\b0?5:45\b/;

test.use({ viewport: DESKTOP });
// Most tests wait for several loops.
test.describe.configure({ timeout: 120_000 });

interface User {
  page: Page;
  request: APIRequestContext;
  id: string;
  name: string;
  email: string;
}

interface SignUpOptions extends BrowserContextOptions {
  /** Whether the user has agreed that photos go to other companies, as in most scenarios. */
  hasAgreed?: boolean;
}

/** Signs up a user with this first name in the given page. */
async function signUp(page: Page, firstName: string, hasAgreed = true): Promise<User> {
  const user = await signUpAs(page, `${firstName} ${uniqueTag()}`);
  if (hasAgreed) await agree(page.request);
  return { page, request: page.request, id: await userId(page), ...user };
}

/** Another user in a browser of their own. `helpers/test.ts` closes it after the test. */
async function anotherUser(
  browser: Browser,
  firstName: string,
  { hasAgreed, ...options }: SignUpOptions = {},
): Promise<User> {
  const context = await browser.newContext({ viewport: DESKTOP, ...options });
  return signUp(await context.newPage(), firstName, hasAgreed);
}

async function openDashboard(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page).toHaveURL('/');
  await waitForFeed(page);
}

/** Uploads a new photo and returns its stored name. */
const upload = async ({ page, request }: User): Promise<string> =>
  uploadFile(request, await photo(page));

/** The captions in the feed that this user reads, in the order of the answer. */
async function feedCaptions(request: APIRequestContext): Promise<string[]> {
  const feed = await answeredList(await request.get('/api/trpc/posts.findAll'), 'posts');
  return (feed as { caption: string }[]).map(({ caption }) => caption);
}

/** From now on, the server answers every change with an error. */
async function failChanges(page: Page): Promise<void> {
  await page.route(TRPC, (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 500, contentType: 'application/json', body: '{}' })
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

/** The page shows this moment in the time zone of the user, with 12 or 24 hours. */
async function expectTime(scope: Locator, moment: string): Promise<void> {
  const clock = (locale: string) =>
    new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone: TIME_ZONE })
      .format(new Date(moment))
      .replace(/^0|\s*[ap]m$/gi, '');
  await expect(
    scope.getByText(new RegExp(`(?<!\\d)0?(${clock('en-GB')}|${clock('en-US')})(?!\\d)`)).first(),
  ).toBeVisible();
}

/** The style is there, but it says that it cannot be used and does not react. */
async function expectStylesOff(dialog: Locator, styles: readonly (typeof STYLES)[number][]) {
  for (const style of styles) {
    await expect(styleOption(dialog, style)).toBeVisible();
    await expect(styleOption(dialog, style), `${style} is not available`).toBeDisabled();
  }
}

/** Motion, or this style, is switched off: an error that says so, and not a crash of the server. */
async function expectSwitchedOff(response: APIResponse): Promise<void> {
  expect(response.ok()).toBe(false);
  expect(response.status()).not.toBe(500);
  expect(await expectRefusal(response, response.status())).toMatch(/not available/i);
}

/** Goes through the styles with the arrow keys: none of the fal styles gets chosen. */
async function expectArrowsSkipFalStyles(page: Page, dialog: Locator): Promise<void> {
  await chooseStyle(dialog, 'Slow zoom');
  for (let presses = 0; presses < STYLES.length; presses += 1) {
    await page.keyboard.press('ArrowDown');
    for (const style of FAL_STYLES) await expect(styleOption(dialog, style)).not.toBeChecked();
  }
}

/** The user can still use the photo without motion: goes back to it, and the caption is there. */
async function expectPhotoKept(dialog: Locator, caption: string): Promise<void> {
  await withoutMotionButton(dialog).click();
  await expect(captionField(dialog)).toHaveValue(caption);
  await expect(dialog.getByRole('img').first()).toBeVisible();
  await expect(shareButton(dialog)).toBeEnabled();
}

/** Makes a loop with a free style in the open dialog, and shares it. */
async function makeAndShareFree(
  page: Page,
  style: (typeof FREE_STYLES)[number],
  loopsLeft: number,
): Promise<string> {
  const { dialog, caption } = await startPost(page);
  await openMotionStep(dialog);
  await expectLoopsLeft(dialog, loopsLeft);
  await chooseStyle(dialog, style);
  await createLoopButton(dialog).click();
  await expect(consentDialog(page)).toHaveCount(0);
  await expectPreview(dialog);
  await expect(consentDialog(page)).toHaveCount(0);
  await shareFrom(dialog);
  await expectAnimated(postWithCaption(page, caption));
  return caption;
}

test.describe('Epic B making a loop', () => {
  test('AB.1 a user animates a photo with a style and shares it @T-B.7', async ({ page }) => {
    const ada = await signUp(page, 'Ada');
    await openDashboard(page);
    const { dialog, caption } = await startPost(page);
    await openMotionStep(dialog);
    for (const style of STYLES) await expect(styleOption(dialog, style)).toBeVisible();
    await expectLoopsLeft(dialog, 3);

    const loads = countLoads(page);
    await chooseStyle(dialog, 'Slow zoom');
    await createLoopButton(dialog).click();
    await expectMaking(page);
    await expectUnavailable(shareButton(dialog));

    await expectPreview(dialog);
    await expectPlaying(dialog);
    await expect(captionField(dialog)).toHaveValue(caption);
    expect(await feedCaptions(ada.request)).not.toContain(caption);

    await shareFrom(dialog);
    const newest = posts(page).first();
    await expect(newest).toContainText(caption);
    await expectAnimated(newest);
    expect(loads(), 'the page was not loaded again').toBe(0);
    await openDashboard(page);
    await expect(newest).toContainText(caption);
    await expectAnimated(newest);

    await openCreatePost(page);
    await expect(selectPhotoButton(dialog)).toBeVisible();
    await expect(discardButton(dialog)).toHaveCount(0);
    await expect(dialog.getByText(caption)).toHaveCount(0);
  });

  test('AB.2 a user writes their own prompt @T-B.7', async ({ page, browser }) => {
    const ada = await signUp(page, 'Ada');
    const alan = await anotherUser(browser, 'Alan');
    await follow(alan.page, ada.id);
    const sent: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('animations.create')) sent.push(request.postData() ?? '');
    });
    await openDashboard(page);
    const { dialog, caption } = await startPost(page);
    await openMotionStep(dialog);
    for (const style of STYLES.filter((name) => name !== 'Custom prompt')) {
      await chooseStyle(dialog, style);
      await expect(promptField(dialog)).toHaveCount(0);
    }

    await chooseStyle(dialog, 'Custom prompt');
    await expect(promptField(dialog)).toBeVisible();
    await expect(dialog.getByText(/\b200\b/).first()).toBeVisible();

    for (const blank of ['', '   ']) {
      await promptField(dialog).fill(blank);
      if (await createLoopButton(dialog).isEnabled()) {
        await createLoopButton(dialog).click();
        await expect(promptField(dialog)).toHaveAttribute('aria-invalid', 'true');
        await expect(promptField(dialog)).toHaveAccessibleDescription(/\w/);
      }
      await expect(cancelLoopButton(dialog)).toHaveCount(0);
    }
    expect(sent, 'nothing was started').toEqual([]);

    // Typed at the end like a user does, because a field that takes no more only stops typing.
    await promptField(dialog).fill('a'.repeat(200));
    await promptField(dialog).press('End');
    await page.keyboard.type('bcd');
    if ((await promptField(dialog).inputValue()).length > 200) {
      if (await createLoopButton(dialog).isEnabled()) await createLoopButton(dialog).click();
      await expect(dialog.getByText(/too long|at most 200|200 characters/i).first()).toBeVisible();
      await expect(cancelLoopButton(dialog)).toHaveCount(0);
      expect(sent, 'no longer prompt is sent').toEqual([]);
    }

    const prompt = 'The leaves move in the wind';
    await promptField(dialog).fill(prompt);
    await createLoopButton(dialog).click();
    await expectPreview(dialog);
    await shareFrom(dialog);
    await expectAnimated(postWithCaption(page, caption));
    expect(sent).toHaveLength(1);

    await openDashboard(alan.page);
    await expectAnimated(postWithCaption(alan.page, caption));
    expect(await alan.page.content()).not.toContain(prompt);
    const feed = await alan.request.get('/api/trpc/posts.findAll');
    expect(await feed.text()).not.toContain(prompt);
    await openProfile(alan.page, ada.id, ada.name);
    await openPost(alan.page, caption);
    expect(await alan.page.content()).not.toContain(prompt);
  });

  test('AB.3 Motion is a choice, not a duty @T-B.7', async ({ page }) => {
    await signUp(page, 'Ada');
    await openDashboard(page);
    const first = await startPost(page);
    await shareFrom(first.dialog);
    await expectOrdinary(postWithCaption(page, first.caption));

    const { dialog, caption } = await startPost(page);
    await openMotionStep(dialog);
    await expectLoopsLeft(dialog, 3);
    await expectPhotoKept(dialog, caption);
    await shareFrom(dialog);
    await expectOrdinary(postWithCaption(page, caption));

    await startPost(page);
    await openMotionStep(dialog);
    await expectLoopsLeft(dialog, 3);
  });

  test('AB.4 the user sees that the app is working, and can cancel @T-B.7', async ({ page }) => {
    const ada = await signUp(page, 'Ada');
    await openDashboard(page);
    const loads = countLoads(page);
    const { dialog, caption } = await startPost(page);
    await askForLoop(dialog, 'Custom prompt', 'test:slow');
    await expectMaking(page);
    await expect(dialog.getByText(/\bminute\b/i).first()).toBeVisible();
    await expectUnavailable(createLoopButton(dialog));

    await expect.poll(async () => (await readLoops(ada.request)).length).toBe(1);
    const [loop] = await readLoops(ada.request);
    if (!loop) throw new Error('the loop was started');
    await expectStatus(ada.request, loop.id, 'processing');
    await cancelLoopButton(dialog).click();
    await expect(createLoopButton(dialog)).toBeEnabled();
    await expect(styleOption(dialog, 'Custom prompt')).toBeChecked();
    await expect(promptField(dialog)).toHaveValue('test:slow');
    await expectLoopsLeft(dialog, 2);

    // Longer than the loop would have taken.
    await page.waitForTimeout(15_000);
    await expect(discardButton(dialog)).toHaveCount(0);
    expect((await readLoop(ada.request, loop.id)).status).toBe('canceled');
    expect(await feedCaptions(ada.request)).toEqual([]);
    await expectPhotoKept(dialog, caption);
    expect(loads(), 'the page was not loaded again').toBe(0);
  });

  test('AB.5 closing the dialog or the page does not lose the loop @T-B.7', async ({ browser }) => {
    const ada = await anotherUser(browser, 'Ada', { timezoneId: TIME_ZONE });
    const { page } = ada;
    await openDashboard(page);
    const { dialog } = await startPost(page);
    await askForLoop(dialog, 'Custom prompt', 'test:slow');
    await expectMaking(page);
    await leaveDialog(page);
    await page.getByRole('button', { name: 'Toggle theme' }).click();
    expect(await feedCaptions(ada.request)).toEqual([]);

    await openDashboard(page);
    await openCreatePost(page);
    await expectMaking(page);
    await expectPreview(dialog);
    const [loop, ...others] = await readLoops(ada.request);
    expect(others, 'it is the same loop').toEqual([]);
    if (!loop?.expiresAt) throw new Error('the loop is kept until some time');
    const hours = (Date.parse(loop.expiresAt) - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(23.9);
    expect(hours).toBeLessThanOrEqual(24);
    await expect(dialog.getByText(/\b24 hours\b/i).first()).toBeVisible();
    await expectTime(dialog, loop.expiresAt);

    const caption = `Later ${uniqueTag()}`;
    await shareFrom(dialog, caption);
    await expectAnimated(postWithCaption(page, caption));
    await startPost(page);
    await openMotionStep(dialog);
    await expectLoopsLeft(dialog, 2);
  });

  test('AB.6 a user discards a loop @T-B.7', async ({ page }) => {
    const ada = await signUp(page, 'Ada');
    await openDashboard(page);
    const { dialog, caption } = await startPost(page);
    await askForLoop(dialog, 'Slow zoom');
    await expectPreview(dialog);

    await discardButton(dialog).click();
    await expect(discardQuestion(page)).toBeVisible();
    await discardQuestion(page)
      .getByRole('button', { name: /^(no|cancel|keep)\b/i })
      .click();
    await expect(discardQuestion(page)).toBeHidden();
    await expectPreview(dialog);

    await discardLoop(page, dialog);
    await expectLoopsLeft(dialog, 2);
    await expectPhotoKept(dialog, caption);

    await openDashboard(page);
    await openCreatePost(page);
    await expect(selectPhotoButton(dialog)).toBeVisible();
    await expect(discardButton(dialog)).toHaveCount(0);
    expect(await feedCaptions(ada.request)).toEqual([]);
    await fillPost(page, dialog, caption);
    await openMotionStep(dialog);
    await expectLoopsLeft(dialog, 2);
  });

  test('AB.32 an ordinary photo can be shared while a loop is made or waits @T-B.7', async ({
    page,
  }) => {
    const ada = await signUp(page, 'Ada');
    await openDashboard(page);
    const { dialog } = await startPost(page);
    await askForLoop(dialog, 'Custom prompt', 'test:slow');
    await expectMaking(page);
    await leaveDialog(page);

    await openCreatePost(page);
    await newPhotoButton(dialog).click();
    await expect(selectPhotoButton(dialog)).toBeVisible();
    await expect(captionField(dialog)).toHaveValue('');
    await expect(dialog.getByText(MAKING).first()).toBeVisible();
    const first = `First ${uniqueTag()}`;
    await fillPost(page, dialog, first);
    await shareFrom(dialog);
    await expectOrdinary(postWithCaption(page, first));
    const [loop] = await readLoops(ada.request);
    if (!loop) throw new Error('the loop was started');
    expect(['queued', 'processing', 'succeeded']).toContain(loop.status);

    await openCreatePost(page);
    await newPhotoButton(dialog).click();
    await fillPost(page, dialog, 'Not shared');
    await animateButton(dialog).click();
    await expect(dialog.getByText(/\bone loop\b/i).first()).toBeVisible();
    await expect(createLoopButton(dialog)).toBeDisabled();
    await showLoopButton(dialog).click();
    await expect(cancelLoopButton(dialog).or(discardButton(dialog))).toBeVisible();
    await expectPreview(dialog);
    const { expiresAt } = await readLoop(ada.request, loop.id);
    expect(expiresAt).not.toBeNull();

    await newPhotoButton(dialog).click();
    const second = `Second ${uniqueTag()}`;
    await fillPost(page, dialog, second);
    await shareFrom(dialog);
    await expectOrdinary(postWithCaption(page, second));
    await openDashboard(page);
    await openCreatePost(page);
    await expectPreview(dialog);
    expect((await readLoop(ada.request, loop.id)).expiresAt).toBe(expiresAt);

    const third = `Third ${uniqueTag()}`;
    await shareFrom(dialog, third);
    await expectAnimated(postWithCaption(page, third));
    await expectOrdinary(postWithCaption(page, first));
    await expectOrdinary(postWithCaption(page, second));
    expect(await feedCaptions(ada.request)).toEqual([third, second, first]);
    await startPost(page);
    await openMotionStep(dialog);
    await expectLoopsLeft(dialog, 2);
  });
});

test.describe('Epic B consent', () => {
  test('AB.33 the first loop with a fal style needs the consent @T-B.7', async ({ page }) => {
    test.slow(); // Four loops, and two users one after the other.
    const ada = await signUp(page, 'Ada', false);
    await openDashboard(page);
    await makeAndShareFree(page, 'Slow zoom', 3);

    const { dialog, caption } = await startPost(page);
    await askForLoop(dialog, 'Custom prompt', 'The leaves move');
    const consent = consentDialog(page);
    await expect(consent).toBeVisible();
    await expect(consent).toContainText(/\bfal\b/i);
    await expect(consent).toContainText(/\bGoogle\b/);
    await expect(adultCheckbox(consent)).not.toBeChecked();

    for (const leave of [
      () => notNowButton(consent).click(),
      () => page.keyboard.press('Escape'),
    ]) {
      await leave();
      await expect(consent).toHaveCount(0);
      await expect(styleOption(dialog, 'Custom prompt')).toBeChecked();
      await expect(promptField(dialog)).toHaveValue('The leaves move');
      await expectLoopsLeft(dialog, 2);
      await createLoopButton(dialog).click();
      await expect(consent).toBeVisible();
    }
    await notNowButton(consent).click();
    for (const style of FREE_STYLES) {
      await chooseStyle(dialog, style);
      await expect(createLoopButton(dialog)).toBeEnabled();
    }
    await expectPhotoKept(dialog, caption);
    expect(await readLoops(ada.request), 'only the first loop').toHaveLength(1);

    await askForLoop(dialog, 'Custom prompt', 'The leaves move');
    await expect(consent).toBeVisible();
    if (await agreeButton(consent).isEnabled()) {
      await agreeButton(consent).click();
      await expect(adultCheckbox(consent)).toHaveAccessibleDescription(/\w/);
      await expect(consent).toBeVisible();
    }
    await adultCheckbox(consent).click();
    await expect(adultCheckbox(consent)).toBeChecked();
    await failChanges(page);
    await agreeButton(consent).click();
    await expect(errorMessage(page)).toBeVisible();
    expect(await readLoops(ada.request)).toHaveLength(1);
    await stopFailing(page);
    await agreeButton(consent).click();
    await expect(consent).toHaveCount(0);
    await expectPreview(dialog);
    await expect(captionField(dialog)).toHaveValue(caption);
    await shareFrom(dialog);
    await expectAnimated(postWithCaption(page, caption));

    // After signing out and in again, and with that also after the page was loaded again.
    const signOut = page.getByRole('button', { name: 'Sign out' });
    await signOut.click();
    await expect(page).toHaveURL(/\/login$/);
    await openLogin(page);
    await fillLogin(page, ada);
    await signIn(page).click();
    await expect(page).toHaveURL('/');
    await waitForFeed(page);
    await startPost(page);
    await askForLoop(dialog, 'Water and sky');
    await expectPreview(dialog);
    await expect(consent).toHaveCount(0);

    // Alan, in the same browser.
    await leaveDialog(page);
    await signOut.click();
    await expect(page).toHaveURL(/\/login$/);
    const alan = await signUp(page, 'Alan', false);
    await openDashboard(page);
    await startPost(page);
    await askForLoop(dialog, 'Subtle motion');
    await expect(consent).toBeVisible();
    expect(await readLoops(alan.request)).toEqual([]);
  });

  test('AB.34 the API refuses a fal style without consent @T-B.6', async ({
    page,
    browser,
    request,
  }) => {
    const ada = await signUp(page, 'Ada', false);
    const alan = await anotherUser(browser, 'Alan', { hasAgreed: false });
    const image = await upload(ada);
    const refuseFalStyles = async () => {
      for (const preset of FAL_PRESETS) {
        const message = await expectRefusal(
          await sendCreate(ada.request, { image, ...withStyle(preset) }),
        );
        expect(message).toMatch(/consent|agree/i);
      }
    };
    await refuseFalStyles();
    expect(await readLoops(ada.request)).toEqual([]);
    // Two of her three loops: the refused requests did not count.
    for (const preset of FREE_PRESETS) {
      await shareLoop(ada.request, await makeLoop(ada.request, image, { preset }));
    }

    // The current one, so that only the missing confirmation is wrong.
    const version = await agree(
      (await anotherUser(browser, 'Grace', { hasAgreed: false })).request,
    );
    await expectRefusal(await sendConsent(ada.request, { version }));
    await expectRefusal(await sendConsent(ada.request, { version, isAdult: false }));
    // A version of the text that is not the current one.
    await expectRefusal(await sendConsent(ada.request, { version: 999, isAdult: true }));
    await refuseFalStyles();
    await expectRefusal(await sendConsent(request, { version, isAdult: true }), 401);

    const forged = await sendConsent(alan.request, { version, isAdult: true, userId: ada.id });
    if (!forged.ok()) await expectRefusal(forged);
    await refuseFalStyles();

    await agree(ada.request);
    await makeLoop(ada.request, image, custom('The leaves move'));
  });

  test('AB.37 the consent names OpenAI and the rights to the photo @T-B.8', async ({ page }) => {
    const ada = await signUp(page, 'Ada', false);
    // The text of T-B.7, which did not name OpenAI.
    await expectRefusal(await sendConsent(ada.request, { version: 1, isAdult: true }));
    expect(await hasConsent(ada, await upload(ada))).toBe(false);

    await openDashboard(page);
    const { dialog, caption } = await startPost(page);
    await askForLoop(dialog, 'Water and sky');
    const consent = consentDialog(page);
    await expect(consent).toBeVisible();
    for (const company of [/\bfal\b/i, /\bGoogle\b/, /\bOpenAI\b/]) {
      await expect(consent).toContainText(company);
    }
    await expect(consent).toContainText(/\bcheck/i);
    await expect(consent).toContainText(/\bprompt\b/i);
    await expect(consent).toContainText(RIGHTS, { ignoreCase: true });
    await expect(consent.getByRole('checkbox'), 'only the one about the age').toHaveCount(1);
    await expect(adultCheckbox(consent)).not.toBeChecked();
    await expectGood(page, consent);
    await adultCheckbox(consent).click();
    await agreeButton(consent).click();
    await expectPreview(dialog);
    await shareFrom(dialog);
    await expectAnimated(postWithCaption(page, caption));
  });

  test('AB.38 a user takes the consent back @T-B.8', async ({ page, browser }) => {
    test.slow(); // Three loops and several scans.
    const ada = await signUp(page, 'Ada');
    const image = await upload(ada);
    const shared = await newAnimatedPost(page, { loop: custom('The leaves move') });
    const waiting = await startLoop(ada.request, image, custom('test:slow'));

    const alan = await anotherUser(browser, 'Alan');
    await openProfile(alan.page, ada.id, ada.name);
    await expect(editControls(alan.page)).toHaveCount(0);
    await expect(motionPart(alan.page)).toHaveCount(0);

    await openProfile(page, ada.id, ada.name);
    const part = await openMotionPart(page);
    await expectGood(page);
    await takeBackButton(part).click();
    const question = takeBackQuestion(page);
    await expect(question).toBeVisible();
    await expect(question).toContainText(/\bsent\b/i);
    await expect(question).toContainText(/\bcannot\b|\bcan not\b|n['’]t\b|\bnot possible\b/i);
    await expectGood(page, question);
    await question.getByRole('button', { name: /^(no|cancel|keep)\b/i }).click();
    await expect(question).toBeHidden();
    await expect(takeBackButton(part)).toBeVisible();
    expect(await hasConsent(ada, image), 'nothing has changed').toBe(true);

    await takeBackButton(part).click();
    await failChanges(page);
    await confirmTakeBack(page).click();
    await expect(errorMessage(page)).toBeVisible();
    expect(await hasConsent(ada, image), 'nothing has changed').toBe(true);
    await stopFailing(page);
    // The question may still be open, or she asks again.
    if (!(await question.isVisible())) await takeBackButton(part).click();
    await confirmTakeBack(page).click();
    await expect(question).toBeHidden();
    await expect(takeBackButton(part)).toHaveCount(0);
    expect(await hasConsent(ada, image)).toBe(false);
    await openProfile(page, ada.id, ada.name);
    await openMotionPart(page);
    await expect(takeBackButton(part)).toHaveCount(0);

    // The loops that she had are still hers.
    await expectStatus(ada.request, waiting, 'succeeded');
    await openDashboard(page);
    await expectAnimated(postWithCaption(page, shared));
    const dialog = await openCreatePost(page);
    await expectPreview(dialog);
    const second = `Second ${uniqueTag()}`;
    await shareFrom(dialog, second);
    await expectAnimated(postWithCaption(page, second));

    await startPost(page);
    await askForLoop(dialog, 'Custom prompt', 'The leaves move');
    const consent = consentDialog(page);
    await expect(consent).toBeVisible();
    await expect(adultCheckbox(consent)).not.toBeChecked();
    await adultCheckbox(consent).click();
    await agreeButton(consent).click();
    await expectPreview(dialog);
  });

  test('AB.39 the API takes the consent back only for its own user @T-B.8', async ({
    page,
    browser,
    request,
  }) => {
    const ada = await signUp(page, 'Ada');
    const alan = await anotherUser(browser, 'Alan');
    const image = await upload(ada);
    await expectRefusal(await sendWithdrawal(request), 401);
    const forged = await sendWithdrawal(alan.request, { userId: ada.id });
    if (!forged.ok()) await expectRefusal(forged);

    // Only a user with a consent can start this one. It is still being made when she takes it back.
    const id = await startLoop(ada.request, image, custom('test:slow'));
    const answer = await sendWithdrawal(ada.request);
    expect(answer.status(), await answer.text()).toBe(200);
    expect(['queued', 'processing']).toContain((await readLoop(ada.request, id)).status);
    await expectStatus(ada.request, id, 'succeeded');
    await shareLoop(ada.request, id);

    const refuseFalStyles = async () => {
      for (const preset of FAL_PRESETS) {
        const refused = await sendCreate(ada.request, { image, ...withStyle(preset) });
        expect(await expectRefusal(refused)).toMatch(/consent|agree/i);
      }
    };
    await refuseFalStyles();
    // A second time changes nothing.
    expect((await sendWithdrawal(ada.request)).status()).toBeLessThan(500);
    await refuseFalStyles();
    await shareLoop(ada.request, await makeLoop(ada.request, image, { preset: 'slow_zoom' }));

    await agree(ada.request);
    await makeLoop(ada.request, image, custom('The leaves move'));
  });
});

/**
 * Whether this user has agreed, without starting a loop when they have not. A missing consent is told
 * before an open loop, so call it for a user with a consent only while they have an open loop.
 */
async function hasConsent({ request }: User, image: string): Promise<boolean> {
  const message = await expectRefusal(await sendCreate(request, { image, ...custom('A test') }));
  return !/consent|agree/i.test(message);
}

test.describe('Epic B when it does not work', () => {
  test('AB.7 a failed loop says so and can be tried again @T-B.7', async ({ page }) => {
    await signUp(page, 'Ada');
    await openDashboard(page);
    const { dialog, caption } = await startPost(page);
    await askForLoop(dialog, 'Custom prompt', 'test:fail-once');
    await expect(errorMessage(page)).toBeVisible(LOOP_READY);
    await expect(errorMessage(page)).toContainText(/(\bnot\b|n['’]t\b).*\bcount/i);
    await expect(errorMessage(page)).not.toContainText(
      /\b(fal|google|gemini|minimax|mock|provider|undefined|null)\b|test_|_\w+|\b[45]\d\d\b|\bat \S+ \(/i,
    );
    await expect(styleOption(dialog, 'Custom prompt')).toBeChecked();
    await expect(promptField(dialog)).toHaveValue('test:fail-once');

    await tryAgainButton(dialog).focus();
    await page.keyboard.press('Enter');
    await expectPreview(dialog);
    await expect(captionField(dialog)).toHaveValue(caption);
    await shareFrom(dialog);
    await expectAnimated(postWithCaption(page, caption));
    await startPost(page);
    await openMotionStep(dialog);
    await expectLoopsLeft(dialog, 2);
  });

  test('AB.8 after a failure the photo can still be shared @T-B.7', async ({ page }) => {
    const ada = await signUp(page, 'Ada');
    await openDashboard(page);
    const { dialog, caption } = await startPost(page);
    await askForLoop(dialog, 'Custom prompt', 'test:fail');
    await expect(errorMessage(page)).toBeVisible(LOOP_READY);
    await tryAgainButton(dialog).click();
    // The second loop, so that the message is not the one of the first.
    await expect
      .poll(async () => (await readLoops(ada.request)).map(({ status }) => status), LOOP_READY)
      .toEqual(['failed', 'failed']);
    await expect(tryAgainButton(dialog)).toBeVisible();
    await expect(errorMessage(page)).toBeVisible();
    await expectLoopsLeft(dialog, 3);

    await expectPhotoKept(dialog, caption);
    await shareFrom(dialog);
    await expectOrdinary(postWithCaption(page, caption));
  });

  test('AB.9 short faults of the provider are not the problem of the user @T-B.6', async ({
    page,
  }) => {
    const ada = await signUp(page, 'Ada');
    const image = await upload(ada);
    await shareLoop(ada.request, await makeLoop(ada.request, image, custom('test:hiccup')));
    expect(await readLoops(ada.request)).toHaveLength(1);

    const hanging = await startLoop(ada.request, image, custom('test:hang'));
    await expectStatus(ada.request, hanging, 'failed', { timeout: 60_000 });

    // Two more loops: the one with the short fault counted once, and the one that hung did not.
    await shareLoop(ada.request, await makeLoop(ada.request, image));
    await shareLoop(ada.request, await makeLoop(ada.request, image));
    await expectRefusal(await sendCreate(ada.request, { image, preset: 'slow_zoom' }), 429);
  });

  test('AB.10 a lost connection does not lose the loop @T-B.7', async ({ page }) => {
    const ada = await signUp(page, 'Ada');
    await openDashboard(page);
    const loads = countLoads(page);
    const { dialog, caption } = await startPost(page);
    await askForLoop(dialog, 'Custom prompt', 'test:slow');
    await expectMaking(page);
    await page.context().setOffline(true);
    await page.waitForTimeout(4_000);
    await page.context().setOffline(false);
    await expectPreview(dialog);
    expect(loads(), 'the page was not loaded again').toBe(0);
    expect(await readLoops(ada.request)).toHaveLength(1);

    await failChanges(page);
    await shareButton(dialog).click();
    await expect(errorMessage(page)).toBeVisible();
    await expectPreview(dialog);
    await expect(captionField(dialog)).toHaveValue(caption);
    expect(await feedCaptions(ada.request)).toEqual([]);

    await stopFailing(page);
    await shareFrom(dialog);
    await expectAnimated(postWithCaption(page, caption));
    expect(await feedCaptions(ada.request)).toEqual([caption]);
    await startPost(page);
    await openMotionStep(dialog);
    await expectLoopsLeft(dialog, 2);
  });

  test('AB.11 a double click never makes or posts two @T-B.7', async ({ page }) => {
    const ada = await signUp(page, 'Ada');
    await openDashboard(page);
    await page.route(TRPC, async (route) => {
      if (route.request().method() === 'POST') await page.waitForTimeout(1_000);
      await route.fallback();
    });
    const { dialog, caption } = await startPost(page);
    await openMotionStep(dialog);
    await chooseStyle(dialog, 'Slow zoom');
    await createLoopButton(dialog).dblclick();
    await expectPreview(dialog);
    expect(await readLoops(ada.request)).toHaveLength(1);

    await shareButton(dialog).dblclick();
    await expect(dialog).toBeHidden({ timeout: 15_000 });
    await stopFailing(page);
    await openDashboard(page);
    await expect(postWithCaption(page, caption)).toHaveCount(1);
    expect(await feedCaptions(ada.request)).toEqual([caption]);
    await startPost(page);
    await openMotionStep(dialog);
    await expectLoopsLeft(dialog, 2);
  });

  test('AB.35 when fal is down, "Slow zoom" and "Parallax" still work @T-B.7', async ({
    browser,
  }) => {
    test.slow(); // An app of its own, started three times.
    await SecondApp.with({ [FAL_SWITCH]: 'true' }, async (app) => {
      const there = { baseURL: app.url };
      const grace = await anotherUser(browser, 'Grace', there);
      const waiting = await makeLoop(grace.request, await upload(grace), custom('Waves'));
      const bob = await anotherUser(browser, 'Bob', there);
      await openDashboard(bob.page);
      const bobs = await startPost(bob.page);
      await openMotionStep(bobs.dialog);
      await chooseStyle(bobs.dialog, 'Custom prompt', 'The leaves move');

      await app.restart({ [FAL_SWITCH]: 'false' });

      const ada = await anotherUser(browser, 'Ada', { ...there, hasAgreed: false });
      await openDashboard(ada.page);
      const { dialog } = await startPost(ada.page);
      await openMotionStep(dialog);
      await expectStylesOff(dialog, FAL_STYLES);
      await expectArrowsSkipFalStyles(ada.page, dialog);
      await expect(
        dialog.getByText(/not available|do(es)? not work|n['’]t work/i).first(),
      ).toBeVisible();
      await expect(dialog.getByText(/\byour (own )?limit\b/i).first()).toBeVisible();
      await expect(dialog).not.toContainText(/\bANIMATION_|\b[45]\d\d\b|\bprovider\b/);
      await openDashboard(ada.page);
      await makeAndShareFree(ada.page, 'Slow zoom', 3);
      await makeAndShareFree(ada.page, 'Parallax', 2);

      await createLoopButton(bobs.dialog).click();
      await expect(errorMessage(bob.page)).toContainText(/not available|does not work/i);
      expect(await readLoops(bob.request), 'no loop, also not with another style').toEqual([]);
      await expect(promptField(bobs.dialog)).toHaveValue('The leaves move');
      await expectLoopsLeft(bobs.dialog, 3);
      for (const style of FREE_STYLES) {
        await chooseStyle(bobs.dialog, style);
        await expect(createLoopButton(bobs.dialog)).toBeEnabled();
      }
      await expectPhotoKept(bobs.dialog, bobs.caption);

      await openDashboard(grace.page);
      const graces = await openCreatePost(grace.page);
      await expectPreview(graces);
      const caption = `Waves ${uniqueTag()}`;
      await shareFrom(graces, caption);
      await expectPlaying(postWithCaption(grace.page, caption));
      expect((await readLoop(grace.request, waiting)).status).toBe('succeeded');

      await app.restart({ [FAL_SWITCH]: 'true' });
      await openDashboard(ada.page);
      await startPost(ada.page);
      await openMotionStep(dialog);
      for (const style of STYLES) await chooseStyle(dialog, style);
    });
  });

  test('AB.36 the API refuses the fal styles while they are switched off @T-B.6', async ({
    browser,
  }) => {
    test.slow(); // An app of its own.
    await SecondApp.with({ [FAL_SWITCH]: 'false' }, async (app) => {
      const ada = await anotherUser(browser, 'Ada', { baseURL: app.url });
      const image = await upload(ada);
      for (const preset of FAL_PRESETS) {
        await expectSwitchedOff(await sendCreate(ada.request, { image, ...withStyle(preset) }));
      }
      expect(await readLoops(ada.request)).toEqual([]);
      // All three loops of the day: the refused requests did not count.
      for (const preset of [...FREE_PRESETS, 'slow_zoom'] as const) {
        await shareLoop(ada.request, await makeLoop(ada.request, image, { preset }));
      }
    });
  });
});

test.describe('Epic B who may do what', () => {
  test('AB.12 loops need a session, and belong to one user @T-B.7', async ({
    page,
    browser,
    request,
  }) => {
    const grace = await anotherUser(browser, 'Grace');
    const image = await upload(grace);
    const loop = await makeLoop(grace.request, image);
    for (const response of [
      await sendCreate(request, { image, preset: 'slow_zoom' }),
      await requestLoop(request, loop),
      await requestLoops(request),
      await sendCancel(request, loop),
    ]) {
      await expectRefusal(response, 401);
    }

    const alan = await signUp(page, 'Alan');
    const foreign = await requestLoop(alan.request, loop);
    const missing = await requestLoop(alan.request, randomUUID());
    expect(await expectRefusal(foreign)).toBe(await expectRefusal(missing));
    expect(foreign.status()).toBe(missing.status());
    await expectRefusal(await sendCancel(alan.request, loop));
    await expectRefusal(await sendShare(alan.request, loop, 'Not mine'));
    expect(await readLoops(alan.request)).toEqual([]);
    const unchanged = await readLoop(grace.request, loop);
    expect(unchanged.status).toBe('succeeded');
    expect(unchanged.expiresAt, 'it still waits').not.toBeNull();

    const forged = await sendCreate(alan.request, {
      image: await upload(alan),
      preset: 'slow_zoom',
      userId: grace.id,
    });
    expect((await readLoops(grace.request)).map(({ id }) => id)).toEqual([loop]);
    if (forged.ok()) {
      const [own] = await readLoops(alan.request);
      if (!own) throw new Error('the loop is his own');
      await expectStatus(alan.request, own.id, 'succeeded');
      await shareLoop(alan.request, own.id);
    } else {
      await expectRefusal(forged);
    }

    await openDashboard(page);
    const { dialog } = await startPost(page);
    await openMotionStep(dialog);
    await expectLoopsLeft(dialog, forged.ok() ? 2 : 3);
    await chooseStyle(dialog, 'Custom prompt', 'test:slow');
    await createLoopButton(dialog).click();
    await expectMaking(page);
    await endSession(page);
    await expect(page).toHaveURL(/\/login\b/, { timeout: 20_000 });
  });

  test('AB.13 a loop needs a photo that the user uploaded @T-B.6', async ({ page, browser }) => {
    const grace = await anotherUser(browser, 'Grace');
    const alan = await signUp(page, 'Alan');
    const preset = 'slow_zoom';
    for (const image of [
      await upload(grace),
      `${randomUUID()}.webp`,
      'https://example.com/photo.png',
    ]) {
      await expectRefusal(await sendCreate(alan.request, { image, preset }));
    }
    const image = await upload(alan);
    for (const wrong of [
      { preset: 'spin' },
      {},
      { preset: 'custom_prompt' },
      custom('a'.repeat(201)),
    ]) {
      await expectRefusal(await sendCreate(alan.request, { image, ...wrong }), 400);
    }
    expect(await readLoops(alan.request)).toEqual([]);
  });
});

test.describe('Epic B limits and cost', () => {
  test('AB.14 a user has a limited number of loops per day @T-B.7', async ({ browser }) => {
    test.slow(); // Three loops through the dialog.
    const ada = await anotherUser(browser, 'Ada', { timezoneId: TIME_ZONE });
    const { page } = ada;
    await openDashboard(page);
    await makeAndShareFree(page, 'Slow zoom', 3);

    const { dialog } = await startPost(page);
    await openMotionStep(dialog);
    await expectLoopsLeft(dialog, 2);
    await chooseStyle(dialog, 'Parallax');
    await createLoopButton(dialog).click();
    await expectPreview(dialog);
    await discardLoop(page, dialog);
    await expectLoopsLeft(dialog, 1);
    await leaveDialog(page);
    await openDashboard(page);
    await makeAndShareFree(page, 'Slow zoom', 1);

    const expectNoneLeft = async (): Promise<string> => {
      const { caption } = await startPost(page);
      await openMotionStep(dialog);
      await expect(dialog.getByText(DAY_LIMIT).first()).toBeVisible();
      await expect(dialog.getByText(MIDNIGHT_UTC).first()).toBeVisible();
      await expect(createLoopButton(dialog)).toBeDisabled();
      return caption;
    };
    await expectNoneLeft();
    await openDashboard(page);
    const caption = await expectNoneLeft();
    await expectPhotoKept(dialog, caption);
    await shareFrom(dialog);
    await expectOrdinary(postWithCaption(page, caption));

    const alan = await anotherUser(browser, 'Alan');
    await openDashboard(alan.page);
    const alans = await startPost(alan.page);
    await openMotionStep(alans.dialog);
    await expectLoopsLeft(alans.dialog, 3);
  });

  test('AB.15 the limit per user cannot be tricked @T-B.6', async ({ page }) => {
    const ada = await signUp(page, 'Ada');
    const image = await upload(ada);
    /** Ten requests at the same moment. Returns the id of the only loop that has started. */
    const sendTen = async (): Promise<string> => {
      const before = new Set((await readLoops(ada.request)).map(({ id }) => id));
      const responses = await Promise.all(
        Array.from({ length: 10 }, (_, index) =>
          sendCreate(ada.request, { image, ...custom(`test:slow ${index}`) }),
        ),
      );
      for (const response of responses.filter((answer) => !answer.ok())) {
        await expectRefusal(response);
      }
      expect(responses.filter((response) => response.ok())).toHaveLength(1);
      const started = (await readLoops(ada.request)).filter(({ id }) => !before.has(id));
      expect(started).toHaveLength(1);
      const [loop] = started;
      if (!loop) throw new Error('one loop has started');
      await expectStatus(ada.request, loop.id, 'succeeded');
      return loop.id;
    };

    const first = await sendTen();
    await expectRefusal(await sendCreate(ada.request, { image, preset: 'slow_zoom' }));
    await shareLoop(ada.request, first);
    const second = await makeLoop(ada.request, image);
    await shareLoop(ada.request, second);

    const third = await sendTen();
    await shareLoop(ada.request, third);
    const message = await expectRefusal(
      await sendCreate(ada.request, { image, preset: 'slow_zoom' }),
      429,
    );
    expect(message).toMatch(/today|\bday\b|daily/i);
    for (const id of [first, second, third]) {
      expect((await readLoop(ada.request, id)).status).toBe('succeeded');
    }
  });

  test('AB.17 "Slow zoom" and "Parallax" go on without the global budget @T-B.7', async ({
    browser,
  }) => {
    test.slow(); // An app of its own, started twice.
    await SecondApp.with({ [BUDGET]: BUDGET_FOR_TWO }, async (app) => {
      const there = { baseURL: app.url, timezoneId: TIME_ZONE };
      const bob = await anotherUser(browser, 'Bob', there);
      await openDashboard(bob.page);
      const bobs = await startPost(bob.page);
      await openMotionStep(bobs.dialog);
      await chooseStyle(bobs.dialog, 'Custom prompt', 'The leaves move');
      const grace = await anotherUser(browser, 'Grace', there);
      await makeLoop(grace.request, await upload(grace), custom('Waves'));
      const alan = await anotherUser(browser, 'Alan', there);
      await makeLoop(alan.request, await upload(alan), custom('Clouds'));

      const expectBudgetMessage = async (message: Locator) => {
        await expect(message).toBeVisible();
        await expect(message).toContainText(/limit/i);
        await expect(message).toContainText(/not .*\byour\b|\byour\b.* not\b/i);
        await expect(message).toContainText(MIDNIGHT_UTC);
        await expect(message).not.toContainText(/\$|\busd\b|\bdollars?\b|\bbudget\b/i);
      };
      const ada = await anotherUser(browser, 'Ada', there);
      await openDashboard(ada.page);
      const { dialog } = await startPost(ada.page);
      await openMotionStep(dialog);
      await expectStylesOff(dialog, FAL_STYLES);
      await expectArrowsSkipFalStyles(ada.page, dialog);
      await expectBudgetMessage(dialog.getByText(MIDNIGHT_UTC).first());
      await openDashboard(ada.page);
      await makeAndShareFree(ada.page, 'Slow zoom', 3);
      await makeAndShareFree(ada.page, 'Parallax', 2);
      const photoOnly = await startPost(ada.page);
      await openMotionStep(dialog);
      await expectLoopsLeft(dialog, 1);
      await expectPhotoKept(dialog, photoOnly.caption);
      await shareFrom(dialog);
      await expectOrdinary(postWithCaption(ada.page, photoOnly.caption));

      await createLoopButton(bobs.dialog).click();
      await expectBudgetMessage(errorMessage(bob.page));
      expect(await readLoops(bob.request)).toEqual([]);
      await expect(promptField(bobs.dialog)).toHaveValue('The leaves move');
      await expectLoopsLeft(bobs.dialog, 3);
      for (const style of FREE_STYLES) {
        await chooseStyle(bobs.dialog, style);
        await expect(createLoopButton(bobs.dialog)).toBeEnabled();
      }
      await expectPhotoKept(bobs.dialog, bobs.caption);

      await openDashboard(alan.page);
      const alans = await openCreatePost(alan.page);
      await expectPreview(alans);
      const caption = `Clouds ${uniqueTag()}`;
      await shareFrom(alans, caption);
      const post = postWithCaption(alan.page, caption);
      await expectPlaying(post);
      expect((await downloadGif(alan.page, post)).bytes.length).toBeGreaterThan(0);

      await app.restart({ [BUDGET]: '0' });
      await openDashboard(ada.page);
      const last = await startPost(ada.page);
      // Motion is off, so the dialog may say so before or in the Motion step.
      await animateButton(dialog).click();
      await expect(dialog.getByText(/not available/i).first()).toBeVisible();
      for (const style of STYLES) {
        if (await styleOption(dialog, style).isEnabled()) await chooseStyle(dialog, style);
        await expect(createLoopButton(dialog)).toBeDisabled();
      }
      await expectPhotoKept(dialog, last.caption);
      await shareFrom(dialog);
      await expectOrdinary(postWithCaption(ada.page, last.caption));
    });
  });

  test('AB.18 the global budget holds when many ask at once @T-B.6', async ({ browser }) => {
    test.slow(); // An app of its own, started twice.
    await SecondApp.with({ [BUDGET]: BUDGET_FOR_TWO }, async (app) => {
      const users: { user: User; image: string }[] = [];
      for (const name of ['Ada', 'Alan', 'Bob', 'Grace', 'Linus']) {
        const user = await anotherUser(browser, name, { baseURL: app.url });
        users.push({ user, image: await upload(user) });
      }
      const answers = await Promise.all(
        users.map(async ({ user, image }) => ({
          user,
          image,
          response: await sendCreate(user.request, { image, ...custom('Waves') }),
        })),
      );
      const refused = answers.filter(({ response }) => !response.ok());
      expect(refused).toHaveLength(3);
      for (const { response } of refused) {
        expect(await expectRefusal(response)).toMatch(/limit/i);
      }
      for (const { user } of answers.filter(({ response }) => response.ok())) {
        const [loop] = await readLoops(user.request);
        if (!loop) throw new Error('the loop was started');
        await expectStatus(user.request, loop.id, 'succeeded');
      }

      const [one] = refused;
      if (!one) throw new Error('three users were refused');
      const { user, image } = one;
      for (const preset of FREE_PRESETS) {
        await shareLoop(user.request, await makeLoop(user.request, image, { preset }));
      }
      const again = await sendCreate(user.request, { image, ...custom('Waves') });
      expect(await expectRefusal(again)).toMatch(/limit/i);
      // The third loop of the day, and no fourth: the free ones count, the refused ones do not.
      await shareLoop(user.request, await makeLoop(user.request, image));
      await expectRefusal(await sendCreate(user.request, { image, preset: 'slow_zoom' }), 429);

      await app.restart({ [BUDGET]: '0' });
      const [, other] = refused;
      if (!other) throw new Error('three users were refused');
      for (const preset of [...FAL_PRESETS, ...FREE_PRESETS]) {
        await expectSwitchedOff(
          await sendCreate(other.user.request, { image: other.image, ...withStyle(preset) }),
        );
      }
      expect(await readLoops(other.user.request)).toEqual([]);
    });
  });
});

/** Clicks "Download GIF", or presses Enter on it, and reads the file that the browser saves. */
async function downloadGif(
  page: Page,
  scope: Locator,
  withKeyboard = false,
): Promise<{ name: string; bytes: Buffer }> {
  const saved = page.waitForEvent('download');
  if (withKeyboard) {
    await gifButton(scope).focus();
    await page.keyboard.press('Enter');
  } else {
    await gifButton(scope).click();
  }
  const download = await saved;
  return { name: download.suggestedFilename(), bytes: await readFile(await download.path()) };
}

/** Grace, who has shared one loop, and Alan, who follows her. The page is Alan's. */
async function loopOfGrace(page: Page, browser: Browser) {
  const grace = await anotherUser(browser, 'Grace');
  const caption = await newAnimatedPost(grace.page);
  const alan = await signUp(page, 'Alan');
  await follow(page, grace.id);
  return { grace, alan, caption };
}

test.describe('Epic B watching and downloading', () => {
  test('AB.19 the feed plays loops by itself, without sound @T-B.7', async ({ page, browser }) => {
    const grace = await anotherUser(browser, 'Grace');
    for (let count = 0; count < 4; count += 1) await newPost(grace.page);
    const caption = await newAnimatedPost(grace.page);
    await signUp(page, 'Alan');
    await follow(page, grace.id);

    for (const viewport of [MOBILE, DESKTOP]) {
      await page.setViewportSize(viewport);
      await openDashboard(page);
      const post = postWithCaption(page, caption);
      await post.scrollIntoViewIfNeeded();
      await expectPlaying(post);
      await expectRepeats(post);
    }

    const post = postWithCaption(page, caption);
    await expectAnimated(post);
    await expect(post).toContainText(grace.name);
    await expect(heart(post)).toBeVisible();
    await expect(commentButton(post)).toBeVisible();
    await expect(bookmark(post)).toBeVisible();

    const oldest = posts(page).last();
    await oldest.scrollIntoViewIfNeeded();
    await expect(post).not.toBeInViewport();
    await expectNothingPlays(post);
    await post.scrollIntoViewIfNeeded();
    await expectPlaying(post);

    await pauseLoopButton(post).click();
    await expectStill(post);
    await oldest.scrollIntoViewIfNeeded();
    await expect(post).not.toBeInViewport();
    await post.scrollIntoViewIfNeeded();
    await expectStill(post);
  });

  test('AB.20 the loop plays in the dialog and stands still in the grid @T-B.7', async ({
    page,
    browser,
  }) => {
    const { grace, alan, caption } = await loopOfGrace(page, browser);
    const ordinary = await newPost(grace.page);
    await openProfile(page, grace.id, grace.name);
    const main = page.getByRole('main');
    const sign = /\b(loop|animated|animation|motion|ai[- ]generated)\b/i;
    await expect(tile(page, caption)).toBeVisible();
    await expect(tile(page, ordinary.caption)).toBeVisible();
    await expectNothingPlays(main);
    // The captions of these tests have the word "Loop" in them, which must not count as the sign.
    const nameOf = async (text: string) =>
      (await tile(page, text).ariaSnapshot()).replaceAll(text, '');
    expect(await nameOf(caption)).toMatch(sign);
    expect(await nameOf(ordinary.caption)).not.toMatch(sign);

    const expectPlaysInDialog = async () => {
      const dialog = await openPost(page, caption);
      await expectPlaying(dialog);
      await expectAnimated(dialog);
      return dialog;
    };
    const dialog = await expectPlaysInDialog();
    await bookmark(dialog).click();
    await expectSaved(dialog, true);
    await closeDialog(dialog);
    await openProfile(page, alan.id, alan.name);
    await tab(page, 'Saved').click();
    await expect(tile(page, caption)).toBeVisible();
    await expectNothingPlays(main);
    await expectPlaysInDialog();
  });

  test('AB.21 a loop that cannot play is still a picture @T-B.7', async ({ page, browser }) => {
    const { grace, caption } = await loopOfGrace(page, browser);
    const ordinary = await newPost(grace.page);
    const VIDEO = /\.mp4\b/;
    const post = postWithCaption(page, caption);

    await page.route(VIDEO, (route) => route.abort('connectionreset'));
    await openDashboard(page);
    await post.scrollIntoViewIfNeeded();
    await expectStillPicture(post);
    await expect(post).toContainText(caption);
    await expectOrdinary(postWithCaption(page, ordinary.caption));
    await page.unrouteAll({ behavior: 'wait' });

    // The video comes late: the post has its height from the start.
    let release = () => {};
    const released = new Promise<void>((resolve) => (release = resolve));
    await page.route(VIDEO, async (route) => {
      await released;
      await route.continue();
    });
    await openDashboard(page);
    await post.scrollIntoViewIfNeeded();
    await expectStillPicture(post);
    const before = await post.boundingBox();
    release();
    await expectPlaying(post);
    const after = await post.boundingBox();
    expect(Math.abs((after?.height ?? 0) - (before?.height ?? 0))).toBeLessThanOrEqual(1);
    await page.unrouteAll({ behavior: 'wait' });

    // A browser that lets a video start only just after a click of the user, and later also a video
    // that such a click has started before. `navigator.userActivation` cannot tell: Playwright runs
    // its own calls in the page as a user gesture, so there it is always active.
    await page.addInitScript(() => {
      const play = Reflect.get<HTMLMediaElement, 'play'>(HTMLMediaElement.prototype, 'play');
      const allowed = new WeakSet<HTMLMediaElement>();
      let lastClick = -Infinity;
      window.addEventListener(
        'click',
        (event) => {
          if (event.isTrusted) lastClick = performance.now();
        },
        true,
      );
      HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
        if (performance.now() - lastClick <= 1000) allowed.add(this);
        if (allowed.has(this)) return play.call(this);
        return Promise.reject(new DOMException('no click', 'NotAllowedError'));
      };
      // For the attribute `autoplay`, which does not call play().
      document.addEventListener(
        'play',
        ({ target }) => {
          if (target instanceof HTMLMediaElement && !allowed.has(target)) target.pause();
        },
        true,
      );
    });
    await openDashboard(page);
    await post.scrollIntoViewIfNeeded();
    await expectStill(post);
    await expectStillPicture(post);
    await playButton(post).click();
    await expectPlaying(post);
  });

  test('AB.22 with reduced motion nothing moves unless the user asks @T-B.7', async ({
    page,
    browser,
  }) => {
    test.slow(); // Three loops, one of them slow.
    const { grace, caption } = await loopOfGrace(page, browser);
    const other = await newAnimatedPost(grace.page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openDashboard(page);
    const post = postWithCaption(page, caption);
    const second = postWithCaption(page, other);
    for (const loop of [second, post, second]) {
      await loop.scrollIntoViewIfNeeded();
      await expectStill(loop);
      await expectStillPicture(loop);
    }

    await post.scrollIntoViewIfNeeded();
    await playButton(post).focus();
    await page.keyboard.press('Enter');
    await expectPlaying(post);
    await expectStill(second);
    await expect(pauseLoopButton(post)).toBeFocused();
    await page.keyboard.press('Enter');
    await expectStill(post);

    await openProfile(page, grace.id, grace.name);
    const opened = await openPost(page, caption);
    await expectStill(opened);
    await playButton(opened).focus();
    await page.keyboard.press('Enter');
    await expectPlaying(opened);

    await openDashboard(page);
    const { dialog } = await startPost(page);
    await askForLoop(dialog, 'Custom prompt', 'test:slow');
    await expectMaking(page);
    await expect(dialog.getByText(MAKING).first()).toBeVisible();
    await expectAnimationsOver(page);
    const endless = await page.evaluate(
      () => document.getAnimations().filter(({ playState }) => playState === 'running').length,
    );
    expect(endless, 'the progress does not move').toBe(0);
    await expectPreview(dialog);
    await expectStill(dialog);
    await playButton(dialog).click();
    await expectPlaying(dialog);

    // Switched on only while the loops play.
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await openDashboard(page);
    await post.scrollIntoViewIfNeeded();
    await expectPlaying(post);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expectStill(post);
    await expectNothingPlays(page.getByRole('main'));
  });

  test('AB.23 the GIF can be downloaded @T-B.7', async ({ page, browser }) => {
    const { grace, caption } = await loopOfGrace(page, browser);
    const ordinary = await newPost(grace.page);
    await openDashboard(page);
    const loads = countLoads(page);
    const post = postWithCaption(page, caption);
    await post.scrollIntoViewIfNeeded();
    const { name, bytes } = await downloadGif(page, post);
    expect(name).toMatch(/ai[-_ ]?generated.*\.gif$/i);
    await expect(page).toHaveURL('/');
    expect(loads(), 'he stays on the page').toBe(0);
    await expect(gifButton(postWithCaption(page, ordinary.caption))).toHaveCount(0);

    expect(bytes.subarray(0, 6).toString('latin1')).toMatch(/^GIF8[79]a$/);
    expect(bytes.length).toBeLessThan(8 * 1024 * 1024);
    const gif = await readPictures(page, bytes, 'image/gif');
    expect(gif.white.length, 'more than one picture').toBeGreaterThan(1);
    expect(gif.repetitions, 'repeats for ever').toBe(Number.POSITIVE_INFINITY);
    expect(gif.width).toBeLessThanOrEqual(480);
    const [first] = gif.white;
    expect(first?.corners, 'the mark is in one corner').toHaveLength(1);
    for (const picture of gif.white) {
      expect(picture).toEqual({ corners: first?.corners, isInMiddle: false });
    }

    const [loop] = await readLoops(grace.request);
    if (!loop?.files) throw new Error('the loop has its files');
    const poster = await page.request.get(loop.files.poster);
    const type = poster.headers()['content-type'] ?? '';
    const still = await readPictures(page, await poster.body(), type);
    expect(still.white, 'no mark in the still picture').toEqual([
      { corners: [], isInMiddle: false },
    ]);

    await openProfile(page, grace.id, grace.name);
    const dialog = await openPost(page, caption);
    const again = await downloadGif(page, dialog, true);
    expect(again.name).toBe(name);
    expect(again.bytes.equals(bytes), 'the same file').toBe(true);

    const downloads: Download[] = [];
    page.on('download', (download) => downloads.push(download));
    // Whatever address the file has, it is one of the API.
    await page.route('**/api/**', (route) => route.abort('connectionreset'));
    await gifButton(dialog).click();
    await expect(errorMessage(page)).toBeVisible();
    expect(downloads, 'no broken file is saved').toEqual([]);
    await page.unrouteAll({ behavior: 'wait' });
    expect((await downloadGif(page, dialog)).bytes.equals(bytes)).toBe(true);
  });

  test('AB.24 the files are small, silent and carry no private data @T-B.7', async ({
    page,
    browser,
  }) => {
    const ada = await signUp(page, 'Ada');
    await openDashboard(page);
    const file = await jpegWithLocation(page);
    expect(file.buffer.includes(EXIF_HEADER), 'the photo has a position').toBe(true);
    const prompt = `Secret wind ${uniqueTag()}`;
    const { dialog, caption } = await startPost(page, { file });
    await askForLoop(dialog, 'Custom prompt', prompt);
    await expectPreview(dialog);
    await shareFrom(dialog);

    /** Checks the video that this page plays, and returns the bytes of the file. */
    const checkVideo = async (user: User, text: string, shape: number): Promise<Buffer> => {
      const video = await videoIn(postWithCaption(user.page, text));
      expect(video.duration).toBeGreaterThanOrEqual(2);
      expect(video.duration).toBeLessThanOrEqual(4);
      expect(Math.abs(video.width / video.height / shape - 1), 'its shape').toBeLessThan(0.05);
      expect(video.isStretched).toBe(false);
      const answer = await user.request.get(video.source);
      expect(answer.status()).toBe(200);
      const bytes = await answer.body();
      expect(bytes.subarray(4, 8).toString('latin1'), 'an MP4').toBe('ftyp');
      expect(bytes.length).toBeLessThan(2 * 1024 * 1024);
      expect(bytes.includes('soun'), 'no sound track').toBe(false);
      return bytes;
    };
    const mp4 = await checkVideo(ada, caption, 120 / 80);
    const [loop] = await readLoops(ada.request);
    if (!loop?.files) throw new Error('the loop has its files');
    const poster = await ada.request.get(loop.files.poster);
    expect(poster.status()).toBe(200);
    const gif = await downloadGif(page, postWithCaption(page, caption));
    for (const bytes of [mp4, await poster.body(), gif.bytes]) {
      for (const secret of [EXIF_HEADER, 'GPS', prompt, ada.email]) {
        expect(bytes.includes(secret)).toBe(false);
      }
    }

    for (const [width, height] of [
      [60, 240],
      [240, 60],
      [16, 12],
    ] as const) {
      const user = await anotherUser(browser, 'Grace');
      const text = await newAnimatedPost(user.page, {
        file: await photoOf(user.page, width, height),
      });
      await openDashboard(user.page);
      await checkVideo(user, text, width / height);
    }
  });

  test('AB.25 Motion works with keyboard, screen reader and small screen @T-B.7', async ({
    page,
    browser,
  }) => {
    test.slow(); // Three loops and many scans.
    await signUp(page, 'Ada');
    await openDashboard(page);
    const { dialog } = await startPost(page);
    /** Presses Tab until the element has the focus. */
    const tabTo = async (target: Locator): Promise<void> => {
      for (let presses = 0; presses < 30; presses += 1) {
        if (await target.evaluate((element) => element.matches(':focus'))) return;
        await page.keyboard.press('Tab');
      }
      await expect(target, 'Tab reaches the element').toBeFocused();
    };
    await tabTo(animateButton(dialog));
    await page.keyboard.press('Enter');
    // Tab goes to one style, the arrow keys to the others.
    const focusedStyle = dialog.getByRole('radio').and(page.locator(':focus'));
    for (let presses = 0; presses < 30 && (await focusedStyle.count()) === 0; presses += 1) {
      await page.keyboard.press('Tab');
    }
    const target = styleOption(dialog, 'Custom prompt');
    for (let presses = 0; presses < STYLES.length; presses += 1) {
      if (await target.isChecked()) break;
      await page.keyboard.press('ArrowDown');
    }
    await expect(target).toBeChecked();
    await tabTo(promptField(dialog));
    await page.keyboard.type('test:slow');
    const said = await recordAnnouncements(page);
    await tabTo(createLoopButton(dialog));
    await page.keyboard.press('Enter');
    await expectPreview(dialog);
    expect(await hasFocusInside(dialog)).toBe(true);
    const all = await said();
    const starts = all.filter((text) => MAKING.test(text));
    const ends = all.filter((text) => /\bready\b/i.test(text) && !MAKING.test(text));
    expect({ starts: starts.length, ends: ends.length }, all.join(' | ')).toEqual({
      starts: 1,
      ends: 1,
    });
    await tabTo(captionField(dialog));
    await page.keyboard.press('ControlOrMeta+a');
    const caption = `Keys ${uniqueTag()}`;
    await page.keyboard.type(caption);
    await tabTo(shareButton(dialog));
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden({ timeout: 15_000 });
    await expectAnimated(postWithCaption(page, caption));

    const alan = await anotherUser(browser, 'Alan', { hasAgreed: false });
    await openDashboard(alan.page);
    const alans = await startPost(alan.page);
    await openMotionStep(alans.dialog);
    await chooseStyle(alans.dialog, 'Custom prompt', 'test:slow');
    await expectGood(alan.page, alans.dialog);
    await createLoopButton(alans.dialog).click();
    const consent = consentDialog(alan.page);
    await expect(consent).toBeVisible();
    await expectGood(alan.page, consent);
    await adultCheckbox(consent).click();
    await agreeButton(consent).click();
    await expectMaking(alan.page);
    await expectGood(alan.page, alans.dialog);
    await expectPreview(alans.dialog);
    await expectGood(alan.page, alans.dialog);
    await shareFrom(alans.dialog);
    await expectAnimated(postWithCaption(alan.page, alans.caption));
    await expectGood(alan.page);
    await startPost(alan.page);
    await askForLoop(alans.dialog, 'Custom prompt', 'test:fail');
    await expect(errorMessage(alan.page)).toBeVisible(LOOP_READY);
    await expectGood(alan.page, alans.dialog);
  });
});

/** From now on, notes every new text in a live region, as a screen reader would read it. */
async function recordAnnouncements(page: Page): Promise<() => Promise<string[]>> {
  const notes = await page.evaluateHandle(() => {
    const live = '[role=status],[role=alert],[aria-live=polite],[aria-live=assertive]';
    const said: string[] = [];
    const last = new Map<Element, string>();
    const look = () => {
      for (const region of document.querySelectorAll(live)) {
        if (region.parentElement?.closest(live)) continue;
        const text = region.textContent.trim();
        if (text !== '' && last.get(region) !== text) said.push(text);
        last.set(region, text);
      }
    };
    look();
    said.length = 0;
    const observer = new MutationObserver(look);
    observer.observe(document, { subtree: true, childList: true, characterData: true });
    return said;
  });
  return () => notes.jsonValue();
}

/** Scans the page with axe in both themes, and looks whether it fits a small screen. */
async function expectGood(page: Page, dialog?: Locator): Promise<void> {
  await expectAnimationsOver(page);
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
  await page.setViewportSize(MOBILE);
  await expectAnimationsOver(page);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, 'the page does not scroll sideways').toBeLessThanOrEqual(0);
  if (dialog) {
    const box = await dialog.boundingBox();
    if (!box) throw new Error('the dialog is open');
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(MOBILE.width);
    expect(await dialog.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
  }
  await page.setViewportSize(DESKTOP);
}

test.describe('Epic B safety', () => {
  test('AB.26 what is not allowed is refused before anything is paid @T-B.8', async ({ page }) => {
    await signUp(page, 'Ada');
    await openDashboard(page);
    const { dialog, caption } = await startPost(page);
    await askForLoop(dialog, 'Custom prompt', 'test:refuse');
    await expect(errorMessage(page)).toBeVisible(LOOP_READY);
    await expect(errorMessage(page)).toContainText(/\bprompt\b/i);
    await expect(errorMessage(page)).toContainText(/\b(rules?|allowed|guidelines)\b/i);
    await expect(errorMessage(page)).toContainText(/\b(change|edit|another|different)\b/i);
    await expect(tryAgainButton(dialog)).toHaveCount(0);
    await expect(promptField(dialog)).toHaveValue('test:refuse');
    await expectLoopsLeft(dialog, 3);

    await promptField(dialog).fill('The leaves move');
    await createLoopButton(dialog).click();
    await expectPreview(dialog);
    await shareFrom(dialog);
    await expectAnimated(postWithCaption(page, caption));

    const refused = await startPost(page, { file: await refusedPhoto(page) });
    await askForLoop(dialog, 'Water and sky');
    await expect(errorMessage(page)).toBeVisible(LOOP_READY);
    await expect(errorMessage(page)).toContainText(/\bphoto\b/i);
    await expect(errorMessage(page)).not.toContainText(/\bprompt\b/i);
    await expectLoopsLeft(dialog, 2);
    // The same photo with a style that is made on our own machine: nobody checks it.
    await chooseStyle(dialog, 'Slow zoom');
    await createLoopButton(dialog).click();
    await expectPreview(dialog);
    await shareFrom(dialog);
    await expectAnimated(postWithCaption(page, refused.caption));

    await startPost(page);
    await askForLoop(dialog, 'Custom prompt', 'test:check-down');
    await expect(errorMessage(page)).toBeVisible(LOOP_READY);
    await expect(errorMessage(page)).toContainText(/\bagain\b/i);
    await expect(errorMessage(page)).not.toContainText(/\b(rules?|allowed)\b/i);
    await expect(discardButton(dialog)).toHaveCount(0);
    await expectLoopsLeft(dialog, 1);
  });

  test('AB.27 too many attempts are slowed down @T-B.8', async ({ page, browser }) => {
    const ada = await signUp(page, 'Ada');
    const image = await upload(ada);
    // Every style counts, also the free ones that nobody checks.
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      await shareLoop(ada.request, await makeLoop(ada.request, image, { preset: 'slow_zoom' }));
    }
    for (let attempt = 3; attempt <= 10; attempt += 1) {
      const word = attempt === 3 ? 'test:check-down' : 'test:refuse';
      // The check may refuse in the answer, or after it: then the loop fails.
      const response = await sendCreate(ada.request, { image, ...custom(`${word} ${attempt}`) });
      expect(response.status(), 'not slowed down yet').not.toBe(429);
      if (response.ok()) {
        const [loop] = await readLoops(ada.request);
        if (!loop) throw new Error('the attempt is in the list');
        await expectStatus(ada.request, loop.id, 'failed');
      } else {
        // A check that is down is not the fault of the request, but not a crash either.
        expect(response.status()).not.toBe(500);
        await expectRefusal(response, response.status());
      }
    }

    await openDashboard(page);
    const { dialog, caption } = await startPost(page);
    await openMotionStep(dialog);
    await expectLoopsLeft(dialog, 1);
    await chooseStyle(dialog, 'Custom prompt', 'The leaves move');
    await createLoopButton(dialog).click();
    const howLong = /\b\d+\s*(min|sec|m\b|s\b)|\b(a|one) minute\b|\b\d{1,2}:\d{2}\b/i;
    await expect(errorMessage(page)).toContainText(howLong);
    await expect(errorMessage(page)).not.toContainText(/\btoday\b|\bdaily\b/i);
    await expect(promptField(dialog)).toHaveValue('The leaves move');

    for (const loop of [custom('The leaves move'), withStyle('slow_zoom')]) {
      const message = await expectRefusal(await sendCreate(ada.request, { image, ...loop }), 429);
      expect(message).toMatch(howLong);
      expect(message).not.toMatch(/\btoday\b|\bdaily\b/i);
    }

    await expectPhotoKept(dialog, caption);
    await shareFrom(dialog);
    await expectOrdinary(postWithCaption(page, caption));
    const alan = await anotherUser(browser, 'Alan');
    await makeLoop(alan.request, await upload(alan), custom('The leaves move'));
  });

  test('AB.29 a user reports a loop @T-B.8', async ({ page, browser, request }) => {
    const { grace, caption } = await loopOfGrace(page, browser);
    const ordinary = await newPost(grace.page);
    await openDashboard(page);
    const post = postWithCaption(page, caption);
    await expect(reportButton(postWithCaption(page, ordinary.caption))).toHaveCount(0);

    const question = page.getByRole('dialog', { name: /report/i });
    await reportButton(post).click();
    await expect(question).toBeVisible();
    await question.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(question).toBeHidden();

    const received = page.getByText(/\b(received|thank you|thanks)\b/i);
    const sendReason = async () => {
      await question.getByRole('radio').first().click();
      await question.getByRole('button', { name: /^(send|submit|report)\b/i }).click();
    };
    await reportButton(post).click();
    await failChanges(page);
    await sendReason();
    await expect(errorMessage(page)).toBeVisible();
    await expect(received).toHaveCount(0);
    await stopFailing(page);
    await sendReason();
    await expect(received.first()).toBeVisible();
    await expect(post).toBeVisible();

    await openDashboard(page);
    await expect(post).toBeVisible();
    const already = page.getByText(/\balready\b.*\breport/i).first();
    // The app may say it at once, or after a second report.
    await reportButton(post).click();
    await expect(question.or(already).first()).toBeVisible();
    if (!(await already.isVisible())) await sendReason();
    await expect(already).toBeVisible();

    await openDashboard(grace.page);
    const own = postWithCaption(grace.page, caption);
    await expectAnimated(own);
    await expect(reportButton(own)).toHaveCount(0);
    await expect(grace.page.getByText(/\breport(ed)?\b/i)).toHaveCount(0);

    const { id } = await readPost(page.request, caption);
    await expectRefusal(await sendReport(request, { postId: id, reason: 'other' }), 401);
  });
});

test.describe('Epic B prompt helper', () => {
  test('AB.30 the app suggests a prompt @T-B.9', async ({ page }) => {
    const ada = await signUp(page, 'Ada');
    await openDashboard(page);
    const { dialog } = await startPost(page);
    await openMotionStep(dialog);
    await chooseStyle(dialog, 'Custom prompt');
    const suggest = dialog.getByRole('button', { name: 'Suggest a prompt', exact: true });
    await suggest.click();
    await expect(promptField(dialog)).toHaveValue(/\w/, { timeout: 15_000 });
    expect((await promptField(dialog).inputValue()).length).toBeLessThanOrEqual(200);
    await expect(promptField(dialog)).toBeEditable();
    expect(await readLoops(ada.request), 'nothing was started').toEqual([]);
    await expectLoopsLeft(dialog, 3);

    // Her own text: the app asks first, or she can bring it back.
    const own = `My own words ${uniqueTag()}`;
    await promptField(dialog).fill(own);
    await suggest.click();
    const question = page
      .getByRole('alertdialog')
      .or(page.getByRole('dialog', { name: /replace|suggest|your (text|prompt)/i }));
    const undo = page.getByRole('button', { name: /\b(undo|restore|bring back|my text)\b/i });
    await expect(question.or(undo).first()).toBeVisible({ timeout: 15_000 });
    if (await question.isVisible()) {
      await question.getByRole('button', { name: /^(no|cancel|keep)\b/i }).click();
    } else {
      await undo.click();
    }
    await expect(promptField(dialog)).toHaveValue(own);

    await page.route(TRPC, (route) =>
      route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }),
    );
    await suggest.click();
    // If the app asks before it replaces her text, she says yes this time.
    await expect(question.or(errorMessage(page)).first()).toBeVisible();
    if (await question.isVisible()) {
      await question.getByRole('button', { name: /^(yes|replace|suggest|ok|continue)\b/i }).click();
    }
    await expect(errorMessage(page)).toBeVisible();
    await expect(promptField(dialog)).toHaveValue(own);
    await stopFailing(page);
    await createLoopButton(dialog).click();
    await expectPreview(dialog);
  });
});
