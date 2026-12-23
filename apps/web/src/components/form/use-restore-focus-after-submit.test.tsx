import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { LoginForm } from '@/components/auth/login-form';
import { router } from '@/test/router';

// The hook is tested through a real form. jsdom does not move focus off a control that becomes
// disabled, so each test blurs it while the submit is pending, as a browser does.

function deferred() {
  let resolve: () => void = () => {};
  let reject: (error: Error) => void = () => {};
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setup() {
  const request = deferred();
  const user = userEvent.setup();
  render(
    <>
      <button type="button">Elsewhere</button>
      <LoginForm onSubmit={() => request.promise} />
    </>,
  );
  const email = screen.getByLabelText('Email');
  const password = screen.getByLabelText('Password');

  async function submitValid() {
    await user.type(email, 'ada@example.com');
    await user.type(password, 'password123');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('button', { name: 'Signing in…' });
  }

  function loseFocus() {
    act(() => {
      (document.activeElement as HTMLElement | null)?.blur();
    });
    expect(document.body).toHaveFocus();
  }

  return { request, user, email, submitValid, loseFocus };
}

/** Lets the hook's effect run, which comes after the render, to prove that it moves no focus. */
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 0)));

describe('useRestoreFocusAfterSubmit', () => {
  it('focuses the submit button after a failed submit dropped focus to the page', async () => {
    const { request, submitValid, loseFocus } = setup();
    await submitValid();
    loseFocus();

    act(() => request.reject(new Error('network')));

    expect(await screen.findByRole('alert')).toHaveTextContent('Something went wrong');
    // The hook gives the focus back in an effect, just after the render that shows the alert.
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Sign in' })).toHaveFocus());
  });

  it('moves no focus after a successful submit: the form stays disabled while the page navigates', async () => {
    const { request, submitValid, loseFocus } = setup();
    await submitValid();
    loseFocus();

    act(() => request.resolve());

    await vi.waitFor(() => expect(router.replace).toHaveBeenCalledOnce());
    await settle();
    expect(screen.getByRole('button', { name: 'Signing in…' })).toBeDisabled();
    expect(document.body).toHaveFocus();
  });

  it('leaves focus where the user moved it during the submit', async () => {
    const { request, submitValid } = setup();
    await submitValid();
    const elsewhere = screen.getByRole('button', { name: 'Elsewhere' });
    act(() => elsewhere.focus());

    act(() => request.reject(new Error('network')));

    await screen.findByRole('alert');
    await settle();
    expect(elsewhere).toHaveFocus();
  });

  it('leaves the first invalid field focused after a validation error', async () => {
    const { user, email } = setup();
    await user.type(email, 'not-an-email');

    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(email).toHaveAttribute('aria-invalid', 'true');
    expect(email).toHaveFocus();
  });
});
