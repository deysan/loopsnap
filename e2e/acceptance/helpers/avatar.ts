import { expect, type Locator, type Page } from '@playwright/test';

import { WEB_URL } from '../../support/urls.ts';
import { choosePhoto, photo, removePhotoButton, storedImageUrl, type TestFile } from './posts.ts';

// Helpers for the profile picture as a user sees it (Epic 7). Locators use only roles, labels and
// text.

export const changeAvatarButton = (page: Page): Locator =>
  page
    .getByRole('complementary')
    .getByRole('button', { name: /^change (your )?(avatar|(profile )?(picture|photo))$/i });

export const avatarDialog = (page: Page): Locator =>
  page.getByRole('dialog', { name: /update (your )?profile picture/i });

export const updateAvatarButton = (dialog: Locator): Locator =>
  dialog.getByRole('button', { name: /^update (avatar|(profile )?picture)$/i });

/** The same button while it works, when it may say "Updating…". */
export const busyAvatarButton = (dialog: Locator): Locator =>
  dialog.getByRole('button', { name: /^(updat|upload|sav)(e|ing)\b/i });

export async function openAvatarDialog(page: Page): Promise<Locator> {
  await changeAvatarButton(page).click();
  const dialog = avatarDialog(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

/** The user's picture in the profile card, the first picture of the side column (as in A5.12). */
export const cardPicture = (page: Page): Locator =>
  page.getByRole('complementary').getByRole('img').first();

/** The "Your story" entry, which opens the stories row. */
export const yourStory = (page: Page): Locator =>
  page.getByRole('list', { name: 'Stories' }).getByRole('listitem').first();

export const storyPicture = (page: Page): Locator => yourStory(page).getByRole('img');

/** The author's picture on a post: the first picture, above the photo (as in A5.10). */
export const authorPicture = (post: Locator): Locator => post.getByRole('img').first();

/**
 * Which stored picture is shown: the path of its address. Two places that show the same picture
 * may load it in different sizes or through different hosts, but the path is the same.
 *
 * A picture that has not started to load has no address yet, which would read as `/`. So this
 * waits for an address first, as long as the callers that poll it do.
 */
export async function picturePath(picture: Locator): Promise<string> {
  const noAddress = new URL(WEB_URL).toString();
  let address = noAddress;
  await expect
    .poll(async () => (address = await storedImageUrl(picture)), {
      message: 'the picture has an address',
      timeout: 15_000,
    })
    .not.toBe(noAddress);
  return new URL(address).pathname;
}

export async function expectPicture(picture: Locator, path: string): Promise<void> {
  await expect.poll(() => picturePath(picture), { timeout: 15_000 }).toBe(path);
}

/** Picks a photo in the open dialog, sends it and waits until the dialog closes. */
export async function submitAvatar(page: Page, dialog: Locator, file?: TestFile): Promise<void> {
  await choosePhoto(page, dialog, file ?? (await photo(page)));
  await updateAvatarButton(dialog).click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });
}

/** Changes the profile picture and returns the path of the new one, as the profile card shows it. */
export async function changeAvatar(page: Page, file?: TestFile): Promise<string> {
  const before = await picturePath(cardPicture(page));
  await submitAvatar(page, await openAvatarDialog(page), file);
  await expect.poll(() => picturePath(cardPicture(page)), { timeout: 15_000 }).not.toBe(before);
  return picturePath(cardPicture(page));
}

/** Takes the chosen photo out again, if the dialog kept one after an error. */
export async function clearChosenPhoto(dialog: Locator): Promise<void> {
  if (await removePhotoButton(dialog).isVisible()) await removePhotoButton(dialog).click();
}
