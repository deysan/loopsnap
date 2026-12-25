import type { ListedUser, UserProfile as Profile } from '@repo/trpc/schemas';
import { focusManager } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TrpcProvider } from '@/components/trpc/trpc-provider';
import { router } from '@/test/router';
import { scrollToEnd } from '@/test/scroll';
import { addressOf, pageAt, pageOf } from '@/test/trpc';

import { FOLLOW_FAILED_MESSAGE } from './follow-button';
import { UserProfile } from './user-profile';

const VIEWER = 'bob';

/** The procedures that fail from now on. */
let broken: string[];
/** The users whom the reader follows, on the server. */
let followed: string[];
let calls: string[];
/** Procedures whose change is made, but whose answer is lost. */
let lost: string[];
/** What the answer of a procedure waits for. */
let held: Record<string, Promise<void>>;

let pageSize: number;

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
  followerCount: id === 'grace' ? followersOfGrace().length : 0,
  followingCount: id === VIEWER ? followed.length : 0,
});

/** Alan, and the reader if they do. */
const followersOfGrace = () => [
  listed('alan', 'Machines'),
  ...(followed.includes('grace') ? [listed(VIEWER)] : []),
];

function answer(procedure: string, userId: string, cursor?: string): unknown {
  switch (procedure) {
    case 'posts.findAll':
      return pageOf([]);
    case 'users.getUserProfile':
      return profile(userId);
    case 'users.getFollowers':
      return pageAt(userId === 'grace' ? followersOfGrace() : [], cursor, pageSize);
    case 'users.getFollowing':
      return pageAt(userId === VIEWER ? followed.map((id) => listed(id)) : [], cursor, pageSize);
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
  pageSize = 24;
  followed = ['grace'];
  calls = [];
  lost = [];
  held = {};
  vi.stubGlobal('fetch', fetchMock);
  // Calls of the same tick travel in one request.
  fetchMock.mockImplementation(async (address, init) => {
    const url = new URL(addressOf(address), 'http://localhost');
    const inputs = JSON.parse(
      (init?.body as string | undefined) ?? url.searchParams.get('input') ?? '{}',
    ) as Record<string, { userId: string; cursor?: string }>;
    const procedures = url.pathname.replace('/api/trpc/', '').split(',');
    const results = procedures.map((procedure, index) => {
      calls.push(procedure);
      // A client error, so that nothing is asked twice.
      const data = { code: 'ERROR', httpStatus: 418 };
      const isLost = lost.includes(procedure);
      if (isLost) answer(procedure, inputs[index]?.userId ?? '');
      return isLost || broken.includes(procedure)
        ? { error: { message: 'secret detail', code: -32000, data } }
        : {
            result: {
              data: answer(procedure, inputs[index]?.userId ?? '', inputs[index]?.cursor),
            },
          };
    });
    await Promise.all(procedures.map((procedure) => held[procedure] ?? Promise.resolve()));
    return Response.json(results);
  });
});

afterEach(() => {
  focusManager.setFocused(undefined);
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

function showProfile(userId: string) {
  render(
    <TrpcProvider>
      <UserProfile userId={userId} viewerId={VIEWER} />
    </TrpcProvider>,
  );
}

async function openList(userId: string, number: string) {
  const user = userEvent.setup();
  showProfile(userId);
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

    // Coming back from another browser tab does not take the entry away either.
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(calls.filter((call) => call === 'users.getFollowing')).toHaveLength(1);

    await close(user);
    await user.click(number);
    await waitFor(() => expect(screen.getByRole('dialog')).toHaveTextContent('Grace'));
    await waitFor(() => expect(screen.getByRole('dialog')).not.toHaveTextContent('Alan'));
  });

  it('loads a list that was opened while a follow was on its way', async () => {
    followed = [];
    const user = userEvent.setup();
    let release = () => {};
    held = {
      'users.follow': new Promise((resolve) => (release = resolve)),
      // The first reading never ends; the follow gives it up.
      'users.getFollowers': new Promise(() => {}),
    };
    showProfile('grace');
    await user.click(await screen.findByRole('button', { name: 'Follow' }));
    await user.click(screen.getByRole('button', { name: '1 follower' }));
    const dialog = within(await screen.findByRole('dialog'));
    await waitFor(() => expect(calls).toContain('users.getFollowers'));

    delete held['users.getFollowers'];
    release();
    await waitFor(() => expect(dialog.getAllByRole('listitem')).toHaveLength(2));
  });

  it('keeps an unfollowed user while the list is being read again', async () => {
    followed = ['grace', 'alan'];
    const { user, entry } = await openList('bob', '2 following');
    // Two changes, so that the list is stale but the same.
    await user.click((await entry('Alan')).getByRole('button', { name: 'Following' }));
    await user.click(await (await entry('Alan')).findByRole('button', { name: 'Follow' }));
    await (await entry('Alan')).findByRole('button', { name: 'Following' });
    await close(user);

    held = { 'users.getFollowing': new Promise(() => {}) };
    await user.click(await screen.findByRole('button', { name: '2 following' }));
    const dialog = within(await screen.findByRole('dialog'));
    await waitFor(() =>
      expect(calls.filter((call) => call === 'users.getFollowing')).toHaveLength(2),
    );
    held = {};
    const row = (await dialog.findAllByRole('link', { name: 'Alan' }))[0]?.closest('li');
    const alan = within(row as HTMLElement);
    await user.click(alan.getByRole('button', { name: 'Following' }));

    expect(await alan.findByRole('button', { name: 'Follow' })).toHaveFocus();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(dialog.getAllByRole('listitem')).toHaveLength(2);
  });

  it('shows a follow whose answer was lost', async () => {
    lost = ['users.follow'];
    const { user, entry } = await openList('grace', '2 followers');
    const alan = await entry('Alan');
    await user.click(alan.getByRole('button', { name: 'Follow' }));

    expect(await alan.findByRole('button', { name: 'Following' })).toBeInTheDocument();
  });

  it('reads the list again after a change made on the profile', async () => {
    const { user, entry } = await openList('grace', '2 followers');
    expect(await entry('Bob')).toBeDefined();
    await close(user);
    await user.click(screen.getByRole('button', { name: 'Following' }));

    await user.click(await screen.findByRole('button', { name: '1 follower' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog).not.toHaveTextContent('Bob'));
    expect(dialog).toHaveTextContent('Alan');
  });

  it('loads the next users at the end of the list, also after a failure', async () => {
    pageSize = 1;
    followed = ['grace'];
    const { user, dialog, entry } = await openList('grace', '2 followers');
    await entry('Alan');
    expect(dialog.getAllByRole('listitem')).toHaveLength(1);

    broken = ['users.getFollowers'];
    await waitFor(() => expect(scrollToEnd()).toBe(true));
    expect(await dialog.findByRole('alert')).toHaveTextContent('Could not load more users.');
    expect(dialog.getAllByRole('listitem')).toHaveLength(1);

    broken = [];
    await user.click(dialog.getByRole('button', { name: 'Try again' }));
    await entry('Bob');
    expect(dialog.getAllByRole('listitem')).toHaveLength(2);
    expect(dialog.queryByRole('alert')).not.toBeInTheDocument();
    expect(document.body).not.toHaveFocus();
  });

  it('shows a follow of a user on the second page', async () => {
    pageSize = 1;
    followed = ['alan', 'grace'];
    const { user, entry } = await openList(VIEWER, '2 following');
    await entry('Alan');
    await waitFor(() => expect(scrollToEnd()).toBe(true));
    const grace = await entry('Grace');

    await user.click(grace.getByRole('button', { name: 'Following' }));
    expect(await grace.findByRole('button', { name: 'Follow' })).toBeInTheDocument();
    await waitFor(() => expect(followed).toEqual(['alan']));
    await user.click(grace.getByRole('button', { name: 'Follow' }));
    expect(await grace.findByRole('button', { name: 'Following' })).toBeInTheDocument();
  });

  it('does not list an unfollowed user at the next opening, though a page was loaded since', async () => {
    pageSize = 1;
    followed = ['alan', 'grace'];
    const { user, entry } = await openList(VIEWER, '2 following');
    await user.click((await entry('Alan')).getByRole('button', { name: 'Following' }));
    const number = await screen.findByRole('button', { name: '1 following', hidden: true });
    // The server's list is shorter now, so the page after Alan's is asked for by an old cursor.
    followed = ['grace', 'maya'];
    await waitFor(() => expect(scrollToEnd()).toBe(true));
    await entry('Maya');

    await close(user);
    followed = ['grace'];
    await user.click(number);

    await waitFor(() => expect(screen.getByRole('dialog')).toHaveTextContent('Grace'));
    expect(screen.getByRole('dialog')).not.toHaveTextContent('Alan');
  });
});
