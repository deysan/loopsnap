import type { Post } from '@repo/trpc/schemas';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TrpcProvider } from '@/components/trpc/trpc-provider';
import { SavedPosts } from '@/components/users/saved-posts';
import { makePost } from '@/test/posts';
import { scrollToEnd } from '@/test/scroll';
import { addressOf, callsTo, pageAt, trpcData, trpcError, trpcPage } from '@/test/trpc';

import { PostFeed } from './post-feed';
import { SAVE_FAILED_MESSAGE } from './toggle-error';

// Saving posts in the feed, and the list of saved ones, against a server that keeps them.

const SAVED = 'posts.getSavedPosts';
const SAVE = 'posts.savePost';

/** What the server stores. */
let posts: Post[];
/** Ids, the last one saved first. */
let saved: string[];
/** What happens to the next answers to a save, after the server has or has not stored it. */
let onSave: 'answer' | 'fail' | 'lose the answer';
/** Reading the saved posts fails. */
let isListLost: boolean;
let pageSize: number;
/** Set to hold the answers to saves back until `release` is called. */
let gate: Promise<void> | undefined;
let release: () => void;
/** The same for likes. */
let likeGate: Promise<void> | undefined;

const fetchMock = vi.fn<typeof fetch>();

const asRead = (post: Post): Post => ({ ...post, isSaved: saved.includes(post.id) });

async function answer(url: string, init?: RequestInit): Promise<Response> {
  if (url.includes(SAVED)) {
    if (isListLost) return trpcError(500, 'INTERNAL_SERVER_ERROR', 'secret detail');
    const input = new URL(url, 'http://localhost').searchParams.get('input') ?? '{}';
    const { cursor } = (JSON.parse(input) as Record<string, { cursor?: string }>)[0] ?? {};
    const all = saved.flatMap((id) => posts.filter((post) => post.id === id));
    return trpcData(
      pageAt(
        all.map((post) => asRead(post)),
        cursor,
        pageSize,
      ),
    );
  }
  if (url.includes('posts.findAll')) return trpcPage(posts.map((post) => asRead(post)));
  if (url.includes('comments.findByPostId')) return trpcPage([]);
  const { postId } = (
    JSON.parse(init?.body as string) as Record<string, { postId: string }>
  )[0] as { postId: string };
  if (url.includes('posts.likePost')) {
    await likeGate;
    posts = posts.map((post) =>
      post.id === postId ? { ...post, likes: post.likes + 1, isLiked: true } : post,
    );
    return trpcData({ isLiked: true });
  }
  if (!url.includes(SAVE)) throw new Error(`Unexpected request: ${url}`);
  await gate;
  if (onSave === 'fail') return trpcError(500, 'INTERNAL_SERVER_ERROR', 'secret detail');
  const isSaved = !saved.includes(postId);
  saved = isSaved ? [postId, ...saved] : saved.filter((id) => id !== postId);
  if (onSave === 'lose the answer') throw new TypeError('Failed to fetch');
  return trpcData({ isSaved });
}

beforeEach(() => {
  saved = [];
  onSave = 'answer';
  isListLost = false;
  pageSize = 24;
  gate = undefined;
  likeGate = undefined;
  // jsdom has no layout, so it cannot scroll.
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockImplementation((input, init) => answer(addressOf(input), init));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

const holdSaves = () => {
  gate = new Promise((resolve) => {
    release = resolve;
  });
};

/** The feed and the saved posts, one at a time, as on two pages with one cache. */
function Pages({ first }: { first: 'feed' | 'saved' }) {
  const [page, setPage] = useState(first);
  return (
    <>
      <button type="button" onClick={() => setPage(page === 'feed' ? 'saved' : 'feed')}>
        Other page
      </button>
      {page === 'feed' ? <PostFeed viewerId="ada" /> : <SavedPosts viewerId="ada" />}
    </>
  );
}

function open(first: 'feed' | 'saved') {
  render(
    <TrpcProvider>
      <Pages first={first} />
    </TrpcProvider>,
  );
  return userEvent.setup();
}

const goToOtherPage = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole('button', { name: 'Other page' }));

async function card(caption: string) {
  const text = await screen.findByText(caption, { exact: false });
  return within(text.closest('article') as HTMLElement);
}
const bookmark = async (caption: string) =>
  (await card(caption)).getByRole('button', { name: 'Save' });
const tile = (caption: string) => screen.queryByRole('button', { name: new RegExp(caption) });
const findTile = (caption: string) => screen.findByRole('button', { name: new RegExp(caption) });

const expectPressed = (button: HTMLElement, isPressed: boolean) =>
  waitFor(() => expect(button).toHaveAttribute('aria-pressed', String(isPressed)));

describe('saving a post in the feed', () => {
  const sunset = makePost({ caption: 'Sunset' });
  const harbour = makePost({ caption: 'Harbour' });

  beforeEach(() => {
    posts = [sunset, harbour];
  });

  it('shows at once, on this post only, and keeps the focus', async () => {
    holdSaves();
    const user = open('feed');
    const button = await bookmark('Sunset');
    button.focus();

    await user.keyboard('{Enter}');

    await expectPressed(button, true);
    expect(button).toHaveFocus();
    expect(await bookmark('Harbour')).toHaveAttribute('aria-pressed', 'false');
    expect(saved).toEqual([]);
    release();
    await waitFor(() => expect(saved).toEqual([sunset.id]));
    await expectPressed(button, true);
  });

  it('goes back and says so when it fails, without touching the like', async () => {
    onSave = 'fail';
    const user = open('feed');
    const button = await bookmark('Sunset');
    const heart = (await card('Sunset')).getByRole('button', { name: 'Like' });

    await user.click(heart);
    await user.click(button);

    expect(await (await card('Sunset')).findByRole('alert')).toHaveTextContent(SAVE_FAILED_MESSAGE);
    await expectPressed(button, false);
    await expectPressed(heart, true);
    expect((await card('Harbour')).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('ends as the last of two quick clicks wants it', async () => {
    holdSaves();
    const user = open('feed');
    const button = await bookmark('Sunset');

    await user.click(button);
    await user.click(button);
    release();

    await waitFor(() => expect(callsTo(fetchMock, SAVE)).toHaveLength(2));
    await expectPressed(button, false);
    await waitFor(() => expect(saved).toEqual([]));
  });

  it('shows a save whose answer got lost', async () => {
    onSave = 'lose the answer';
    const user = open('feed');
    const button = await bookmark('Sunset');

    await user.click(button);

    expect(await (await card('Sunset')).findByRole('alert')).toBeInTheDocument();
    await expectPressed(button, true);
  });

  it('is in the list of saved posts, also when that list was read before', async () => {
    const user = open('saved');
    expect(await screen.findByText('No saved posts')).toBeInTheDocument();
    await goToOtherPage(user);
    await user.click(await bookmark('Sunset'));
    await waitFor(() => expect(saved).toEqual([sunset.id]));
    await waitFor(() => expect(callsTo(fetchMock, 'posts.findAll')).toHaveLength(2));

    await goToOtherPage(user);

    // Not the old answer first.
    expect(screen.queryByText('No saved posts')).not.toBeInTheDocument();
    expect(await findTile('Sunset')).toBeInTheDocument();
  });

  it('comes into the open list when the save is slower than the reader', async () => {
    holdSaves();
    const user = open('feed');
    await user.click(await bookmark('Sunset'));
    await goToOtherPage(user);
    expect(await screen.findByText('No saved posts')).toBeInTheDocument();

    release();

    expect(await findTile('Sunset')).toBeInTheDocument();
  });

  it('does not leave the list loading for ever when the save interrupts it', async () => {
    holdSaves();
    const user = open('feed');
    await user.click(await bookmark('Sunset'));
    let answerList: (response: Response) => void = () => {};
    fetchMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answerList = resolve;
        }),
    );
    await goToOtherPage(user);
    expect(screen.getByRole('status')).toHaveTextContent('Loading saved posts');

    release();

    expect(await findTile('Sunset')).toBeInTheDocument();
    // The interrupted answer, from before the save, comes too late.
    answerList(trpcPage([]));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(tile('Sunset')).toBeInTheDocument();
  });
});

describe('with several changes on their way', () => {
  const sunset = makePost({ caption: 'Sunset' });
  const harbour = makePost({ caption: 'Harbour' });

  beforeEach(() => {
    posts = [sunset, harbour];
    saved = [harbour.id];
  });

  it('brings a new post into the open list when a like of a listed one settles last', async () => {
    let releaseLike: () => void = () => {};
    likeGate = new Promise((resolve) => {
      releaseLike = resolve;
    });
    holdSaves();
    const user = open('feed');
    await user.click((await card('Harbour')).getByRole('button', { name: 'Like' }));
    await user.click(await bookmark('Sunset'));
    await goToOtherPage(user);
    await findTile('Harbour');

    release();
    await waitFor(() => expect(saved).toHaveLength(2));
    await new Promise((resolve) => setTimeout(resolve, 50));
    releaseLike();

    expect(await findTile('Sunset')).toBeInTheDocument();
  });

  it('does not take a post away from its open dialog when another save settles', async () => {
    holdSaves();
    const user = open('feed');
    await user.click(await bookmark('Sunset'));
    await waitFor(() => expect(callsTo(fetchMock, SAVE)).toHaveLength(1));
    // Only that one is slow.
    gate = undefined;
    await goToOtherPage(user);
    await user.click(await findTile('Harbour'));
    const dialog = within(await screen.findByRole('dialog'));
    const button = dialog.getByRole('button', { name: 'Save' });
    await user.click(button);
    await expectPressed(button, false);
    await waitFor(() => expect(saved).toEqual([]));

    release();
    await waitFor(() => expect(saved).toEqual([sunset.id]));
    await new Promise((resolve) => setTimeout(resolve, 50));
    await expectPressed(button, false);

    await user.click(button);
    await expectPressed(button, true);
    await waitFor(() => expect(saved).toEqual([harbour.id, sunset.id]));
    await user.keyboard('{Escape}');
    expect(await findTile('Sunset')).toBeInTheDocument();
    expect(await findTile('Harbour')).toBeInTheDocument();
  });

  it('reads the list again when the answer gets lost after the dialog has closed', async () => {
    onSave = 'lose the answer';
    holdSaves();
    const user = open('saved');
    await user.click(await findTile('Harbour'));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Save' }),
    );
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    release();

    await waitFor(() => expect(saved).toEqual([]));
    await waitFor(() => expect(callsTo(fetchMock, SAVED)).toHaveLength(2));
    expect(await screen.findByText('No saved posts')).toBeInTheDocument();
    await waitFor(() => expect(tile('Harbour')).not.toBeInTheDocument());
  });
});

describe('SavedPosts', () => {
  const sunset = makePost({ caption: 'Sunset', author: 'Grace Hopper' });
  const harbour = makePost({ caption: 'Harbour' });

  beforeEach(() => {
    posts = [sunset, harbour];
    saved = [harbour.id, sunset.id];
  });

  const inDialog = async () => within(await screen.findByRole('dialog'));

  it('shows the posts in the order of the API', async () => {
    open('saved');

    await findTile('Harbour');
    const names = screen
      .getAllByRole('button', { name: /comments:/ })
      .map((button) => button.getAttribute('aria-label'));
    expect(names).toEqual(['0 likes, 0 comments: Harbour', '0 likes, 0 comments: Sunset']);
  });

  it('never calls a failure "no saved posts", and offers a working "Try again"', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    isListLost = true;
    open('saved');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load your saved posts.');
    expect(screen.queryByText(/no saved posts|secret detail/i)).not.toBeInTheDocument();

    isListLost = false;
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await findTile('Sunset')).toBeInTheDocument();
  });

  it('lets a post be taken out and put back in the open dialog', async () => {
    const user = open('saved');
    await user.click(await findTile('Sunset'));
    const dialog = await inDialog();
    const button = dialog.getByRole('button', { name: 'Save' });
    expect(button).toHaveAttribute('aria-pressed', 'true');

    await user.click(button);
    await waitFor(() => expect(saved).toEqual([harbour.id]));
    await expectPressed(button, false);
    // A like still counts there, though the post is not in the server's list any more.
    await user.click(dialog.getByRole('button', { name: 'Like' }));
    expect(await dialog.findByText('1 like')).toBeInTheDocument();
    await waitFor(() => expect(posts[0]?.isLiked).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(dialog.getByText('1 like')).toBeInTheDocument();
    await expectPressed(button, false);

    await user.click(button);
    await waitFor(() => expect(saved).toEqual([sunset.id, harbour.id]));
    await expectPressed(button, true);
    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(tile('Sunset')).toBeInTheDocument();
  });

  it('has the post no more after closing, and keeps the focus in the list', async () => {
    saved = [sunset.id];
    const user = open('saved');
    await user.click(await findTile('Sunset'));
    await user.click((await inDialog()).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved).toEqual([]));

    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const empty = screen.getByText('No saved posts');
    await waitFor(() => expect(document.activeElement).toContainElement(empty));
    expect(document.body).not.toHaveFocus();
    await waitFor(() => expect(callsTo(fetchMock, SAVED)).toHaveLength(2));
  });

  it('keeps the post when taking it out fails', async () => {
    onSave = 'fail';
    const user = open('saved');
    await user.click(await findTile('Sunset'));
    const dialog = await inDialog();
    await user.click(dialog.getByRole('button', { name: 'Save' }));

    expect(await dialog.findByRole('alert')).toHaveTextContent(SAVE_FAILED_MESSAGE);
    await expectPressed(dialog.getByRole('button', { name: 'Save' }), true);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(tile('Sunset')).toBeInTheDocument();
  });

  it('says that a post is back when taking it out fails after the dialog has closed', async () => {
    onSave = 'fail';
    holdSaves();
    const user = open('saved');
    await user.click(await findTile('Sunset'));
    await user.click((await inDialog()).getByRole('button', { name: 'Save' }));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(tile('Sunset')).not.toBeInTheDocument());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    release();
    expect(await findTile('Sunset')).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent(SAVE_FAILED_MESSAGE);

    // Gone with the next look at a post, which did not fail.
    await user.click(await findTile('Harbour'));
    expect((await inDialog()).queryByRole('alert')).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('does not repeat in the tab what the dialog has said', async () => {
    onSave = 'fail';
    const user = open('saved');
    await user.click(await findTile('Sunset'));
    const dialog = await inDialog();
    await user.click(dialog.getByRole('button', { name: 'Save' }));
    await dialog.findByRole('alert');
    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('is not called empty while more posts can be loaded', async () => {
    pageSize = 1;
    const user = open('saved');
    await user.click(await findTile('Harbour'));
    holdSaves();
    await user.click((await inDialog()).getByRole('button', { name: 'Save' }));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(tile('Harbour')).not.toBeInTheDocument();
    expect(screen.queryByText('No saved posts')).not.toBeInTheDocument();

    await waitFor(() => expect(scrollToEnd()).toBe(true));
    expect(await findTile('Sunset')).toBeInTheDocument();
    release();
    await waitFor(() => expect(saved).toEqual([sunset.id]));
    expect(await findTile('Sunset')).toBeInTheDocument();
  });

  it('says it also when another post was opened before the answer', async () => {
    onSave = 'fail';
    holdSaves();
    const user = open('saved');
    await user.click(await findTile('Sunset'));
    await user.click((await inDialog()).getByRole('button', { name: 'Save' }));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(await findTile('Harbour'));
    await inDialog();
    release();
    await new Promise((resolve) => setTimeout(resolve, 50));
    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('alert')).toHaveTextContent(SAVE_FAILED_MESSAGE);
    expect(tile('Sunset')).toBeInTheDocument();
  });
});
