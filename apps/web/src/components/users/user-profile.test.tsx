import type { UserProfile as Profile } from '@repo/trpc/schemas';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TrpcProvider } from '@/components/trpc/trpc-provider';
import { router } from '@/test/router';
import { addressOf, callsTo, trpcData, trpcError, trpcPage } from '@/test/trpc';

import { FOLLOW_FAILED_MESSAGE } from './follow-button';
import { UserProfile } from './user-profile';

const fetchMock = vi.fn<typeof fetch>();

const grace: Profile = {
  id: 'grace',
  name: 'Grace Hopper',
  image: null,
  bio: null,
  website: null,
  postCount: 2,
  followerCount: 0,
  followingCount: 0,
  isFollowing: false,
};

/** What the backend holds: reads answer with it. */
let stored: Profile;
/** Answers follow and unfollow; by default it does what is asked. */
let answerChange: (follow: boolean) => Promise<Response>;

function store(follow: boolean): Promise<Response> {
  stored = { ...stored, isFollowing: follow, followerCount: follow ? 1 : 0 };
  return Promise.resolve(trpcData({ isFollowing: follow }));
}

beforeEach(() => {
  stored = grace;
  answerChange = store;
  fetchMock.mockImplementation((input) => {
    const address = addressOf(input);
    if (address.includes('users.follow')) return answerChange(true);
    if (address.includes('users.unfollow')) return answerChange(false);
    if (address.includes('posts.findAll')) return Promise.resolve(trpcPage([]));
    return Promise.resolve(trpcData(stored));
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

const renderProfile = (viewerId = 'alan') =>
  render(
    <TrpcProvider>
      <UserProfile userId="grace" viewerId={viewerId} />
    </TrpcProvider>,
  );

const button = (name: 'Follow' | 'Following') => screen.findByRole('button', { name });

describe('UserProfile', () => {
  it('says that it is loading, then shows who the user is', async () => {
    stored = { ...grace, bio: 'Line one\nLine two', website: 'https://grace.example/' };
    renderProfile();

    expect(screen.getByRole('status')).toHaveTextContent('Loading profile');
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Grace Hopper');
    expect(screen.getByRole('img', { name: "Grace Hopper's profile picture" })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Posts' })).toBeInTheDocument();
    expect(await screen.findByText('No posts yet')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      '2 posts',
      '0 followers',
      '0 following',
    ]);
    expect(screen.getByText(/Line one/).textContent).toBe('Line one\nLine two');
    const website = screen.getByRole('link', { name: 'https://grace.example/' });
    expect(website).toHaveAttribute('href', 'https://grace.example/');
    expect(website).toHaveAttribute('target', '_blank');
    expect(website).toHaveAttribute('rel', expect.stringContaining('noopener'));
  });

  it('counts one without a plural', async () => {
    stored = { ...grace, postCount: 1, followerCount: 1, followingCount: 1 };
    renderProfile();

    expect(await screen.findByText('1 post')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit profile' })).not.toBeInTheDocument();
    expect(screen.getByText('1 follower')).toBeInTheDocument();
    expect(screen.getByText('1 following')).toBeInTheDocument();
  });

  it('offers "Edit profile" instead of "Follow" on the own profile only', async () => {
    renderProfile('grace');

    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(screen.getAllByRole('button').map(({ textContent }) => textContent)).toEqual([
      'Edit profile',
      '0 followers',
      '0 following',
    ]);
  });

  it.each([
    ['nobody has the id', trpcError(404, 'NOT_FOUND')],
    ['the address holds something that cannot be an id', trpcError(400, 'BAD_REQUEST')],
  ])('says that the user was not found when %s, without asking again', async (_name, answer) => {
    fetchMock.mockResolvedValue(answer);
    renderProfile();

    expect(await screen.findByRole('heading', { name: 'User not found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to home' })).toHaveAttribute('href', '/');
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('shows a failure that is not "not found", with a working "Try again"', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fetchMock.mockImplementation(() =>
      Promise.resolve(trpcError(500, 'INTERNAL_SERVER_ERROR', 'secret detail')),
    );
    renderProfile();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(screen.getByRole('alert')).toHaveTextContent('Could not load this profile.');
    expect(screen.queryByText(/not found|secret detail/i)).not.toBeInTheDocument();

    fetchMock.mockImplementation(() => Promise.resolve(trpcData(grace)));
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Grace Hopper');
  });
});

describe('following from the profile', () => {
  it('shows the follow after the answer, keeps the focus, and takes it back', async () => {
    const user = userEvent.setup();
    let answer = () => {};
    answerChange = (follow) =>
      new Promise((resolve) => {
        answer = () => resolve(store(follow));
      });
    renderProfile();

    await user.click(await button('Follow'));
    expect(screen.getByText('0 followers')).toBeInTheDocument();
    expect(await button('Follow')).toHaveAttribute('aria-busy', 'true');
    answer();

    expect(await button('Following')).toHaveFocus();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Following' })).toHaveAttribute(
        'aria-busy',
        'false',
      ),
    );
    expect(screen.getByText('1 follower')).toBeInTheDocument();
    // Read again as well, so the page ends with what the server has.
    await waitFor(() => expect(callsTo(fetchMock, 'getUserProfile')).toHaveLength(2));

    await user.click(await button('Following'));
    answer();

    expect(await button('Follow')).toBeInTheDocument();
    expect(screen.getByText('0 followers')).toBeInTheDocument();
  });

  it('shows what the server stored even when the profile cannot be read again', async () => {
    const user = userEvent.setup();
    renderProfile();
    const follow = await button('Follow');
    fetchMock.mockImplementation((input) =>
      addressOf(input).includes('users.follow')
        ? Promise.resolve(trpcData({ isFollowing: true }))
        : Promise.resolve(trpcError(500, 'INTERNAL_SERVER_ERROR')),
    );

    await user.click(follow);

    expect(await button('Following')).toBeInTheDocument();
    expect(screen.getByText('1 follower')).toBeInTheDocument();
  });

  it('counts a double click once', async () => {
    const user = userEvent.setup();
    let answer = () => {};
    answerChange = (follow) =>
      new Promise((resolve) => {
        answer = () => resolve(store(follow));
      });
    renderProfile();

    await user.dblClick(await button('Follow'));
    answer();

    expect(await button('Following')).toBeInTheDocument();
    expect(callsTo(fetchMock, 'users.follow')).toHaveLength(1);
    expect(callsTo(fetchMock, 'users.unfollow')).toHaveLength(0);
  });

  it('announces a failure, stays as it was, and forgets the message on the next try', async () => {
    const user = userEvent.setup();
    answerChange = () => Promise.resolve(trpcError(500, 'INTERNAL_SERVER_ERROR', 'secret detail'));
    renderProfile();

    await user.click(await button('Follow'));

    expect(await screen.findByRole('alert')).toHaveTextContent(FOLLOW_FAILED_MESSAGE);
    expect(await button('Follow')).toBeInTheDocument();
    expect(screen.getByText('0 followers')).toBeInTheDocument();

    answerChange = store;
    await user.click(await button('Follow'));

    expect(await button('Following')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([
    ['follow', false, trpcError(409, 'CONFLICT')],
    ['unfollow', true, trpcError(404, 'NOT_FOUND')],
  ])('accepts a %s that another tab has made already', async (_name, isFollowing, refusal) => {
    const user = userEvent.setup();
    stored = { ...grace, isFollowing, followerCount: isFollowing ? 1 : 0 };
    answerChange = async (follow) => {
      await store(follow);
      return refusal;
    };
    renderProfile();

    await user.click(await button(isFollowing ? 'Following' : 'Follow'));

    expect(await button(isFollowing ? 'Follow' : 'Following')).toBeInTheDocument();
    expect(screen.getByText(isFollowing ? '0 followers' : '1 follower')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows that they follow already even when the profile cannot be read again', async () => {
    const user = userEvent.setup();
    renderProfile();
    const follow = await button('Follow');
    fetchMock.mockImplementation((input) =>
      Promise.resolve(
        addressOf(input).includes('users.follow')
          ? trpcError(409, 'CONFLICT')
          : trpcError(500, 'INTERNAL_SERVER_ERROR'),
      ),
    );

    await user.click(follow);

    expect(await button('Following')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says that the user was not found when they are gone by the time of the click', async () => {
    const user = userEvent.setup();
    renderProfile();
    const follow = await button('Follow');
    fetchMock.mockImplementation(() => Promise.resolve(trpcError(404, 'NOT_FOUND')));

    await user.click(follow);

    expect(await screen.findByRole('heading', { name: 'User not found' })).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('goes to the sign-in page when the session has ended', async () => {
    const user = userEvent.setup();
    answerChange = () => Promise.resolve(trpcError(401, 'UNAUTHORIZED'));
    renderProfile();

    await user.click(await button('Follow'));

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login'));
  });
});
