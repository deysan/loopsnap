import type { Post } from '@repo/trpc/schemas';
import { useQuery } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TrpcProvider } from '@/components/trpc/trpc-provider';
import { OFFLINE_MESSAGE, SESSION_ENDED_MESSAGE } from '@/lib/api-messages';
import { useTRPC } from '@/lib/trpc/client';
import { makePost } from '@/test/posts';
import { router } from '@/test/router';
import { scrollToEnd } from '@/test/scroll';
import { addressOf, callsTo, pageOf, trpcData, trpcError, trpcPage } from '@/test/trpc';

import { CREATE_POST_FAILED_MESSAGE, CreatePost } from './create-post';
import { PostFeed } from './post-feed';

const KEY = '0193b6a0-7c1e-4000-8000-1a2b3c4d5e6f.webp';
const older = makePost({ caption: 'Older post' });
const created = makePost({ caption: 'Fresh post' });

const fetchMock = vi.fn<typeof fetch>();

/** A small backend: the feed, the upload and `posts.create`, each replaceable per test. */
type Backend = Record<'feed' | 'profile' | 'upload' | 'create', () => Promise<Response>>;

function backend(overrides: Partial<Backend> = {}): void {
  const answers: Backend = {
    feed: () => Promise.resolve(trpcPage([older])),
    profile: () => Promise.resolve(trpcError(404, 'NOT_FOUND')),
    upload: () =>
      Promise.resolve(Response.json({ key: KEY, url: `/api/uploads/${KEY}` }, { status: 201 })),
    create: () => Promise.resolve(trpcData(created)),
    ...overrides,
  };
  fetchMock.mockImplementation((input) => {
    const url = addressOf(input);
    if (url.includes('/api/upload/image')) return answers.upload();
    if (url.includes('posts.create')) return answers.create();
    if (url.includes('animations.list')) return Promise.resolve(trpcPage([]));
    if (url.includes('users.getUserProfile')) return answers.profile();
    if (url.includes('posts.findAll')) return answers.feed();
    throw new Error(`Unexpected request: ${url}`);
  });
}

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
  // jsdom has no object URLs.
  vi.stubGlobal(
    'URL',
    Object.assign(URL, { createObjectURL: () => 'blob:test/photo', revokeObjectURL: vi.fn() }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

/** Reads the profile alone: the small backend answers one call per request. */
function PostCount() {
  const { data } = useQuery(useTRPC().users.getUserProfile.queryOptions({ userId: 'u1' }));
  return <p>{data ? `${data.postCount} posts` : null}</p>;
}

/** Opens the dashboard's feed and dialog, fills the dialog in and presses "Share". */
async function share({
  feedLoaded = true,
  beside = <PostFeed viewerId="u1" />,
  caption = '  Fresh post ',
} = {}) {
  const user = userEvent.setup();
  render(
    <TrpcProvider>
      {beside}
      <CreatePost />
    </TrpcProvider>,
  );
  if (feedLoaded) await screen.findByRole('article');
  await user.click(screen.getByRole('button', { name: 'Create post' }));
  const dialog = await screen.findByRole('dialog');
  const photo = new File([new Uint8Array(10)], 'photo.png', { type: 'image/png' });
  await user.upload(within(dialog).getByLabelText('Photo file'), photo);
  await user.type(within(dialog).getByLabelText('Caption'), caption);
  await user.click(within(dialog).getByRole('button', { name: 'Share' }));
  return dialog;
}

const captions = () => screen.getAllByRole('article').map((article) => article.textContent);

describe('CreatePost', () => {
  it('creates the post with the uploaded photo and the trimmed caption', async () => {
    backend();
    await share();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    const call = fetchMock.mock.calls.find(([input]) => addressOf(input).includes('posts.create'));
    expect(call?.[1]?.method).toBe('POST');
    expect(JSON.parse(call?.[1]?.body as string)).toEqual({
      0: { image: KEY, caption: 'Fresh post' },
    });
  });

  it('shares a photo with a caption of spaces as a post without a caption', async () => {
    const bare = makePost({ author: 'Grace Hopper', caption: '' });
    let isCreated = false;
    backend({
      feed: () => Promise.resolve(trpcPage(isCreated ? [bare, older] : [older])),
      create: () => {
        isCreated = true;
        return Promise.resolve(trpcData(bare));
      },
    });
    await share({ caption: '   ' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    const call = fetchMock.mock.calls.find(([input]) => addressOf(input).includes('posts.create'));
    expect(JSON.parse(call?.[1]?.body as string)).toEqual({ 0: { image: KEY, caption: '' } });
    expect(
      screen.getAllByRole('article').map((article) => article.getAttribute('aria-label')),
    ).toEqual(['Post by Grace Hopper', 'Post by Ada Lovelace']);
  });

  it('shows the new post on top at once, before the feed has loaded again', async () => {
    let feedCalls = 0;
    let finishRefetch: (posts: Post[]) => void = () => {};
    backend({
      feed: () => {
        feedCalls += 1;
        if (feedCalls === 1) return Promise.resolve(trpcPage([older]));
        return new Promise((resolve) => {
          finishRefetch = (posts) => resolve(trpcPage(posts));
        });
      },
    });
    await share();

    await waitFor(() => expect(screen.getAllByRole('article', { hidden: true })).toHaveLength(2));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(captions()).toEqual([
      expect.stringContaining('Fresh post'),
      expect.stringContaining('Older post'),
    ]);

    // The refetch then brings what others posted meanwhile, and the new post is not doubled.
    await waitFor(() => expect(feedCalls).toBe(2));
    finishRefetch([makePost({ caption: 'By someone else' }), created, older]);
    await waitFor(() => expect(screen.getAllByRole('article')).toHaveLength(3));
    expect(captions()[0]).toContain('By someone else');
  });

  it.each([
    [
      'a refused post',
      () => Promise.resolve(trpcError(400, 'BAD_REQUEST')),
      CREATE_POST_FAILED_MESSAGE,
    ],
    [
      'a server failure',
      () => Promise.resolve(trpcError(500, 'INTERNAL_SERVER_ERROR')),
      CREATE_POST_FAILED_MESSAGE,
    ],
    ['a lost connection', () => Promise.reject(new TypeError('Failed to fetch')), OFFLINE_MESSAGE],
  ])('keeps the dialog and the caption after %s', async (_name, create, message) => {
    backend({ create });
    const dialog = await share();

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
    expect(within(dialog).getByLabelText('Caption')).toHaveValue('  Fresh post ');
    // Sent once: a repeated create could store the post twice.
    expect(callsTo(fetchMock, 'posts.create')).toHaveLength(1);
    expect(screen.getAllByRole('article', { hidden: true })).toHaveLength(1);
  });

  it('counts the new post on the profile of its author', async () => {
    let postCount = 1;
    const numbers = { postCount, followerCount: 0, followingCount: 0, isFollowing: false };
    const ada = { id: 'u1', name: 'Ada', image: null, bio: null, website: null, ...numbers };
    backend({
      profile: () => Promise.resolve(trpcData({ ...ada, postCount })),
      create: () => {
        postCount = 2;
        return Promise.resolve(trpcData(created));
      },
    });
    await share({ feedLoaded: false, beside: <PostCount /> });

    expect(await screen.findByText('2 posts')).toBeInTheDocument();
  });

  it('does not create a post when the upload fails', async () => {
    backend({ upload: () => Promise.resolve(Response.json({ message: 'Bad' }, { status: 400 })) });
    const dialog = await share();

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Bad');
    expect(callsTo(fetchMock, 'posts.create')).toHaveLength(0);
  });

  it.each<[string, Partial<Backend>]>([
    [
      'the upload',
      { upload: () => Promise.resolve(Response.json({ message: 'No' }, { status: 401 })) },
    ],
    ['posts.create', { create: () => Promise.resolve(trpcError(401, 'UNAUTHORIZED')) }],
  ])('goes to the sign-in page when %s answers 401', async (_name, answers) => {
    backend(answers);
    const dialog = await share();

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login'));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(SESSION_ENDED_MESSAGE);
  });

  it('asks for the feed again when the first request was still running', async () => {
    let feedCalls = 0;
    let finishFirst: () => void = () => {};
    backend({
      feed: () => {
        feedCalls += 1;
        if (feedCalls > 1) return Promise.resolve(trpcPage([created, older]));
        return new Promise((resolve) => {
          finishFirst = () => resolve(trpcPage([older]));
        });
      },
    });
    await share({ feedLoaded: false });

    await waitFor(() => expect(feedCalls).toBe(2));
    // The late answer was read before the post existed; it must not replace the newer one.
    finishFirst();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(captions()).toHaveLength(2));
    expect(captions()[0]).toContain('Fresh post');
  });

  it('shows the post once when the feed already brought it in', async () => {
    let feedCalls = 0;
    backend({
      feed: () => {
        feedCalls += 1;
        // The refetch after sharing never answers, so the test sees the merged cache.
        return feedCalls === 1
          ? Promise.resolve(trpcPage([created, older]))
          : new Promise(() => {});
      },
    });
    await share({ feedLoaded: false });

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(feedCalls).toBe(2));
    expect(captions()).toHaveLength(2);
  });

  it('keeps the new post on top when more pages are loaded after the refresh', async () => {
    const pages = { first: pageOf([older], 'next'), second: makePost({ caption: 'Oldest post' }) };
    let isShared = false;
    let finishRefresh: () => void = () => {};
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>((input, init) => {
        const url = decodeURIComponent(addressOf(input));
        if (!url.includes('posts.findAll')) {
          isShared ||= url.includes('posts.create');
          return fetchMock(input, init);
        }
        if (url.includes('"cursor":"next"')) return Promise.resolve(trpcPage([pages.second]));
        if (!isShared) return Promise.resolve(trpcData(pages.first));
        return new Promise((resolve) => {
          finishRefresh = () => resolve(trpcData(pageOf([created, older], 'next')));
        });
      }),
    );
    backend();
    await share();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    // No other page is asked for while the refresh runs: it would work on the old pages.
    expect(scrollToEnd()).toBe(false);
    expect(captions()[0]).toContain('Fresh post');
    finishRefresh();
    await waitFor(() => expect(scrollToEnd()).toBe(true));
    await waitFor(() => expect(captions()).toHaveLength(3));
    expect(captions()[0]).toContain('Fresh post');
    expect(captions()[2]).toContain('Oldest post');
  });
});
