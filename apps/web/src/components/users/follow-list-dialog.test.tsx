import type { ListedUser, UserProfile as Profile } from '@repo/trpc/schemas';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TrpcProvider } from '@/components/trpc/trpc-provider';
import { router } from '@/test/router';
import { addressOf } from '@/test/trpc';

import { FOLLOW_FAILED_MESSAGE } from './follow-button';
import { UserProfile } from './user-profile';

const VIEWER = 'bob';

/** The procedures that fail from now on. */
let broken: string[];
/** The users whom the reader follows, on the server. */
let followed: string[];
let calls: string[];

const fetchMock = vi.fn<typeof fetch>();

const listed = (id: string, bio: string | null = null): ListedUser => ({
  id,
  name: `${id[0]?.toUpperCase()}${id.slice(1)}`,
  image: null,
  bio,
  isFollowing: followed.includes(id),
});

const profile = (id: string): Profile => ({
  ...listed(id),
  website: null,
  postCount: 0,
  followerCount: id === 'grace' ? 2 : 0,
  followingCount: id === VIEWER ? followed.length : 0,
});

/** Alan and the reader follow Grace. */
function answer(procedure: string, userId: string): unknown {
  switch (procedure) {
    case 'posts.findAll':
      return [];
    case 'users.getUserProfile':
      return profile(userId);
    case 'users.getFollowers':
      return userId === 'grace' ? [listed('alan', 'Machines'), listed(VIEWER)] : [];
    case 'users.getFollowing':
      return userId === VIEWER ? followed.map((id) => listed(id)) : [];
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
  broken = [];
  followed = ['grace'];
  calls = [];
  vi.stubGlobal('fetch', fetchMock);
  // Calls of the same tick travel in one request.
  fetchMock.mockImplementation((address, init) => {
    const url = new URL(addressOf(address), 'http://localhost');
    const inputs = JSON.parse(
      (init?.body as string | undefined) ?? url.searchParams.get('input') ?? '{}',
    ) as Record<string, { userId: string }>;
    const results = url.pathname
      .replace('/api/trpc/', '')
      .split(',')
      .map((procedure, index) => {
        calls.push(procedure);
        // A client error, so that nothing is asked twice.
        const data = { code: 'ERROR', httpStatus: 418 };
        return broken.includes(procedure)
          ? { error: { message: 'secret detail', code: -32000, data } }
          : { result: { data: answer(procedure, inputs[index]?.userId ?? '') } };
      });
    return Promise.resolve(Response.json(results));
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

async function openList(userId: string, number: string) {
  const user = userEvent.setup();
  render(
    <TrpcProvider>
      <UserProfile userId={userId} viewerId={VIEWER} />
    </TrpcProvider>,
  );
  const button = await screen.findByRole('button', { name: number });
  await user.click(button);
  const dialog = within(await screen.findByRole('dialog'));
  const entry = async (name: string) => {
    const link = (await dialog.findAllByRole('link', { name }))[0];
    return within(link?.closest('li') as HTMLElement);
  };
  return { user, button, dialog, entry };
}

const close = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
};

describe('FollowListDialog', () => {
  it('lists the followers, with a button for everybody but the reader', async () => {
    const { user, button, dialog, entry } = await openList('grace', '2 followers');

    const alan = await entry('Alan');
    expect(screen.getByRole('dialog', { name: 'Followers' })).toBeInTheDocument();
    expect(dialog.getAllByRole('listitem')).toHaveLength(2);
    expect(alan.getByText('Machines')).toBeInTheDocument();
    expect(alan.getAllByRole('link')[0]).toHaveAttribute('href', '/users/alan');
    expect(alan.getByRole('button', { name: 'Follow' })).toHaveAccessibleDescription('Alan');
    expect((await entry('Bob')).queryByRole('button')).not.toBeInTheDocument();

    await close(user);
    await waitFor(() => expect(button).toHaveFocus());
  });

  // The profile may be the page behind the dialog, so the page may stay as it is.
  it('closes when the reader goes to a profile', async () => {
    const { user, entry } = await openList('grace', '2 followers');
    await user.click((await entry('Alan')).getAllByRole('link').at(-1) as HTMLElement);

    expect(router.push).toHaveBeenCalledWith('/users/alan');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('asks for a list only when it is opened, and says when nobody is in it', async () => {
    const { dialog } = await openList('bob', '0 followers');

    expect(await dialog.findByText('No followers yet')).toBeInTheDocument();
    expect(calls).not.toContain('users.getFollowing');
  });

  it('never calls a failure "no followers", and offers a working "Try again"', async () => {
    broken = ['users.getFollowers'];
    const { user, dialog, entry } = await openList('grace', '2 followers');

    expect(await dialog.findByRole('alert')).toHaveTextContent('Could not load this list.');
    expect(screen.queryByText(/no followers yet|secret detail/i)).not.toBeInTheDocument();

    broken = [];
    await user.click(dialog.getByRole('button', { name: 'Try again' }));
    expect(await entry('Alan')).toBeDefined();
    expect(screen.getByRole('dialog')).toContainElement(document.activeElement as HTMLElement);
  });

  it('follows from the list and keeps the focus on the button', async () => {
    const { user, entry } = await openList('grace', '2 followers');
    const alan = await entry('Alan');
    await user.click(alan.getByRole('button', { name: 'Follow' }));

    expect(await alan.findByRole('button', { name: 'Following' })).toHaveFocus();
    expect(followed).toEqual(['grace', 'alan']);
  });

  it('says in the entry that a follow failed', async () => {
    broken = ['users.follow'];
    const { user, entry } = await openList('grace', '2 followers');
    const alan = await entry('Alan');
    await user.click(alan.getByRole('button', { name: 'Follow' }));

    expect(await alan.findByRole('alert')).toHaveTextContent(FOLLOW_FAILED_MESSAGE);
    expect(alan.getByRole('button', { name: 'Follow' })).toBeInTheDocument();
  });

  it('keeps an unfollowed user in the open list, to undo it, but not in the next one', async () => {
    followed = ['grace', 'alan'];
    const { user, dialog, entry } = await openList('bob', '2 following');
    const alan = await entry('Alan');
    await user.click(alan.getByRole('button', { name: 'Following' }));

    expect(await alan.findByRole('button', { name: 'Follow' })).toHaveFocus();
    // The number behind the dialog has changed.
    const number = await screen.findByRole('button', { name: '1 following', hidden: true });
    expect(dialog.getAllByRole('listitem')).toHaveLength(2);

    await close(user);
    await user.click(number);
    await waitFor(() => expect(screen.getByRole('dialog')).toHaveTextContent('Grace'));
    await waitFor(() => expect(screen.getByRole('dialog')).not.toHaveTextContent('Alan'));
  });
});
