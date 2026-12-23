import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PostFeed } from '@/components/posts/post-feed';
import { TrpcProvider } from '@/components/trpc/trpc-provider';
import { authClient } from '@/lib/auth/client';
import { OFFLINE_MESSAGE, SESSION_ENDED_MESSAGE } from '@/lib/api-messages';
import { PHOTO_TOO_LARGE_MESSAGE, PHOTO_TYPE_MESSAGE } from '@/lib/photo/schemas';
import { makePost } from '@/test/posts';
import { router } from '@/test/router';
import { addressOf, callsTo, trpcData } from '@/test/trpc';

import { MyAvatar } from './my-avatar';
import { ChangeAvatar, UPDATE_AVATAR_FAILED_MESSAGE } from './change-avatar';

// jsdom loads no pictures, so waiting for one would only end by the time limit.
vi.mock('./preload-avatar', () => ({ preloadAvatar: () => Promise.resolve() }));

// The auth client keeps the `fetch` it found when it was created, so stubbing `fetch` misses it.
vi.mock('@/lib/auth/client', () => ({
  authClient: { updateUser: vi.fn(), useSession: vi.fn(), signOut: vi.fn() },
}));

const updateUser = vi.mocked(authClient.updateUser);

const KEY = '0193b6a0-7c1e-4000-8000-1a2b3c4d5e6f.webp';
const fetchMock = vi.fn<typeof fetch>();

const uploaded = () =>
  Promise.resolve(Response.json({ key: KEY, url: `/api/uploads/${KEY}` }, { status: 201 }));
const refused = (status: number, message = 'server text') =>
  Promise.resolve(Response.json({ message }, { status }));

/** A small backend: the feed, the upload and the status of Better Auth's `update-user`. */
type Backend = { upload: () => Promise<Response>; updateStatus: number | 'offline' };

function backend({ upload = uploaded, updateStatus = 200 }: Partial<Backend> = {}): void {
  fetchMock.mockImplementation((input) => {
    const url = addressOf(input);
    if (url.includes('/api/upload/image')) return upload();
    if (url.includes('posts.findAll')) return Promise.resolve(trpcData([makePost()]));
    if (url.includes('comments.findByPostId')) return Promise.resolve(trpcData([]));
    throw new Error(`Unexpected request: ${url}`);
  });
  if (updateStatus === 'offline') {
    updateUser.mockRejectedValue(new TypeError('Failed to fetch'));
    return;
  }
  const error = updateStatus === 200 ? null : { status: updateStatus, message: 'server text' };
  // The app reads only `error`.
  updateUser.mockResolvedValue({ data: null, error });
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
  updateUser.mockReset();
});

const png = (size = 10) => new File([new Uint8Array(size)], 'me.png', { type: 'image/png' });

async function openDialog(image: string | null = null) {
  const user = userEvent.setup({ applyAccept: false });
  const me = { id: 'u1', name: 'Ada Lovelace', email: 'ada@example.com', image };
  render(
    <TrpcProvider>
      <PostFeed viewerId="u1" />
      <aside>
        <MyAvatar user={me} size={56} />
        <ChangeAvatar user={me} size={56} />
      </aside>
    </TrpcProvider>,
  );
  await screen.findByRole('article');
  await user.click(screen.getByRole('button', { name: 'Change avatar' }));
  const dialog = await screen.findByRole('dialog', { name: 'Update profile picture' });
  const pick = (file: File, into = dialog) =>
    user.upload(within(into).getByLabelText('Photo file'), file);
  return { user, dialog, pick };
}

/** The address of the picture behind the dialog. */
const shownPicture = () => {
  const card = screen.getByRole('complementary', { hidden: true });
  const picture = within(card).getByRole('img', { hidden: true });
  return decodeURIComponent(picture.getAttribute('src') ?? '');
};

const updateButton = (dialog: HTMLElement) =>
  within(dialog).getByRole('button', { name: 'Update avatar' });

describe('ChangeAvatar', () => {
  it('opens with the current picture, the drop area and a disabled button', async () => {
    backend();
    const { dialog } = await openDialog('/api/uploads/ada.webp');

    const current = within(dialog).getByRole('img', { name: "Ada Lovelace's profile picture" });
    expect(decodeURIComponent(current.getAttribute('src') ?? '')).toContain('ada.webp');
    expect(within(dialog).getByRole('button', { name: 'Select from computer' })).toBeVisible();
    expect(updateButton(dialog)).toBeDisabled();
  });

  it('shows a preview that can be removed', async () => {
    backend();
    const { user, dialog, pick } = await openDialog();

    await pick(png());
    expect(within(dialog).getByRole('img')).toHaveAttribute('src', 'blob:test/photo');
    expect(updateButton(dialog)).toBeEnabled();

    await user.click(within(dialog).getByRole('button', { name: 'Remove photo' }));
    expect(within(dialog).getByRole('button', { name: 'Select from computer' })).toBeVisible();
    expect(updateButton(dialog)).toBeDisabled();
  });

  it('forgets the chosen photo when it is closed', async () => {
    backend();
    const { user, pick } = await openDialog();
    await pick(png());
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await user.click(screen.getByRole('button', { name: 'Change avatar' }));
    const reopened = await screen.findByRole('dialog');
    expect(within(reopened).queryByRole('button', { name: 'Remove photo' })).toBeNull();
    expect(updateButton(reopened)).toBeDisabled();
  });

  it.each([
    ['a text file', new File(['x'], 'notes.txt', { type: 'text/plain' }), PHOTO_TYPE_MESSAGE],
    ['a photo over 5 MB', png(5 * 1024 * 1024 + 1), PHOTO_TOO_LARGE_MESSAGE],
  ])('refuses %s, and a good photo clears the message', async (_name, file, message) => {
    backend();
    const { dialog, pick } = await openDialog();

    await pick(file);
    expect(within(dialog).getByRole('alert')).toHaveTextContent(message);
    expect(updateButton(dialog)).toBeDisabled();

    await pick(png());
    expect(within(dialog).queryByRole('alert')).toBeNull();
  });

  it('stores the uploaded key once, then shows the picture and loads the feed again', async () => {
    let finishUpload: () => void = () => {};
    backend({
      upload: () =>
        new Promise((resolve) => {
          finishUpload = () => void uploaded().then(resolve);
        }),
    });
    const { user, dialog, pick } = await openDialog();
    await pick(png());
    await user.dblClick(updateButton(dialog));

    expect(within(dialog).getByRole('button', { name: 'Updating…' })).toBeDisabled();
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    finishUpload();

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(callsTo(fetchMock, '/api/upload/image')).toHaveLength(1);
    expect(updateUser).toHaveBeenCalledExactlyOnceWith({ image: KEY });
    expect(shownPicture()).toContain(KEY);
    await waitFor(() => expect(callsTo(fetchMock, 'posts.findAll')).toHaveLength(2));
  });

  it('loads open comments again, because they show the picture too', async () => {
    backend();
    const { user, pick } = await openDialog();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await user.click(screen.getByRole('button', { name: 'Comment' }));
    await screen.findByText(/no comments yet/i);

    await user.click(screen.getByRole('button', { name: 'Change avatar' }));
    const reopened = await screen.findByRole('dialog', { name: 'Update profile picture' });
    await pick(png(), reopened);
    await user.click(updateButton(reopened));

    await waitFor(() => expect(callsTo(fetchMock, 'comments.findByPostId')).toHaveLength(2));
  });

  it.each<[string, Partial<Backend>, string]>([
    ['a refused file', { upload: () => refused(400, 'Not a photo') }, 'Not a photo'],
    [
      'a lost connection',
      { upload: () => Promise.reject(new TypeError('Failed to fetch')) },
      OFFLINE_MESSAGE,
    ],
    ['a connection lost on the update', { updateStatus: 'offline' }, OFFLINE_MESSAGE],
    ['a refused update', { updateStatus: 400 }, UPDATE_AVATAR_FAILED_MESSAGE],
    ['a server failure', { updateStatus: 500 }, UPDATE_AVATAR_FAILED_MESSAGE],
  ])('keeps the dialog and the photo after %s, ready to retry', async (_name, answers, message) => {
    backend(answers);
    const { user, dialog, pick } = await openDialog();
    await pick(png());
    await user.click(updateButton(dialog));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(message);
    expect(shownPicture()).toContain('default.svg');
    expect(updateButton(dialog)).toBeEnabled();
    expect(updateButton(dialog)).toHaveFocus();

    backend();
    await user.click(updateButton(dialog));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it.each<[string, Partial<Backend>]>([
    ['the upload', { upload: () => refused(401) }],
    ['the update', { updateStatus: 401 }],
  ])('goes to the sign-in page when %s answers 401', async (_name, answers) => {
    backend(answers);
    const { user, dialog, pick } = await openDialog();
    await pick(png());
    await user.click(updateButton(dialog));

    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login'));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(SESSION_ENDED_MESSAGE);
  });
});
