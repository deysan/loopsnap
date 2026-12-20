import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { AuthRequestError } from '@/lib/auth/submit';
import { router } from '@/test/router';

import { LoginForm } from './login-form';

const errors = {
  email: 'Please enter a valid email address',
  password: 'Password must be at least 8 characters',
};

function setup(onSubmit = vi.fn<(data: unknown) => Promise<void>>().mockResolvedValue(undefined)) {
  const user = userEvent.setup();
  render(<LoginForm onSubmit={onSubmit} />);
  const email = screen.getByLabelText('Email');
  const password = screen.getByLabelText('Password');
  const button = screen.getByRole('button', { name: 'Sign in' });

  async function fill(values: { email?: string; password?: string }) {
    for (const [input, value] of [
      [email, values.email],
      [password, values.password],
    ] as const) {
      if (value === undefined) continue;
      await user.clear(input);
      if (value) await user.type(input, value);
    }
  }

  return { user, onSubmit, email, password, button, fill };
}

describe('LoginForm', () => {
  it('shows an error next to both fields of an empty form and does not submit', async () => {
    const { user, onSubmit, email, password, button } = setup();

    await user.click(button);

    expect(email).toHaveAccessibleDescription(errors.email);
    expect(password).toHaveAccessibleDescription(errors.password);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('reports an invalid email, then a short password, each on its own field', async () => {
    const { user, onSubmit, email, password, button, fill } = setup();

    await fill({ email: 'ada@', password: 'password123' });
    await user.click(button);

    expect(email).toHaveAttribute('aria-invalid', 'true');
    expect(email).toHaveAccessibleDescription(errors.email);
    expect(password).toHaveAttribute('aria-invalid', 'false');

    await fill({ email: 'ada@example.com', password: 'short' });
    await user.click(button);

    expect(email).toHaveAttribute('aria-invalid', 'false');
    expect(email).not.toHaveAccessibleDescription(errors.email);
    expect(password).toHaveAccessibleDescription(errors.password);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('submits valid data once, trimmed, and shows no errors', async () => {
    const { user, onSubmit, button, fill } = setup();

    await fill({ email: ' ada@example.com ', password: 'password123' });
    await user.click(button);

    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({
      email: 'ada@example.com',
      password: 'password123',
    });
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
  });

  it('masks the password and asks the browser for the saved one', () => {
    const { email, password } = setup();

    expect(password).toHaveAttribute('type', 'password');
    expect(password).toHaveAttribute('autocomplete', 'current-password');
    expect(email).toHaveAttribute('autocomplete', 'email');
  });

  it('works with the keyboard: tab order and Enter in the password field', async () => {
    const { user, onSubmit, email, password, button } = setup();

    await user.tab();
    expect(email).toHaveFocus();
    await user.keyboard('ada@');
    await user.tab();
    expect(password).toHaveFocus();
    await user.keyboard('password123');
    await user.tab();
    expect(button).toHaveFocus();

    await user.click(password);
    await user.keyboard('{Enter}');
    expect(email).toHaveAccessibleDescription(errors.email);
    expect(onSubmit).not.toHaveBeenCalled();

    await user.type(email, 'example.com');
    await user.click(password);
    await user.keyboard('{Enter}');
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({
      email: 'ada@example.com',
      password: 'password123',
    });
  });

  it('disables the form and shows progress while submitting', async () => {
    let finish: () => void = () => {};
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const { user, email, button, fill } = setup(vi.fn().mockReturnValue(pending));

    await fill({ email: 'ada@example.com', password: 'password123' });
    await user.click(button);

    expect(await screen.findByRole('button', { name: 'Signing in…' })).toBeDisabled();
    expect(email).toBeDisabled();

    finish();

    // Success navigates away; the form stays disabled until the page changes.
    await vi.waitFor(() => expect(router.replace).toHaveBeenCalledExactlyOnceWith('/'));
    expect(screen.getByRole('button', { name: 'Signing in…' })).toBeDisabled();
    expect(email).toBeDisabled();
  });

  it('goes to the home page after a successful sign-in, replacing the history entry', async () => {
    const { user, button, fill } = setup();

    await fill({ email: 'ada@example.com', password: 'password123' });
    await user.click(button);

    await vi.waitFor(() => expect(router.replace).toHaveBeenCalledExactlyOnceWith('/'));
    expect(router.push).not.toHaveBeenCalled();
  });

  it('shows one message for wrong credentials, keeps the email and lets the user retry', async () => {
    const refused = new AuthRequestError({ status: 401, code: 'INVALID_EMAIL_OR_PASSWORD' });
    const onSubmit = vi.fn().mockRejectedValueOnce(refused).mockResolvedValue(undefined);
    const { user, email, button, fill } = setup(onSubmit);

    await fill({ email: 'ada@example.com', password: 'wrongpass1' });
    await user.click(button);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Invalid email or password. Please try again.',
    );
    expect(email).toHaveValue('ada@example.com');
    expect(email).toHaveAttribute('aria-invalid', 'false');
    expect(router.replace).not.toHaveBeenCalled();

    await fill({ password: 'password123' });
    await user.click(button);

    await vi.waitFor(() => expect(router.replace).toHaveBeenCalledExactlyOnceWith('/'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('asks the user to wait when the backend rate-limits sign-in', async () => {
    const limited = new AuthRequestError({ status: 429 });
    const { user, button, fill } = setup(vi.fn().mockRejectedValue(limited));

    await fill({ email: 'ada@example.com', password: 'password123' });
    await user.click(button);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Too many attempts. Please wait a moment and try again.',
    );
  });

  it('is disabled in the server HTML, until React can handle the submit', () => {
    const container = document.createElement('div');
    container.innerHTML = renderToString(<LoginForm />);

    expect(container.querySelector('fieldset')).toBeDisabled();
  });

  it('posts the form, so a submit before hydration never puts the password in the URL', () => {
    const { button } = setup();

    expect(button.closest('form')).toHaveAttribute('method', 'post');
  });

  it('shows the generic alert when the server fails, never as a wrong password', async () => {
    const { user, button, fill } = setup(
      vi.fn().mockRejectedValue(new AuthRequestError({ status: 502, message: 'Bad Gateway' })),
    );

    await fill({ email: 'ada@example.com', password: 'password123' });
    await user.click(button);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Something went wrong. Please try again.',
    );
    expect(button).toBeEnabled();
    expect(router.replace).not.toHaveBeenCalled();
  });
});
