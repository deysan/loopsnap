import type { UserProfile as Profile } from '@repo/trpc/schemas';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TrpcProvider } from '@/components/trpc/trpc-provider';
import { makeLimits } from '@/test/loops';
import { router } from '@/test/router';
import { addressOf, callsTo, pageOf, trpcData, trpcError } from '@/test/trpc';

import { UPDATE_PROFILE_FAILED_MESSAGE } from './edit-profile';
import { UserProfile } from './user-profile';

const SAVE = 'users.updateProfile';

/** What the server stores. */
let stored: Profile;
let sent: unknown[];
/** Answers a save; a test replaces it to fail or to wait. */
let answerSave: () => Promise<Response>;
/** Reading fails from now on. */
let isReadingLost: boolean;

const fetchMock = vi.fn<typeof fetch>();

function read(name: string): unknown {
  if (name === 'posts.findAll') return pageOf([]);
  return name === 'animations.limits' ? makeLimits() : stored;
}

beforeEach(() => {
  stored = {
    id: 'grace',
    name: 'Grace Hopper',
    image: null,
    bio: 'Navy',
    website: null,
    postCount: 0,
    followerCount: 0,
    followingCount: 0,
    isFollowing: false,
  };
  sent = [];
  isReadingLost = false;
  answerSave = () => Promise.resolve(trpcData(stored));
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockImplementation((input, init) => {
    const address = addressOf(input);
    if (address.includes(SAVE)) {
      sent.push((JSON.parse(init?.body as string) as Record<string, unknown>)[0]);
      return answerSave();
    }
    if (isReadingLost) return Promise.resolve(trpcError(500, 'INTERNAL_SERVER_ERROR'));
    // Calls of the same tick travel in one request.
    const procedures = new URL(address, 'http://localhost').pathname.split('/').at(-1)?.split(',');
    return Promise.resolve(
      Response.json(procedures?.map((name) => ({ result: { data: read(name) } }))),
    );
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

async function openDialog() {
  const user = userEvent.setup();
  render(
    <TrpcProvider>
      <UserProfile userId="grace" viewerId="grace" />
    </TrpcProvider>,
  );
  return { user, ...(await reopen(user)) };
}

async function reopen(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Edit profile' }));
  const dialog = within(await screen.findByRole('dialog', { name: 'Edit profile' }));
  return {
    dialog,
    name: dialog.getByLabelText('Name'),
    bio: dialog.getByLabelText('Bio'),
    website: dialog.getByLabelText('Website'),
    save: dialog.getByRole('button', { name: 'Save' }),
  };
}

const dialogCloses = () =>
  waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

describe('EditProfile', () => {
  it('saves the profile and shows the answer, even when nothing can be read again', async () => {
    const { user, dialog, name, bio, website, save } = await openDialog();
    expect(name).toHaveValue('Grace Hopper');
    expect(website).toHaveValue('');
    expect(bio).toHaveAccessibleDescription('4/150 characters');

    await user.clear(name);
    await user.type(name, ' Admiral Hopper ');
    await user.clear(bio);
    await user.type(bio, 'Hello');
    expect(dialog.getByText('5/150 characters')).toBeInTheDocument();
    await user.type(website, 'https://grace.example');
    isReadingLost = true;
    const changed = { name: 'Admiral Hopper', bio: 'Hello', website: 'https://grace.example' };
    answerSave = () => Promise.resolve(trpcData({ ...stored, ...changed }));
    await user.click(save);

    await dialogCloses();
    expect(sent).toEqual([changed]);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Admiral Hopper');
    expect(screen.getByText('Hello')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'https://grace.example' })).toBeInTheDocument();
    // For the pages that "Back" may bring up.
    expect(router.refresh).toHaveBeenCalledOnce();
  });

  it.each([
    ['name', '', 'Name must be at least 2 characters'],
    ['name', 'n'.repeat(101), 'Name must be at most 100 characters'],
    ['website', 'javascript:alert(1)', 'Enter a full address, such as https://example.com'],
  ] as const)(
    'marks the %s as wrong when it is "%s", and sends nothing',
    async (key, text, message) => {
      const { user, save, ...fields } = await openDialog();
      await user.clear(fields[key]);
      if (text) await user.type(fields[key], text);
      await user.click(save);

      await waitFor(() => expect(fields[key]).toHaveAccessibleDescription(message));
      expect(fields[key]).toHaveAttribute('aria-invalid', 'true');
      expect(callsTo(fetchMock, SAVE)).toHaveLength(0);
    },
  );

  it('keeps what was written when the save fails, and saves it on the next try', async () => {
    const { user, dialog, bio, save } = await openDialog();
    await user.clear(bio);
    await user.type(bio, 'Compilers');
    answerSave = () => Promise.resolve(trpcError(500, 'INTERNAL_SERVER_ERROR', 'secret detail'));
    await user.click(save);

    expect(await dialog.findByRole('alert')).toHaveTextContent(UPDATE_PROFILE_FAILED_MESSAGE);
    expect(bio).toHaveValue('Compilers');
    expect(save).toHaveFocus();

    answerSave = () => {
      stored = { ...stored, bio: 'Compilers' };
      return Promise.resolve(trpcData(stored));
    };
    await user.click(save);
    await dialogCloses();
    expect(screen.getByText('Compilers')).toBeInTheDocument();
  });

  it('forgets the changes on "Cancel"', async () => {
    const { user, dialog, name } = await openDialog();
    await user.type(name, ' the Great');
    await user.click(dialog.getByRole('button', { name: 'Cancel' }));
    await dialogCloses();

    expect((await reopen(user)).name).toHaveValue('Grace Hopper');
    expect(sent).toEqual([]);
  });

  it('cannot be closed while the save is on its way', async () => {
    const { user, save } = await openDialog();
    let answer = () => {};
    answerSave = () =>
      new Promise((resolve) => {
        answer = () => resolve(trpcData(stored));
      });
    await user.click(save);
    await waitFor(() => expect(sent).toHaveLength(1));

    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    answer();
    await dialogCloses();
  });

  it('asks nothing about the consent while the save is on its way', async () => {
    const { user, dialog, save } = await openDialog();
    const takeBack = await dialog.findByRole('button', { name: 'Take back consent' });
    let fail = () => {};
    answerSave = () =>
      new Promise((resolve) => {
        fail = () => resolve(trpcError(500, 'INTERNAL_SERVER_ERROR'));
      });
    await user.click(save);
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(takeBack).toBeDisabled();

    fail();
    expect(await dialog.findByRole('alert')).toHaveTextContent(UPDATE_PROFILE_FAILED_MESSAGE);
    expect(takeBack).toBeEnabled();
    await user.click(takeBack);
    expect(
      await screen.findByRole('dialog', { name: 'Take back your consent?' }),
    ).toBeInTheDocument();
  });
});
