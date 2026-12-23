import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TrpcProvider } from '@/components/trpc/trpc-provider';
import { makePost } from '@/test/posts';
import { router } from '@/test/router';
import { callsTo, trpcData, trpcError } from '@/test/trpc';

import { PostFeed } from './post-feed';

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

const renderFeed = () =>
  render(
    <TrpcProvider>
      <PostFeed viewerId="u1" />
    </TrpcProvider>,
  );

describe('PostFeed', () => {
  it('says that posts are loading, then shows them in the order of the API', async () => {
    fetchMock.mockResolvedValue(
      trpcData([makePost({ caption: 'Newest' }), makePost({ caption: 'Older' })]),
    );
    renderFeed();

    expect(screen.getByRole('status')).toHaveTextContent('Loading posts');
    const articles = await screen.findAllByRole('article');
    expect(articles).toHaveLength(2);
    expect(articles[0]).toHaveTextContent('Newest');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(callsTo(fetchMock, '/api/trpc/posts.findAll')).toHaveLength(1);
  });

  it('measures ages from the moment the posts were loaded', async () => {
    const createdAt = new Date(Date.now() - 5 * 60_000 - 1000).toISOString();
    fetchMock.mockResolvedValue(trpcData([makePost({ createdAt })]));
    renderFeed();

    expect(await screen.findByText('5 minutes ago')).toBeInTheDocument();
  });

  it('says so when there are no posts', async () => {
    fetchMock.mockResolvedValue(trpcData([]));
    renderFeed();

    expect(await screen.findByText(/no posts yet/i)).toBeInTheDocument();
  });

  it('asks again after a server failure, then shows an error with a working "Try again"', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fetchMock.mockImplementation(() =>
      Promise.resolve(trpcError(500, 'INTERNAL_SERVER_ERROR', 'secret detail')),
    );
    renderFeed();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(screen.getByRole('alert')).toHaveTextContent('Could not load the posts.');
    expect(screen.queryByText(/secret detail/)).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(router.replace).not.toHaveBeenCalled();

    fetchMock.mockResolvedValue(trpcData([makePost({ caption: 'Back again' })]));
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('article')).toHaveTextContent('Back again');
  });

  it('goes to the sign-in page when the session is not valid, without asking again', async () => {
    fetchMock.mockResolvedValue(trpcError(401, 'UNAUTHORIZED'));
    renderFeed();

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login'));
    expect(router.refresh).toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
