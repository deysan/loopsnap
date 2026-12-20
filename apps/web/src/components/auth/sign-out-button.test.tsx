import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { signOut } from '@/lib/auth/submit';
import { router } from '@/test/router';

import { SignOutButton } from './sign-out-button';

vi.mock('@/lib/auth/submit', () => ({ signOut: vi.fn() }));

const signOutRequest = vi.mocked(signOut);

function deferred() {
  let resolve: () => void = () => {};
  let reject: (error: Error) => void = () => {};
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function clickSignOut() {
  await userEvent.setup().click(screen.getByRole('button', { name: 'Sign out' }));
}

beforeEach(() => {
  signOutRequest.mockReset();
});

describe('SignOutButton', () => {
  it('shows progress and cannot be pressed again while the request runs', async () => {
    const request = deferred();
    signOutRequest.mockReturnValue(request.promise);
    render(<SignOutButton />);

    await clickSignOut();

    const busy = screen.getByRole('button', { name: 'Signing out…' });
    expect(busy).toBeDisabled();
    expect(signOutRequest).toHaveBeenCalledOnce();
    expect(router.replace).not.toHaveBeenCalled();

    await act(async () => {
      request.resolve();
      await request.promise;
    });
  });

  it('goes to the sign-in page and drops cached pages once the backend confirmed', async () => {
    signOutRequest.mockResolvedValue(undefined);
    render(<SignOutButton />);

    await clickSignOut();

    await vi.waitFor(() => expect(router.replace).toHaveBeenCalledExactlyOnceWith('/login'));
    expect(router.refresh).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: 'Signing out…' })).toBeDisabled();
  });

  it('shows an error, stays on the page and lets the user retry when sign-out fails', async () => {
    signOutRequest.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(undefined);
    render(<SignOutButton />);

    await clickSignOut();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not sign out. Please try again.',
    );
    const button = screen.getByRole('button', { name: 'Sign out' });
    expect(button).toBeEnabled();
    expect(button).toHaveFocus();
    expect(router.replace).not.toHaveBeenCalled();

    await clickSignOut();

    await vi.waitFor(() => expect(router.replace).toHaveBeenCalledExactlyOnceWith('/login'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
