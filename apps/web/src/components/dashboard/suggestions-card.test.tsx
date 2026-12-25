import type { ListedUser } from '@repo/trpc/schemas';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PostFeed } from '@/components/posts/post-feed';
import { TrpcProvider } from '@/components/trpc/trpc-provider';
import { FOLLOW_FAILED_MESSAGE } from '@/components/users/follow-button';
import { UserProfile } from '@/components/users/user-profile';
import { makePost } from '@/test/posts';
import { addressOf, pageOf } from '@/test/trpc';

import { SuggestionsCard } from './suggestions-card';

const PEOPLE = ['grace', 'alan', 'joan'];

/** The users whom the reader follows, on the server. */
let followed: string[];
let calls: string[];
/** Procedures that fail without a change. */
let broken: string[];
/** Procedures whose change is made, but whose answer is lost. */
let lost: string[];
/** What the answer of a procedure waits for. */
let held: Record<string, Promise<void>>;

const fetchMock = vi.fn<typeof fetch>();

const listed = (id: string): ListedUser => ({
  id,
  name: `${id[0]?.toUpperCase()}${id.slice(1)}`,
  image: null,
  bio: id === 'grace' ? 'Compilers' : null,
  isFollowing: followed.includes(id),
});

function answer(procedure: string, userId: string): unknown {
  switch (procedure) {
    case 'users.getSuggestedUsers':
      return PEOPLE.filter((id) => !followed.includes(id)).map(listed);
    case 'posts.findAll':
      return pageOf(
        followed.map((id) => makePost({ author: listed(id).name, caption: `By ${id}` })),
      );
    case 'users.getUserProfile':
      return {
        ...listed(userId),
        website: null,
        postCount: 0,
        followerCount: 0,
        followingCount: 0,
      };
    case 'users.follow':
      followed = [...followed, userId];
      return { isFollowing: true };
    case 'users.unfollow':
      followed = followed.filter((id) => id !== userId);
      return { isFollowing: false };
    default:
      throw new Error(`Unexpected call: ${procedure}`);
  }
}

beforeEach(() => {
  followed = [];
  calls = [];
  broken = [];
  lost = [];
  held = {};
  vi.stubGlobal('fetch', fetchMock);
  // Calls of the same tick travel in one request.
  fetchMock.mockImplementation(async (address, init) => {
    const url = new URL(addressOf(address), 'http://localhost');
    const inputs = JSON.parse(
      (init?.body as string | undefined) ?? url.searchParams.get('input') ?? '{}',
    ) as Record<string, { userId?: string }>;
    const procedures = url.pathname.replace('/api/trpc/', '').split(',');
    const results = procedures.map((procedure, index) => {
      calls.push(procedure);
      const isBroken = broken.includes(procedure);
      const data = isBroken ? undefined : answer(procedure, inputs[index]?.userId ?? '');
      // A client error, so that nothing is asked twice.
      return isBroken || lost.includes(procedure)
        ? {
            error: {
              message: 'secret detail',
              code: -32000,
              data: { code: 'ERROR', httpStatus: 418 },
            },
          }
        : { result: { data } };
    });
    await Promise.all(procedures.map((procedure) => held[procedure] ?? Promise.resolve()));
    return Response.json(results);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

function show() {
  render(<SuggestionsCard />, { wrapper: TrpcProvider });
  return userEvent.setup();
}

const heading = () => screen.getByRole('heading', { name: 'Suggestions for you' });
const names = () =>
  within(screen.getByRole('list', { name: 'Suggestions for you' }))
    .getAllByRole('listitem')
    .map((entry) => within(entry).getAllByRole('link').at(-1)?.textContent);
const followButton = (name: string) =>
  screen.findByRole('button', { name: 'Follow', description: name });

describe('SuggestionsCard', () => {
  it('says that it is loading, then lists users with picture, name, bio and a button', async () => {
    show();
    expect(heading()).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Loading suggestions');

    expect(await followButton('Grace')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(names()).toEqual(['Grace', 'Alan', 'Joan']);
    const [grace] = screen.getAllByRole('listitem') as [HTMLElement];
    expect(within(grace).getByRole('img', { name: "Grace's profile picture" })).toBeInTheDocument();
    expect(within(grace).getByText('Compilers')).toBeInTheDocument();
    for (const link of within(grace).getAllByRole('link')) {
      expect(link).toHaveAttribute('href', '/users/grace');
    }
  });

  it('says so when there is nobody to suggest', async () => {
    followed = PEOPLE;
    show();

    expect(await screen.findByText('No suggestions right now.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('never calls a failure "no suggestions", and offers a working "Try again"', async () => {
    broken = ['users.getSuggestedUsers'];
    const user = show();

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the suggestions.');
    expect(screen.queryByText(/no suggestions|secret detail/i)).not.toBeInTheDocument();

    broken = [];
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await followButton('Grace')).toBeInTheDocument();
    expect(heading()).toHaveFocus();
  });

  it('takes a followed user out, even when the list cannot be read again, and keeps the focus near', async () => {
    const user = show();
    const button = await followButton('Alan');
    broken = ['users.getSuggestedUsers'];
    await user.click(button);

    await waitFor(() => expect(names()).toEqual(['Grace', 'Joan']));
    expect(followed).toEqual(['alan']);
    expect(heading()).toHaveFocus();
  });

  it('does not take the focus from where the reader went while a follow was on its way', async () => {
    let release = () => {};
    held = { 'users.follow': new Promise((resolve) => (release = resolve)) };
    const user = show();
    await user.click(await followButton('Alan'));
    const next = await followButton('Joan');
    next.focus();
    release();

    await waitFor(() => expect(names()).toEqual(['Grace', 'Joan']));
    expect(next).toHaveFocus();
  });

  it('keeps two follows apart when the first answer is slow', async () => {
    let release = () => {};
    held = { 'users.follow': new Promise((resolve) => (release = resolve)) };
    const user = show();
    await user.click(await followButton('Alan'));
    held = {};
    await user.click(await followButton('Joan'));

    await waitFor(() => expect(names()).toEqual(['Grace']));
    release();
    await waitFor(() => expect(calls.at(-1)).toContain('getSuggestedUsers'));
    expect(names()).toEqual(['Grace']);
    expect(followed).toEqual(['alan', 'joan']);
  });

  it('announces a failed follow in the entry, which stays', async () => {
    broken = ['users.follow'];
    const user = show();
    await user.click(await followButton('Alan'));

    expect(await screen.findByRole('alert')).toHaveTextContent(FOLLOW_FAILED_MESSAGE);
    expect(names()).toEqual(['Grace', 'Alan', 'Joan']);

    broken = [];
    await user.click(await followButton('Alan'));
    await waitFor(() => expect(names()).toEqual(['Grace', 'Joan']));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows a follow whose answer was lost', async () => {
    lost = ['users.follow'];
    const user = show();
    await user.click(await followButton('Alan'));

    await waitFor(() => expect(names()).toEqual(['Grace', 'Joan']));
  });
});

describe('the feed after a follow', () => {
  it('gets the posts of a user followed from the suggestions beside it', async () => {
    render(
      <>
        <PostFeed viewerId="bob" />
        <SuggestionsCard />
      </>,
      { wrapper: TrpcProvider },
    );
    expect(await screen.findByText('No posts yet')).toBeInTheDocument();
    await userEvent.setup().click(await followButton('Grace'));

    expect(await screen.findByRole('article')).toHaveTextContent('By grace');
    expect(screen.queryByText('No posts yet')).not.toBeInTheDocument();
  });

  // Moving inside the app keeps the cache, so the old feed could show for a moment, or for good
  // when it cannot be read again.
  it('is not the old one when the reader comes back from a profile', async () => {
    const page = (path: 'home' | 'profile') => (
      <TrpcProvider>
        {path === 'home' ? (
          <PostFeed viewerId="bob" />
        ) : (
          <UserProfile userId="grace" viewerId="bob" />
        )}
      </TrpcProvider>
    );
    const user = userEvent.setup();
    const { rerender } = render(page('home'));
    await screen.findByText('No posts yet');
    rerender(page('profile'));
    await user.click(await screen.findByRole('button', { name: 'Follow' }));
    await screen.findByRole('button', { name: 'Following' });
    broken = ['posts.findAll'];
    rerender(page('home'));

    expect(screen.queryByText('No posts yet')).not.toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the posts.');
    broken = [];
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('article')).toHaveTextContent('By grace');
  });
});
