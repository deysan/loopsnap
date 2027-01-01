import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { CreatePost } from '@/components/posts/create-post';
import { TrpcProvider } from '@/components/trpc/trpc-provider';
import { EditProfile } from '@/components/users/edit-profile';
import { OFFLINE_MESSAGE } from '@/lib/api-messages';
import { LIMITS_FAILED, WITHDRAW_FAILED } from '@/lib/motion/messages';
import { makeLimits } from '@/test/loops';
import { MotionServer } from '@/test/motion-server';

const WITHDRAW = 'animations.withdrawConsent';
let server: MotionServer;

beforeEach(() => {
  server = new MotionServer();
  vi.stubGlobal('fetch', server.fetch);
  vi.stubGlobal(
    'URL',
    Object.assign(URL, { createObjectURL: () => 'blob:test/photo', revokeObjectURL: vi.fn() }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const part = () => screen.findByRole('region', { name: 'Motion' });
const takeBack = async () =>
  within(await part()).findByRole('button', { name: 'Take back consent' });
const question = () => screen.findByRole('dialog', { name: 'Take back your consent?' });
const questionCloses = () =>
  waitFor(() => expect(screen.queryByRole('dialog', { name: /take back/i })).toBeNull());
const isGone = async () => {
  expect(await within(await part()).findByText(/You have not agreed/)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Take back consent' })).toBeNull();
};

/** Opens "Edit profile" on one's own profile. */
async function openSettings() {
  const user = userEvent.setup();
  render(
    <TrpcProvider>
      <EditProfile profile={{ name: 'Ada', bio: null, website: null }} />
      <CreatePost />
    </TrpcProvider>,
  );
  const open = () => user.click(screen.getByRole('button', { name: 'Edit profile' }));
  await open();
  return { user, open };
}

it('takes the consent back after a question, and keeps what was typed in the form', async () => {
  const { user } = await openSettings();
  await user.type(screen.getByLabelText('Name'), ' Lovelace');
  await user.click(await takeBack());
  expect(await question()).toHaveTextContent(/already sent cannot be called back/);
  await user.click(within(await question()).getByRole('button', { name: 'Keep consent' }));
  await questionCloses();
  expect(server.count(WITHDRAW)).toBe(0);
  await waitFor(async () => expect(await takeBack()).toHaveFocus());

  await user.click(await takeBack());
  await user.click(within(await question()).getByRole('button', { name: 'Take back' }));
  await questionCloses();
  await isGone();
  expect(server.limits.hasConsent).toBe(false);
  // The button is gone, so the focus goes to the part it was in.
  await waitFor(async () => expect(await part()).toHaveFocus());
  expect(screen.getByLabelText('Name')).toHaveValue('Ada Lovelace');
});

it('waits for a slow answer, also when the limits are read again meanwhile', async () => {
  const { user } = await openSettings();
  await user.click(await takeBack());
  const release = server.hold(WITHDRAW);
  const confirm = within(await question()).getByRole('button', { name: 'Take back' });
  await user.click(confirm);
  await user.click(confirm);
  await user.keyboard('{Escape}');
  act(() => void window.dispatchEvent(new Event('visibilitychange')));
  // Behind the question, so hidden from a screen reader.
  await waitFor(() => expect(screen.getByText(/You have not agreed/)).toBeInTheDocument());
  expect(await question()).toBeInTheDocument();
  expect(server.count(WITHDRAW)).toBe(1);

  release();
  await questionCloses();
  await isGone();
});

it('keeps the consent after an error, and the question with it', async () => {
  const { user } = await openSettings();
  await user.click(await takeBack());
  server.refuse(WITHDRAW, 500);
  const dialog = within(await question());
  await user.click(dialog.getByRole('button', { name: 'Take back' }));
  expect(await dialog.findByRole('alert')).toHaveTextContent(WITHDRAW_FAILED);
  expect(server.limits.hasConsent).toBe(true);

  // The next question starts without the old error.
  await user.click(dialog.getByRole('button', { name: 'Keep consent' }));
  await questionCloses();
  await user.click(await takeBack());
  expect(within(await question()).queryByRole('alert')).toBeNull();
});

it('ends well on the next try when only the answer was lost', async () => {
  const { user } = await openSettings();
  await user.click(await takeBack());
  server.lose(WITHDRAW);
  const dialog = within(await question());
  await user.click(dialog.getByRole('button', { name: 'Take back' }));
  expect(await dialog.findByRole('alert')).toHaveTextContent(OFFLINE_MESSAGE);
  await user.click(dialog.getByRole('button', { name: 'Take back' }));
  await questionCloses();
  await isGone();
});

it('offers another try when it cannot tell whether the user has agreed', async () => {
  server.refuse('animations.limits', 400);
  const { user } = await openSettings();
  const alert = await within(await part()).findByRole('alert');
  expect(alert).toHaveTextContent(LIMITS_FAILED);
  await user.click(within(alert).getByRole('button', { name: 'Try again' }));
  expect(await takeBack()).toBeInTheDocument();
});

it('knows about a consent given in "Create new post", and the other way round', async () => {
  server.limits = makeLimits({ hasConsent: false });
  const { user, open } = await openSettings();
  await isGone();
  await user.keyboard('{Escape}');

  const askForLoop = async (isNew: boolean) => {
    await user.click(await screen.findByRole('button', { name: 'Create post' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'Create new post' }));
    if (isNew) {
      const file = new File([new Uint8Array(10)], 'photo.png', { type: 'image/png' });
      await user.upload(dialog.getByLabelText('Photo file'), file);
      await user.click(dialog.getByRole('button', { name: 'Animate' }));
      await user.click(dialog.getByRole('radio', { name: /^Water and sky/ }));
    }
    await waitFor(() => expect(dialog.getByRole('button', { name: 'Create loop' })).toBeEnabled());
    await user.click(dialog.getByRole('button', { name: 'Create loop' }));
    return within(await screen.findByRole('dialog', { name: /other companies/ }));
  };
  const consent = await askForLoop(true);
  await user.click(consent.getByRole('checkbox'));
  // The loop itself does not start, so the photo stays for the next one.
  server.refuse('animations.create', 400);
  await user.click(consent.getByRole('button', { name: 'Agree' }));
  await screen.findByRole('alert');
  await user.keyboard('{Escape}');

  await open();
  await user.click(await takeBack());
  await user.click(within(await question()).getByRole('button', { name: 'Take back' }));
  await questionCloses();
  await isGone();
  await user.keyboard('{Escape}');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

  expect((await askForLoop(false)).getByRole('checkbox')).not.toBeChecked();
});
