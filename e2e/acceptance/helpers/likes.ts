import { expect, type APIRequestContext, type APIResponse, type Locator } from '@playwright/test';

import { WEB_URL } from '../../support/urls.ts';

// Helpers for likes, as a user sees them in the feed and as a developer sees them in the posts API
// (Epic 8). Locators use only roles, labels and text.

// --- The posts API --------------------------------------------------------------------------

export interface FeedPost {
  id: string;
  caption: string;
  likes: number;
  isLiked: boolean;
}

/** Likes a post, or takes the like back. `data` is the raw request body, so it can be wrong. */
export const sendLike = (
  request: APIRequestContext,
  data: Record<string, unknown>,
): Promise<APIResponse> =>
  request.post('/api/trpc/posts.likePost', { data, headers: { Origin: WEB_URL } });

/** Finds the post with this caption anywhere in a JSON answer. */
function findPost(value: unknown, caption: string): object | null {
  if (typeof value !== 'object' || value === null) return null;
  if ('caption' in value && value.caption === caption) return value;
  for (const child of Object.values(value)) {
    const found = findPost(child, caption);
    if (found) return found;
  }
  return null;
}

/** The post with this caption in the feed that the user of this request context reads. */
export async function readPost(request: APIRequestContext, caption: string): Promise<FeedPost> {
  const response = await request.get('/api/trpc/posts.findAll');
  expect(response.status()).toBe(200);
  const post = findPost(await response.json(), caption);
  expect(post, `the feed has the post "${caption}"`).not.toBeNull();
  return post as FeedPost;
}

export async function expectLikes(
  request: APIRequestContext,
  caption: string,
  expected: { likes: number; isLiked: boolean },
): Promise<void> {
  const { likes, isLiked } = await readPost(request, caption);
  expect({ likes, isLiked }).toEqual(expected);
}

// --- The feed -------------------------------------------------------------------------------

/** The heart button of a post, liked or not. */
export const heart = (post: Locator): Locator =>
  post.getByRole('button', { name: /^(like|liked|unlike)$/i });

/** The heart button only while the post is liked: announced as pressed, or named "Unlike". */
const likedHeart = (post: Locator): Locator =>
  post
    .getByRole('button', { name: /^liked?$/i, pressed: true })
    .or(post.getByRole('button', { name: /^unlike$/i }));

const likesLine = (post: Locator): Locator => post.getByText(/^\d[\d,.]*\s+likes?$/i);

/** Waits until the post shows this number of likes and is liked, or not, by the current user. */
export async function expectShown(
  post: Locator,
  expected: { likes: number; isLiked: boolean },
): Promise<void> {
  await expect(heart(post)).toBeVisible();
  await expect(likedHeart(post)).toHaveCount(expected.isLiked ? 1 : 0);
  await expect(likesLine(post)).toHaveText(
    expected.likes === 1 ? /^1 like$/i : new RegExp(`^${expected.likes} likes$`, 'i'),
  );
}

/** What the post shows at this moment, without waiting for anything. */
export async function shownLikes(post: Locator): Promise<{ likes: number; isLiked: boolean }> {
  return {
    likes: Number.parseInt(await likesLine(post).innerText(), 10),
    isLiked: (await likedHeart(post).count()) === 1,
  };
}
