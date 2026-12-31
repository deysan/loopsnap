import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TrpcProvider } from '@/components/trpc/trpc-provider';
import { PHOTO_TOO_LARGE_MESSAGE, PHOTO_TYPE_MESSAGE } from '@/lib/photo/schemas';
import { trpcPage } from '@/test/trpc';

import { CreatePostDialog } from './create-post-dialog';

const createObjectURL = vi.fn((file: Blob) => `blob:test/${(file as File).name}`);
const revokeObjectURL = vi.fn();

beforeEach(() => {
  // jsdom has no object URLs.
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }));
  // The dialog asks for an open loop. There is none here: see create-loop.test.tsx.
  vi.stubGlobal('fetch', () => Promise.resolve(trpcPage([])));
});

afterEach(() => {
  createObjectURL.mockClear();
  revokeObjectURL.mockClear();
});

function png(name = 'photo.png', size = 100): File {
  return new File([new Uint8Array(size)], name, { type: 'image/png' });
}

function deferred() {
  let resolve: () => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function openDialog(onShare = vi.fn(() => Promise.resolve())) {
  const user = userEvent.setup({ applyAccept: false });
  const view = render(<CreatePostDialog onShare={onShare} />, { wrapper: TrpcProvider });
  await user.click(screen.getByRole('button', { name: 'Create post' }));
  const dialog = await screen.findByRole('dialog', { name: 'Create new post' });
  return { user, dialog, onShare, ...view };
}

const fileInput = (dialog: HTMLElement) =>
  within(dialog).getByLabelText<HTMLInputElement>('Photo file');
const shareButton = (dialog: HTMLElement) => within(dialog).getByRole('button', { name: 'Share' });
const caption = (dialog: HTMLElement) => within(dialog).getByLabelText('Caption');

describe('CreatePostDialog', () => {
  it('opens with the drop area, the caption, Back and a disabled Share', async () => {
    const { dialog } = await openDialog();
    expect(within(dialog).getByText('Drag a photo here')).toBeVisible();
    expect(within(dialog).getByRole('button', { name: 'Select from computer' })).toBeVisible();
    expect(caption(dialog)).toBeVisible();
    expect(within(dialog).getByRole('button', { name: 'Back' })).toBeVisible();
    expect(shareButton(dialog)).toBeDisabled();
    // Icons are decoration: no picture before a photo is chosen.
    expect(within(dialog).queryByRole('img')).toBeNull();
  });

  it('opens the file chooser from "Select from computer"', async () => {
    const { user, dialog } = await openDialog();
    const click = vi.spyOn(fileInput(dialog), 'click');
    await user.click(within(dialog).getByRole('button', { name: 'Select from computer' }));
    expect(click).toHaveBeenCalledTimes(1);
  });

  it('shows a preview of a picked photo and enables Share once there is a caption', async () => {
    const { user, dialog } = await openDialog();
    await user.type(caption(dialog), '   ');
    await user.upload(fileInput(dialog), png());

    const preview = within(dialog).getByRole('img', { name: 'Preview of the selected photo' });
    expect(preview).toHaveAttribute('src', 'blob:test/photo.png');
    expect(within(dialog).queryByRole('button', { name: 'Select from computer' })).toBeNull();
    // A caption of spaces is no caption.
    expect(shareButton(dialog)).toBeDisabled();

    await user.clear(caption(dialog));
    await user.type(caption(dialog), 'Sunset');
    await waitFor(() => expect(shareButton(dialog)).toBeEnabled());
  });

  it('keeps Share disabled for a caption without a photo', async () => {
    const { user, dialog } = await openDialog();
    await user.type(caption(dialog), 'Only words');
    expect(shareButton(dialog)).toBeDisabled();
  });

  it('takes a photo dropped on the drop area', async () => {
    const { dialog } = await openDialog();
    const jpeg = new File([new Uint8Array(10)], 'dropped.jpg', { type: 'image/jpeg' });
    const target = within(dialog).getByText('Drag a photo here');
    fireEvent.dragEnter(target, { dataTransfer: { files: [jpeg] } });
    fireEvent.dragOver(target, { dataTransfer: { files: [jpeg] } });
    fireEvent.drop(target, { dataTransfer: { files: [jpeg] } });

    expect(await within(dialog).findByRole('img')).toHaveAttribute('src', 'blob:test/dropped.jpg');
  });

  it.each([
    [
      'a text file',
      new File(['shopping list'], 'notes.txt', { type: 'text/plain' }),
      PHOTO_TYPE_MESSAGE,
    ],
    [
      'an SVG drawing',
      new File(['<svg/>'], 'x.svg', { type: 'image/svg+xml' }),
      PHOTO_TYPE_MESSAGE,
    ],
    ['a photo over 5 MB', png('big.png', 5 * 1024 * 1024 + 1), PHOTO_TOO_LARGE_MESSAGE],
  ])('refuses %s with an alert and keeps Share disabled', async (_name, file, message) => {
    const { user, dialog } = await openDialog();
    await user.upload(fileInput(dialog), file);
    await user.type(caption(dialog), 'Not a photo');

    expect(within(dialog).getByRole('alert')).toHaveTextContent(message);
    expect(within(dialog).queryByRole('img')).toBeNull();
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(shareButton(dialog)).toBeDisabled();
  });

  it('removes the photo and revokes its address', async () => {
    const { user, dialog } = await openDialog();
    await user.upload(fileInput(dialog), png());
    await user.type(caption(dialog), 'Sunset');
    await user.click(within(dialog).getByRole('button', { name: 'Remove photo' }));

    expect(within(dialog).queryByRole('img')).toBeNull();
    expect(within(dialog).getByRole('button', { name: 'Select from computer' })).toBeVisible();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:test/photo.png');
    await waitFor(() => expect(shareButton(dialog)).toBeDisabled());
  });

  it('revokes the previous address when another photo is picked', async () => {
    const { user, dialog } = await openDialog();
    await user.upload(fileInput(dialog), png('first.png'));
    await user.click(within(dialog).getByRole('button', { name: 'Remove photo' }));
    await user.upload(fileInput(dialog), png('second.png'));
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:test/first.png');
    expect(within(dialog).getByRole('img')).toHaveAttribute('src', 'blob:test/second.png');
  });

  it('clears the photo and the caption with Back', async () => {
    const { user, dialog } = await openDialog();
    await user.upload(fileInput(dialog), png());
    await user.type(caption(dialog), 'Another day');
    await user.click(within(dialog).getByRole('button', { name: 'Back' }));

    expect(within(dialog).queryByRole('img')).toBeNull();
    expect(caption(dialog)).toHaveValue('');
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:test/photo.png');
  });

  it('shares once with the photo and the trimmed caption, then closes and starts empty', async () => {
    const pending = deferred();
    const onShare = vi.fn(() => pending.promise);
    const { user, dialog } = await openDialog(onShare);
    const photo = png();
    await user.upload(fileInput(dialog), photo);
    await user.type(caption(dialog), '  Sunset over the bay  ');
    await waitFor(() => expect(shareButton(dialog)).toBeEnabled());

    await user.dblClick(shareButton(dialog));
    expect(onShare).toHaveBeenCalledTimes(1);
    expect(onShare).toHaveBeenCalledWith({ photo, caption: 'Sunset over the bay' });
    expect(shareButton(dialog)).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Back' })).toBeDisabled();

    // The dialog cannot be closed while sharing, and offers no close button.
    expect(within(dialog).queryByRole('button', { name: 'Close' })).toBeNull();
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: 'Create new post' })).toBeInTheDocument();

    pending.resolve();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await user.click(screen.getByRole('button', { name: 'Create post' }));
    const reopened = await screen.findByRole('dialog', { name: 'Create new post' });
    expect(within(reopened).queryByRole('img')).toBeNull();
    expect(caption(reopened)).toHaveValue('');
    expect(caption(reopened)).toBeEnabled();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:test/photo.png');
  });

  it('shows a failed share as an alert and keeps the dialog, the photo and the caption', async () => {
    const onShare = vi.fn(() =>
      Promise.reject(new Error('The photo is too large (at most 5 MB).')),
    );
    const { user, dialog } = await openDialog(onShare);
    await user.upload(fileInput(dialog), png());
    await user.type(caption(dialog), 'Sunset');
    await waitFor(() => expect(shareButton(dialog)).toBeEnabled());
    await user.click(shareButton(dialog));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'The photo is too large (at most 5 MB).',
    );
    expect(screen.getByRole('dialog', { name: 'Create new post' })).toBeInTheDocument();
    expect(caption(dialog)).toHaveValue('Sunset');
    expect(within(dialog).getByRole('img')).toBeInTheDocument();
    expect(shareButton(dialog)).toBeEnabled();
  });

  it('drops the alert of a failed share when the photo is replaced', async () => {
    const onShare = vi.fn(() => Promise.reject(new Error('The file is not a supported image')));
    const { user, dialog } = await openDialog(onShare);
    await user.upload(fileInput(dialog), png('broken.png'));
    await user.type(caption(dialog), 'Sunset');
    await waitFor(() => expect(shareButton(dialog)).toBeEnabled());
    await user.click(shareButton(dialog));
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Remove photo' }));
    expect(within(dialog).queryByRole('alert')).toBeNull();

    await user.upload(fileInput(dialog), png('good.png'));
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect(shareButton(dialog)).toBeEnabled();
  });

  it('keeps a draft when closed with Escape', async () => {
    const { user, dialog } = await openDialog();
    await user.type(caption(dialog), 'Draft');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await user.click(screen.getByRole('button', { name: 'Create post' }));
    const reopened = await screen.findByRole('dialog', { name: 'Create new post' });
    expect(caption(reopened)).toHaveValue('Draft');
  });

  it('revokes the address of the photo when it unmounts', async () => {
    const { user, dialog, unmount } = await openDialog();
    await user.upload(fileInput(dialog), png());
    unmount();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:test/photo.png');
  });
});
