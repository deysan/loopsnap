import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TrpcProvider } from '@/components/trpc/trpc-provider';
import { makePost } from '@/test/posts';
import { callsTo, trpcData, trpcError } from '@/test/trpc';

import { ProfileTabs } from './profile-tabs';

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

const renderTabs = (viewerId = 'alan') =>
  render(
    <TrpcProvider>
      <ProfileTabs user={{ id: 'grace', name: 'Grace' }} viewerId={viewerId} />
    </TrpcProvider>,
  );

describe('ProfileTabs', () => {
  it("shows the user's posts in the order of the API, with their numbers in the name", async () => {
    fetchMock.mockResolvedValue(
      trpcData([
        { ...makePost({ caption: 'Newest' }), likes: 1, comments: 2 },
        makePost({ caption: 'Older' }),
      ]),
    );
    renderTabs();

    expect(screen.getByRole('tab', { name: 'Posts' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('Loading posts');
    expect(await screen.findByRole('button', { name: /Newest/ })).toBeInTheDocument();
    expect(
      screen.getAllByRole('button').map((button) => button.getAttribute('aria-label')),
    ).toEqual(['1 like, 2 comments: Newest', '0 likes, 0 comments: Older']);
    const [address] = callsTo(fetchMock, 'posts.findAll');
    expect(decodeURIComponent(address ?? '')).toContain('{"userId":"grace"}');
  });

  it('says that there is nothing yet, and changes the tab by mouse and by arrow key', async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation(() => Promise.resolve(trpcData([])));
    renderTabs('grace');
    expect(await screen.findByText('No posts yet')).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Saved' }));
    expect(await screen.findByText('No saved posts')).toBeInTheDocument();
    expect(screen.queryByText('No posts yet')).not.toBeInTheDocument();

    await user.keyboard('{ArrowLeft}');
    expect(await screen.findByText('No posts yet')).toBeInTheDocument();
    expect(screen.queryByText('No saved posts')).not.toBeInTheDocument();
  });

  it("has no saved posts on another user's profile, and does not ask for them", async () => {
    fetchMock.mockResolvedValue(trpcData([]));
    renderTabs();
    expect(await screen.findByText('No posts yet')).toBeInTheDocument();

    expect(screen.getAllByRole('tab')).toHaveLength(1);
    expect(callsTo(fetchMock, 'getSavedPosts')).toEqual([]);
  });

  it('never calls a failure "no posts", and offers a working "Try again"', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fetchMock.mockImplementation(() =>
      Promise.resolve(trpcError(500, 'INTERNAL_SERVER_ERROR', 'secret detail')),
    );
    renderTabs();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(screen.getByRole('alert')).toHaveTextContent('Could not load the posts.');
    expect(screen.queryByText(/no posts yet|secret detail/i)).not.toBeInTheDocument();

    fetchMock.mockResolvedValue(trpcData([makePost({ caption: 'Back again' })]));
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('button', { name: /Back again/ })).toBeInTheDocument();
  });
});
