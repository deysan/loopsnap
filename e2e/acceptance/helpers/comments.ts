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

// Helpers for comments, as a user sees them under a post and as a developer sees them in the
// comments API (Epic 9). Locators use only roles, labels and text.

// --- The comments API -----------------------------------------------------------------------

export interface ApiComment {
  id: string;
  text: string;
  user: { id: string; username: string };
  createdAt: string;
}

/** Sends a change to the comments API. `data` is the raw request body, so it can be wrong. */
const change = (
  request: APIRequestContext,
  procedure: 'create' | 'delete',
  data: Record<string, unknown>,
): Promise<APIResponse> =>
  request.post(`/api/trpc/comments.${procedure}`, { data, headers: { Origin: WEB_URL } });

export const sendComment = (request: APIRequestContext, data: Record<string, unknown>) =>
  change(request, 'create', data);

export const sendDelete = (request: APIRequestContext, data: Record<string, unknown>) =>
  change(request, 'delete', data);

export const requestComments = (
  request: APIRequestContext,
  input: Record<string, unknown>,
): Promise<APIResponse> =>
  request.get('/api/trpc/comments.findByPostId', { params: { input: JSON.stringify(input) } });

/** The comments of a post, in the order of the answer. */
export async function readComments(
  request: APIRequestContext,
  postId: string,
): Promise<ApiComment[]> {
  const response = await requestComments(request, { postId });
  expect(response.status()).toBe(200);
  const body = (await response.json()) as { result: { data: unknown } };
  const { data } = body.result;
  expect(Array.isArray(data), 'the answer is a list of comments').toBe(true);
  return data as ApiComment[];
}

export async function commentTexts(request: APIRequestContext, postId: string): Promise<string[]> {
  return (await readComments(request, postId)).map(({ text }) => text);
}

// --- The comments section of a post ---------------------------------------------------------

export const commentButton = (post: Locator, options: { expanded?: boolean } = {}): Locator =>
  post.getByRole('button', { name: /^comments?$/i, ...options });

export const commentField = (post: Locator): Locator =>
  post.getByRole('textbox', { name: /add a comment/i });

export const sendButton = (post: Locator): Locator =>
  post.getByRole('button', { name: 'Post', exact: true });

export const noComments = (post: Locator): Locator => post.getByText(/no comments yet/i);

export const comments = (post: Locator): Locator =>
  post.getByRole('list', { name: /comments/i }).getByRole('listitem');

export const commentWith = (post: Locator, text: string): Locator =>
  comments(post).filter({ hasText: text });

export const deleteButton = (comment: Locator): Locator =>
  comment.getByRole('button', { name: /^delete\b/i });

/** The question before a comment is deleted. Its name has to say what it is about. */
export const deleteDialog = (page: Page): Locator =>
  page
    .getByRole('dialog', { name: /delete/i })
    .or(page.getByRole('alertdialog', { name: /delete/i }));

export const confirmButton = (dialog: Locator): Locator =>
  dialog.getByRole('button', { name: /^delete$/i });

export const cancelButton = (dialog: Locator): Locator =>
  dialog.getByRole('button', { name: /^cancel$/i });

/** Clicks "Delete" on a comment and waits for the question. */
export async function askToDelete(page: Page, comment: Locator): Promise<Locator> {
  await deleteButton(comment).click();
  const dialog = deleteDialog(page);
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Deletes a comment and confirms it, without waiting for the result. */
export async function confirmDelete(page: Page, comment: Locator): Promise<void> {
  await confirmButton(await askToDelete(page, comment)).click();
}

export const hasFocusInside = (element: Locator): Promise<boolean> =>
  element.evaluate((node) => node.contains(document.activeElement));

/**
 * Whether the focus is in the comments section of a post without comments. The section has no role
 * that a test could ask for, so it is the smallest part of the page that holds both the field and
 * the "No comments yet" text, or a part around that which is still smaller than the post.
 */
export async function hasFocusInEmptySection(post: Locator): Promise<boolean> {
  const field = await commentField(post).elementHandle();
  const text = await noComments(post).elementHandle();
  return post.evaluate(
    (article, [field, text]) => {
      const active = document.activeElement;
      let section = field?.parentElement ?? null;
      while (section && !section.contains(text)) section = section.parentElement;
      if (!active || !section || active === article || !article.contains(active)) return false;
      return section.contains(active) || active.contains(section);
    },
    [field, text] as const,
  );
}

export async function openComments(post: Locator): Promise<void> {
  await commentButton(post).click();
  await expect(commentButton(post, { expanded: true })).toBeVisible();
  await expect(commentField(post)).toBeVisible();
}

/** Writes a comment and clicks "Post", without waiting for the result. */
export async function submitComment(post: Locator, text: string): Promise<void> {
  await commentField(post).fill(text);
  await sendButton(post).click();
}

/** Waits until the post says that it has this many comments. */
export async function expectCount(post: Locator, count: number): Promise<void> {
  const line = post.getByText(/^view (all )?\d[\d,.]* comments?$/i);
  if (count === 0) {
    await expect(line).toHaveCount(0);
  } else {
    await expect(line).toHaveText(
      count === 1 ? /^view (all )?1 comments?$/i : new RegExp(`^view all ${count} comments$`, 'i'),
    );
  }
}

/** Waits until the open list has exactly these comments, from top to bottom. */
export async function expectComments(post: Locator, texts: string[]): Promise<void> {
  if (texts.length === 0) {
    await expect(noComments(post)).toBeVisible();
    await expect(comments(post)).toHaveCount(0);
  } else {
    // The texts alone would also match a longer list, so check the number of comments too.
    await expect(comments(post)).toHaveCount(texts.length);
    await expect(comments(post)).toContainText(texts);
    await expect(noComments(post)).toHaveCount(0);
  }
}

/** How far the drawn text reaches beyond the right edge of the post, in pixels (0 if it fits). */
export async function textOverflow(post: Locator, text: string): Promise<number> {
  const right = await commentWith(post, text)
    .getByText(text)
    .evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return range.getBoundingClientRect().right;
    });
  const box = await post.boundingBox();
  expect(box, 'the post is on the page').not.toBeNull();
  return box ? Math.max(0, right - (box.x + box.width)) : Number.POSITIVE_INFINITY;
}
