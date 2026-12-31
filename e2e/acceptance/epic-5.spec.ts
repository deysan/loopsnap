// Code inside page.evaluate() runs in the browser, so this file needs the DOM types.
/// <reference lib="dom" />

import {
  expect,
  request as requests,
  type Browser,
  type Locator,
  type Page,
} from '@playwright/test';

import { freshEmail } from '../support/auth.ts';
import { WEB_URL } from '../support/urls.ts';
import { ensurePosts, signUpAs, uniqueTag } from './helpers/posts.ts';
import { registerUser } from './helpers/sign-up.ts';
import { ensureStories } from './helpers/stories.ts';
import { test } from './helpers/test.ts';

// Acceptance scenarios of Epic 5, one test per scenario in epic-5.md. Locators use only roles,
// labels and text, so these tests do not depend on our markup.

const DESKTOP = { width: 1280, height: 800 };
const MOBILE = { width: 390, height: 844 };

/** Signs up a fresh user in this page's browser context (sign-up also signs in). */
async function signIn(page: Page): Promise<{ email: string }> {
  const { email } = await registerUser(page.request, freshEmail());
  return { email };
}

async function openDashboard(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('main')).toBeVisible();
}

/**
 * Signs up a user whose name nobody else has. Every user of `registerUser` is called "Ada Lovelace",
 * and any of them can be suggested in the same column as the profile card.
 */
const signInWithOwnName = (page: Page): Promise<{ name: string; email: string }> =>
  signUpAs(page, `Ada Lovelace ${uniqueTag()}`);

/** Two more users, so that there is always somebody to suggest. */
async function registerOthers(): Promise<void> {
  for (let added = 0; added < 2; added += 1) {
    const user = await requests.newContext({ baseURL: WEB_URL });
    await registerUser(user);
    await user.dispose();
  }
}

/** The "Follow" buttons of the suggestions. The name may go on, like "Follow Grace". */
const followButtons = (page: Page): Locator =>
  sideColumn(page).getByRole('button', { name: /^follow\b/i });

const sideColumn = (page: Page): Locator => page.getByRole('complementary');
const stories = (page: Page): Locator => page.getByRole('list', { name: 'Stories' });
const posts = (page: Page): Locator => page.getByRole('main').getByRole('article');

function menuItem(page: Page, name: string): Locator {
  return page
    .getByRole('menuitem', { name, exact: true })
    .or(page.getByRole('menuitemradio', { name, exact: true }));
}

async function chooseTheme(page: Page, theme: 'Light' | 'Dark' | 'System'): Promise<void> {
  await page.getByRole('button', { name: 'Toggle theme' }).click();
  await menuItem(page, theme).click();
}

/**
 * How light the page looks behind the main content, from 0 (black) to 1 (white): the first
 * non-transparent background from the main landmark upwards, painted on a canvas to read it as RGB
 * whatever colour syntax the stylesheet uses.
 */
async function pageLightness(page: Page): Promise<number> {
  return page.evaluate(() => {
    let element: Element | null = document.querySelector('main') ?? document.body;
    let color = 'rgb(255, 255, 255)';
    while (element) {
      const background = getComputedStyle(element).backgroundColor;
      if (background !== 'transparent' && background !== 'rgba(0, 0, 0, 0)') {
        color = background;
        break;
      }
      element = element.parentElement;
    }
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext('2d');
    if (!context) return 1;
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    const [r = 255, g = 255, b = 255] = context.getImageData(0, 0, 1, 1).data;
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  });
}

async function expectTheme(page: Page, theme: 'dark' | 'light'): Promise<void> {
  if (theme === 'dark') await expect.poll(() => pageLightness(page)).toBeLessThan(0.4);
  else await expect.poll(() => pageLightness(page)).toBeGreaterThan(0.6);
}

/**
 * Scrolls each image into view (they may load lazily) and checks that it loaded. A picture that is
 * not an image file (a default avatar drawn as an icon with a text alternative) only has to show.
 */
async function expectImagesLoaded(images: Locator): Promise<void> {
  const count = await images.count();
  for (let index = 0; index < count; index += 1) {
    const image = images.nth(index);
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
}

async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

async function box(locator: Locator) {
  const result = await locator.boundingBox();
  expect(result).not.toBeNull();
  return result as NonNullable<typeof result>;
}

test.describe('Epic 5 dashboard', () => {
  test.use({ viewport: DESKTOP, colorScheme: 'light' });

  test('A5.1 the dashboard has a main column and a side column @T-5.1', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1000 });
    await signIn(page);
    await openDashboard(page);

    const main = await box(page.getByRole('main'));
    const side = await box(sideColumn(page));
    await expect(sideColumn(page)).toBeVisible();
    expect(side.x).toBeGreaterThanOrEqual(main.x + main.width - 1);

    // Centred and not stretched: similar empty margins on both sides of a wide window.
    const left = main.x;
    const right = 1920 - (side.x + side.width);
    expect(left).toBeGreaterThan(100);
    expect(Math.abs(left - right)).toBeLessThan(80);
  });

  test('A5.2 the side column stays in view while the feed scrolls @T-5.2', async ({ page }) => {
    await signIn(page);
    await openDashboard(page);
    await ensurePosts(page, 3);
    await expect(posts(page).first()).toBeVisible();

    const scrollable = await page.evaluate(
      () => document.documentElement.scrollHeight - window.innerHeight,
    );
    expect(scrollable).toBeGreaterThan(500);

    await page.mouse.wheel(0, scrollable);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(400);
    await expect(sideColumn(page)).toBeInViewport();
    const side = await box(sideColumn(page));
    expect(side.y).toBeGreaterThanOrEqual(0);
    expect(side.y).toBeLessThan(DESKTOP.height / 2);
  });

  test('A5.3 the user can switch to the dark theme @T-5.1', async ({ page }) => {
    await signIn(page);
    await openDashboard(page);
    await expectTheme(page, 'light');

    await page.getByRole('button', { name: 'Toggle theme' }).click();
    for (const theme of ['Light', 'Dark', 'System']) {
      await expect(menuItem(page, theme)).toBeVisible();
    }
    let navigations = 0;
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame()) navigations += 1;
    });
    await menuItem(page, 'Dark').click();
    await expectTheme(page, 'dark');
    expect(navigations).toBe(0);

    await chooseTheme(page, 'Light');
    await expectTheme(page, 'light');
  });

  test('A5.4 the chosen theme is remembered @T-5.1', async ({ page, context }) => {
    await signIn(page);
    await openDashboard(page);
    await chooseTheme(page, 'Dark');
    await expectTheme(page, 'dark');

    await page.reload();
    await expectTheme(page, 'dark');

    const second = await context.newPage();
    await openDashboard(second);
    await expectTheme(second, 'dark');
    await second.close();

    await chooseTheme(page, 'Light');
    await expectTheme(page, 'light');
    await page.reload();
    await expectTheme(page, 'light');
  });

  test('A5.5 by default the theme follows the system @T-5.1', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await signIn(page);
    await openDashboard(page);
    await expectTheme(page, 'dark');

    await page.emulateMedia({ colorScheme: 'light' });
    await expectTheme(page, 'light');

    await chooseTheme(page, 'Dark');
    await expectTheme(page, 'dark');
    await chooseTheme(page, 'System');
    await expectTheme(page, 'light');
    await page.emulateMedia({ colorScheme: 'dark' });
    await expectTheme(page, 'dark');
  });

  test('A5.6 loading the page in the dark theme causes no errors @T-5.1', async ({ browser }) => {
    const context = await browser.newContext({ viewport: DESKTOP, colorScheme: 'dark' });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    page.on('pageerror', (error) => errors.push(error.message));

    await page.goto('/login');
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
    await expectTheme(page, 'dark');

    await signIn(page);
    await openDashboard(page);
    await expectTheme(page, 'dark');
    await page.reload();
    await expectTheme(page, 'dark');
    await chooseTheme(page, 'Dark');
    await page.reload();
    await expectTheme(page, 'dark');
    await expect(page.getByRole('main')).toBeVisible();

    expect(errors).toEqual([]);
    await context.close();
  });

  test('A5.7 the user can sign out from the side column @T-5.1', async ({ page }) => {
    await signIn(page);
    await openDashboard(page);

    await sideColumn(page).getByRole('button', { name: 'Sign out' }).click();
    await expect(page).toHaveURL('/login');

    await page.goto('/');
    await expect(page).toHaveURL('/login');
  });

  test('A5.8 the stories row shows users stories @T-5.2', async ({ page }) => {
    await signIn(page);
    await openDashboard(page);
    await ensurePosts(page, 1);
    await ensureStories(page, 6);

    const list = stories(page);
    await expect(list).toBeVisible();
    const items = list.getByRole('listitem');
    expect(await items.count()).toBeGreaterThanOrEqual(6);

    // Above the feed.
    const listBox = await box(list);
    const firstPost = await box(posts(page).first());
    expect(listBox.y + listBox.height).toBeLessThanOrEqual(firstPost.y + 1);

    for (const item of await items.all()) {
      await expect(item.getByRole('img')).toHaveCount(1);
      await expect(item).not.toHaveText(/^\s*$/);
    }
    await expectImagesLoaded(list.getByRole('img'));
  });

  test('A5.9 the stories row scrolls sideways on a small screen @T-5.2', async ({ page }) => {
    await page.setViewportSize(MOBILE);
    await signIn(page);
    await openDashboard(page);
    await ensureStories(page, 6);

    const last = stories(page).getByRole('listitem').last();
    await expect(last).not.toBeInViewport();
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport();

    expect(await page.evaluate(() => window.scrollX)).toBe(0);
    await expectNoSidewaysScroll(page);
  });

  test('A5.10 the feed shows post cards @T-5.2', async ({ page }) => {
    await signIn(page);
    await openDashboard(page);
    await ensurePosts(page, 2);

    const articles = posts(page);
    expect(await articles.count()).toBeGreaterThanOrEqual(2);

    for (const article of await articles.all()) {
      const images = article.getByRole('img');
      expect(await images.count()).toBeGreaterThanOrEqual(2);
      await expectImagesLoaded(images);

      // The photo is the biggest picture; the author's picture sits above it.
      const boxes = await Promise.all((await images.all()).map((image) => box(image)));
      const photo = boxes.reduce((a, b) => (a.width * a.height >= b.width * b.height ? a : b));
      const avatar = boxes[0] as (typeof boxes)[number];
      expect(avatar.y + avatar.height).toBeLessThanOrEqual(photo.y + 1);

      const like = await box(article.getByRole('button', { name: 'Like' }));
      const comment = await box(article.getByRole('button', { name: 'Comment', exact: true }));
      expect(like.y).toBeGreaterThanOrEqual(photo.y + photo.height - 1);
      expect(comment.y).toBeGreaterThanOrEqual(photo.y + photo.height - 1);

      const likes = await box(article.getByText(/^\d[\d,.]*\s+likes?$/i));
      expect(likes.y).toBeGreaterThanOrEqual(like.y + like.height - 1);

      // Author name on top, then the likes line, then "<author> <caption>", then the time.
      const lines = (await article.innerText())
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
      const author = lines[0] ?? '';
      expect(author).not.toBe('');
      const likesIndex = lines.findIndex((line) => /^\d[\d,.]*\s+likes?$/i.test(line));
      expect(likesIndex).toBeGreaterThan(0);
      const captionIndex = lines.findIndex(
        (line, index) => index > likesIndex && line.startsWith(`${author} `),
      );
      expect(captionIndex).toBeGreaterThan(likesIndex);
      const timeIndex = lines.findIndex(
        (line, index) => index > captionIndex && /\bago\b|just now/i.test(line),
      );
      expect(timeIndex).toBeGreaterThan(captionIndex);
    }
  });

  test('A5.11 the comment count shows only when there are comments @T-5.2', async ({ page }) => {
    await signIn(page);
    await openDashboard(page);
    await ensurePosts(page, 1);

    // Real posts (from T-6.6) have no comments before Epic 9, so a count line is not required.
    // Where one shows, N is a number, with or without thousands separators ("View all 1,284
    // comments"), and never 0.
    const lines = posts(page).getByText(/^view all .* comments?$/i);
    for (const line of await lines.all()) {
      await expect(line).toHaveText(/^view all (?:\d{1,3}(?:,\d{3})+|\d+) comments?$/i);
    }
    await expect(posts(page).getByText(/view all 0 comments?/i)).toHaveCount(0);
  });

  test('A5.12 the profile card shows the signed-in user @T-5.3', async ({ page, browser }) => {
    const { name, email } = await signInWithOwnName(page);
    await openDashboard(page);

    const side = sideColumn(page);
    await expect(side.getByText(name, { exact: true })).toBeVisible();
    const emailText = side.getByText(email, { exact: true });
    await expect(emailText).toBeVisible();
    await expect(side.getByRole('img').first()).toBeVisible();

    // A long email stays inside the side column and is cut off with an ellipsis.
    const sideBox = await box(side);
    const emailBox = await box(emailText);
    expect(emailBox.x + emailBox.width).toBeLessThanOrEqual(sideBox.x + sideBox.width + 1);
    const truncated = await emailText.evaluate((element) => {
      const overflows = element.scrollWidth > element.clientWidth;
      return !overflows || getComputedStyle(element).textOverflow === 'ellipsis';
    });
    expect(truncated).toBe(true);

    await expectOtherUserSeesOwnCard(browser, email);
  });

  test('A5.13 the side column suggests users to follow @T-5.3', async ({ page }) => {
    await registerOthers();
    const { name } = await signInWithOwnName(page);
    await openDashboard(page);

    const side = sideColumn(page);
    const heading = side.getByText('Suggestions for you');
    await expect(heading).toBeVisible();
    const follow = followButtons(page);
    await expect.poll(() => follow.count()).toBeGreaterThanOrEqual(2);

    // Under the profile card: the user's own name comes before the heading.
    const own = await box(side.getByText(name, { exact: true }));
    expect((await box(heading)).y).toBeGreaterThan(own.y);

    // One picture for the user plus one per suggestion, all loaded.
    const images = side.getByRole('img');
    expect(await images.count()).toBeGreaterThanOrEqual(1 + (await follow.count()));
    await expectImagesLoaded(images);
  });

  test('A5.14 on a small screen the side column moves under the feed @T-5.3', async ({ page }) => {
    await page.setViewportSize(MOBILE);
    await registerOthers();
    await signIn(page);
    await openDashboard(page);
    await ensurePosts(page, 1);

    const lastPost = await box(posts(page).last());
    const firstPost = await box(posts(page).first());
    const side = await box(sideColumn(page));
    expect(side.y).toBeGreaterThanOrEqual(lastPost.y + lastPost.height - 1);
    expect(firstPost.width).toBeGreaterThan(MOBILE.width * 0.8);
    expect((await box(stories(page))).width).toBeGreaterThan(MOBILE.width * 0.8);
    await expectNoSidewaysScroll(page);

    await expect(posts(page).first().getByRole('button', { name: 'Like' })).toBeVisible();
    await expect(followButtons(page).first()).toBeVisible();
    await expect(sideColumn(page).getByRole('button', { name: 'Sign out' })).toBeVisible();

    await chooseTheme(page, 'Dark');
    await expectTheme(page, 'dark');
    await expectNoSidewaysScroll(page);
  });

  test('A5.15 the dashboard has no serious accessibility problems @T-5.3', async ({ page }) => {
    await signIn(page);
    await openDashboard(page);
    await ensurePosts(page, 1);

    for (const name of ['Like', 'Comment']) {
      await expect(
        posts(page)
          .first()
          .getByRole('button', { name, exact: name === 'Comment' }),
      ).toBeVisible();
    }
    await expect(page.getByRole('button', { name: 'Toggle theme' })).toBeVisible();
    await expect(sideColumn(page).getByRole('button', { name: 'Sign out' })).toBeVisible();

    for (const viewport of [DESKTOP, MOBILE]) {
      await page.setViewportSize(viewport);
      for (const theme of ['Light', 'Dark'] as const) {
        await chooseTheme(page, theme);
        await expectTheme(page, theme === 'Dark' ? 'dark' : 'light');
        const serious = await seriousViolations(page);
        expect(serious, `axe on ${viewport.width}px, ${theme}`).toEqual([]);
      }
    }
  });
});

async function expectOtherUserSeesOwnCard(browser: Browser, firstEmail: string): Promise<void> {
  const context = await browser.newContext({ viewport: DESKTOP });
  const page = await context.newPage();
  const { name, email } = await signInWithOwnName(page);
  await openDashboard(page);
  await expect(sideColumn(page).getByText(name, { exact: true })).toBeVisible();
  await expect(sideColumn(page).getByText(email, { exact: true })).toBeVisible();
  await expect(page.getByText(firstEmail, { exact: true })).toHaveCount(0);
  await context.close();
}

interface AxeViolation {
  id: string;
  impact?: string | null;
  help: string;
  nodes: unknown[];
}

interface AxeBuilderConstructor {
  new (options: { page: Page }): { analyze(): Promise<{ violations: AxeViolation[] }> };
}

/**
 * Serious and critical axe findings for the page. `@axe-core/playwright` is added to the e2e package
 * by T-5.3 (its Commercial bar asks for an axe scan in Playwright). It is imported by a name held in
 * a variable so that this file type-checks before the package exists; until then this test fails.
 */
async function seriousViolations(page: Page): Promise<string[]> {
  const axePackage = '@axe-core/playwright';
  const { default: AxeBuilder } = (await import(axePackage)) as { default: AxeBuilderConstructor };
  const { violations } = await new AxeBuilder({ page }).analyze();
  return violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map((violation) => `${violation.id}: ${violation.help} (${violation.nodes.length})`);
}
