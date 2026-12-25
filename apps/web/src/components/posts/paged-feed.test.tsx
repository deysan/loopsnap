import type { Post } from '@repo/trpc/schemas';
import { onlineManager } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TrpcProvider } from '@/components/trpc/trpc-provider';
import { makePost } from '@/test/posts';
import { router } from '@/test/router';
import { scrollToEnd } from '@/test/scroll';
import { addressOf, pageAt, trpcData, trpcError } from '@/test/trpc';

import { PostFeed } from './post-feed';

const SIZE = 2;

/** What the server stores, the newest first. */
let posts: Post[];
/** The cursors the feed was asked for; undefined for the first page. */
let asked: (string | undefined)[];
/** Runs before a page is answered: a test can wait, or answer something else. */
let beforePage: (cursor: string | undefined) => Promise<Response | void> | Response | void;
let onLike: () => Promise<Response> | Response;

const fetchMock = vi.fn<typeof fetch>();
const connectionLost = () => Promise.reject(new TypeError('Failed to fetch'));
const like = () => {
  posts = posts.map((post) =>
    post.caption === 'Third' ? { ...post, isLiked: true, likes: 1 } : post,
  );
};

beforeEach(() => {
  posts = ['First', 'Second', 'Third', 'Fourth', 'Fifth'].map((caption) => makePost({ caption }));
  asked = [];
  beforePage = () => {};
  onLike = () => {
    like();
    return trpcData({ isLiked: true });
  };
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockImplementation(async (address, init) => {
    const url = new URL(addressOf(address), 'http://localhost');
    if (init?.method === 'POST') return onLike();
    const input = url.searchParams.get('input');
    const { cursor } = (JSON.parse(input ?? '{}') as Record<string, { cursor?: string }>)[0] ?? {};
    asked.push(cursor);
    // Read first: a slow answer has what was there when it was asked for.
    const page = pageAt(posts, cursor, SIZE);
    return (await beforePage(cursor)) ?? trpcData(page);
  });
});

afterEach(() => {
  onlineManager.setOnline(true);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

const captions = () =>
  screen
    .getAllByRole('article')
    .map((article) => /First|Second|Third|Fourth|Fifth/.exec(article.textContent)?.[0]);
const shows = (...expected: string[]) => waitFor(() => expect(captions()).toEqual(expected));
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

async function openFeed() {
  render(
    <TrpcProvider>
      <PostFeed viewerId="u1" />
    </TrpcProvider>,
  );
  await screen.findAllByRole('article');
}

/** Scrolls as soon as the list waits for it. */
const loadNext = () => waitFor(() => expect(scrollToEnd()).toBe(true));

const heartOfThird = () => {
  const article = screen
    .getAllByRole('article')
    .find(({ textContent }) => textContent.includes('Third'));
  return within(article as HTMLElement).getByRole('button', { name: 'Like' });
};

describe('PostFeed with several pages', () => {
  it('loads a page each time the end comes into view, until there is no more', async () => {
    await openFeed();
    await shows('First', 'Second');
    await settle();
    expect(asked).toEqual([undefined]);

    await loadNext();
    await shows('First', 'Second', 'Third', 'Fourth');
    await loadNext();
    await shows('First', 'Second', 'Third', 'Fourth', 'Fifth');

    expect(asked).toEqual([undefined, '2', '4']);
    expect(scrollToEnd()).toBe(false);
  });

  it('says that more is loading, and asks once however much is scrolled', async () => {
    let answer = () => {};
    beforePage = (cursor) =>
      cursor ? new Promise<void>((resolve) => (answer = resolve)) : undefined;
    await openFeed();
    await loadNext();

    expect(await screen.findByRole('status')).toHaveTextContent('Loading more');
    expect(scrollToEnd()).toBe(false);
    answer();
    await shows('First', 'Second', 'Third', 'Fourth');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(asked).toEqual([undefined, '2']);
  });

  it('keeps the posts when the next page fails, and goes on with "Try again" by keyboard', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    beforePage = (cursor) =>
      cursor ? trpcError(500, 'INTERNAL_SERVER_ERROR', 'secret detail') : undefined;
    await openFeed();
    await loadNext();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(screen.getByRole('alert')).toHaveTextContent('Could not load more posts.');
    expect(screen.queryByText(/secret detail/)).not.toBeInTheDocument();
    expect(captions()).toEqual(['First', 'Second']);
    // Not again by itself, or a broken server would be asked for ever.
    expect(scrollToEnd()).toBe(false);

    beforePage = () => {};
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    screen.getByRole('button', { name: 'Try again' }).focus();
    await user.keyboard('{Enter}');

    await shows('First', 'Second', 'Third', 'Fourth');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(document.body).not.toHaveFocus();
    await loadNext();
    await shows('First', 'Second', 'Third', 'Fourth', 'Fifth');
  });

  it('says so when the browser is offline, instead of just ending', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await openFeed();
    beforePage = connectionLost;
    act(() => onlineManager.setOnline(false));
    await loadNext();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(screen.getByRole('alert')).toHaveTextContent('Could not load more posts.');

    beforePage = () => {};
    act(() => onlineManager.setOnline(true));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    await loadNext();
    await shows('First', 'Second', 'Third', 'Fourth');
  });

  it('goes to the sign-in page when the session ends between two pages', async () => {
    beforePage = (cursor) => (cursor ? trpcError(401, 'UNAUTHORIZED') : undefined);
    await openFeed();
    await loadNext();

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps the focus when a feed that did not load is tried again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    beforePage = () => trpcError(500, 'INTERNAL_SERVER_ERROR');
    render(
      <TrpcProvider>
        <PostFeed viewerId="u1" />
      </TrpcProvider>,
    );
    await vi.advanceTimersByTimeAsync(10_000);
    beforePage = () => {};
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    screen.getByRole('button', { name: 'Try again' }).focus();
    await user.keyboard('{Enter}');

    await shows('First', 'Second');
    expect(document.body).not.toHaveFocus();
  });
});

describe('a like of a post on the second page', () => {
  const openSecondPage = async () => {
    await openFeed();
    await loadNext();
    await shows('First', 'Second', 'Third', 'Fourth');
    return userEvent.setup();
  };
  const isLiked = (is: boolean) =>
    waitFor(() => expect(heartOfThird()).toHaveAttribute('aria-pressed', String(is)));

  it('stays, even when nothing can be read again', async () => {
    const user = await openSecondPage();
    beforePage = connectionLost;
    await user.click(heartOfThird());

    await waitFor(() => expect(posts[2]?.isLiked).toBe(true));
    await settle();
    await isLiked(true);
    await shows('First', 'Second', 'Third', 'Fourth');
  });

  it('shows up after all when its answer got lost', async () => {
    const user = await openSecondPage();
    onLike = () => {
      like();
      return connectionLost();
    };
    await user.click(heartOfThird());

    await waitFor(() => expect(asked).toEqual([undefined, '2', undefined, '2']));
    await isLiked(true);
  });

  it('is not undone by a page that was on its way, and that page still comes', async () => {
    const user = await openSecondPage();
    let answer = () => {};
    beforePage = (cursor) =>
      cursor === '4' ? new Promise<void>((resolve) => (answer = resolve)) : undefined;
    await loadNext();
    await screen.findByRole('status');
    beforePage = () => {};
    await user.click(heartOfThird());
    await waitFor(() => expect(asked).toEqual([undefined, '2', '4', undefined, '2']));
    answer();
    await settle();

    await isLiked(true);
    await loadNext();
    await shows('First', 'Second', 'Third', 'Fourth', 'Fifth');
    await isLiked(true);
  });
});
