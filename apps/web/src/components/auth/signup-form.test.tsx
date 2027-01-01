import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { AuthRequestError } from '@/lib/auth/submit';
import { router } from '@/test/router';

import { SignupForm } from './signup-form';

const errors = {
  name: 'Name must be at least 2 characters',
  email: 'Please enter a valid email address',
  password: 'Password must be at least 8 characters',
  confirm: 'Please confirm your password',
  mismatch: 'Passwords do not match',
  adult: 'You must confirm that you are 18 or older to sign up',
};

function setup(onSubmit = vi.fn<(data: unknown) => Promise<void>>().mockResolvedValue(undefined)) {
  const user = userEvent.setup();
  render(<SignupForm onSubmit={onSubmit} />);
  const fields = {
    name: screen.getByLabelText('Name'),
    email: screen.getByLabelText('Email'),
    password: screen.getByLabelText('Password'),
    confirmPassword: screen.getByLabelText('Confirm Password'),
  };
  const adult = screen.getByRole('checkbox', { name: 'I am 18 or older' });
  const button = screen.getByRole('button', { name: 'Create account' });

  /** Types the texts, and ticks the checkbox when `isAdult` is given. */
  async function fill({
    isAdult,
    ...values
  }: Partial<Record<keyof typeof fields, string>> & { isAdult?: true }) {
    if (isAdult) await user.click(adult);
    for (const [key, value] of Object.entries(values)) {
      const input = fields[key as keyof typeof fields];
      await user.clear(input);
      if (value) await user.type(input, value);
    }
  }

  return { user, onSubmit, fields, adult, button, fill };
}

const texts = {
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  password: 'password123',
  confirmPassword: 'password123',
};
const valid = { ...texts, isAdult: true } as const;

describe('SignupForm', () => {
  it('shows an error next to every field of an empty form and does not submit', async () => {
    const { user, onSubmit, fields, adult, button } = setup();

    await user.click(button);

    expect(fields.name).toHaveAccessibleDescription(errors.name);
    expect(fields.email).toHaveAccessibleDescription(errors.email);
    expect(fields.password).toHaveAccessibleDescription(errors.password);
    expect(fields.confirmPassword).toHaveAccessibleDescription(errors.confirm);
    expect(adult).toHaveAccessibleDescription(errors.adult);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('asks for the age: the box is not ticked, and without it nothing is sent', async () => {
    const { user, onSubmit, fields, adult, button, fill } = setup();
    expect(adult).not.toBeChecked();

    await fill(texts);
    await user.click(button);

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(adult).toHaveAttribute('aria-invalid', 'true');
    expect(adult).toHaveAccessibleDescription(errors.adult);
    expect(adult).toHaveFocus();
    for (const [name, value] of Object.entries(texts)) {
      expect(fields[name as keyof typeof fields]).toHaveValue(value);
    }

    await user.click(screen.getByText('I am 18 or older'));
    await user.click(button);

    expect(onSubmit).toHaveBeenCalledExactlyOnceWith(valid);
  });

  it.each([
    ['a one-letter name', { name: 'A' }, 'name', errors.name],
    [
      'a name of 101 characters',
      { name: 'n'.repeat(101) },
      'name',
      'Name must be at most 100 characters',
    ],
    ['an invalid email', { email: 'not-an-email' }, 'email', errors.email],
    [
      'a 7-character password',
      { password: 'short12', confirmPassword: 'short12' },
      'password',
      errors.password,
    ],
    [
      'passwords that do not match',
      { confirmPassword: 'password124' },
      'confirmPassword',
      errors.mismatch,
    ],
  ] as const)(
    'rejects %s with an error on that field only',
    async (_case, override, field, message) => {
      const { user, onSubmit, fields, adult, button, fill } = setup();

      await fill({ ...valid, ...override });
      await user.click(button);

      expect(fields[field]).toHaveAttribute('aria-invalid', 'true');
      expect(fields[field]).toHaveAccessibleDescription(message);
      for (const other of Object.values(fields).filter((input) => input !== fields[field])) {
        expect(other).toHaveAttribute('aria-invalid', 'false');
      }
      expect(adult).toHaveAttribute('aria-invalid', 'false');
      expect(onSubmit).not.toHaveBeenCalled();
    },
  );

  it('keeps an error on a cleared confirmation', async () => {
    const { user, fields, button, fill } = setup();

    await fill({ ...valid, confirmPassword: 'password124' });
    await user.click(button);
    await fill({ confirmPassword: '' });
    await user.click(button);

    expect(fields.confirmPassword).toHaveAccessibleDescription(errors.confirm);
  });

  it('clears the mismatch as soon as the password is changed to match', async () => {
    const { user, fields, button, fill } = setup();

    await fill({ ...valid, confirmPassword: 'password124' });
    await user.click(button);
    expect(fields.confirmPassword).toHaveAccessibleDescription(errors.mismatch);

    await fill({ password: 'password124' });

    expect(fields.confirmPassword).toHaveAttribute('aria-invalid', 'false');
  });

  it('submits valid data once, trimmed, and shows no errors', async () => {
    const { user, onSubmit, button, fill } = setup();

    await fill({ ...valid, name: ' Ada Lovelace ', email: 'ada@example.com ' });
    await user.click(button);

    expect(onSubmit).toHaveBeenCalledExactlyOnceWith(valid);
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
  });

  it('removes the error of a fixed field and keeps the others', async () => {
    const { user, fields, button, fill } = setup();

    await user.click(button);
    await fill({ name: 'Ada' });

    expect(fields.name).toHaveAttribute('aria-invalid', 'false');
    expect(fields.name).not.toHaveAccessibleDescription(errors.name);
    expect(fields.email).toHaveAccessibleDescription(errors.email);
    expect(fields.password).toHaveAccessibleDescription(errors.password);
    expect(fields.confirmPassword).toHaveAccessibleDescription(errors.confirm);
  });

  it('masks both password fields', () => {
    const { fields } = setup();

    expect(fields.password).toHaveAttribute('type', 'password');
    expect(fields.confirmPassword).toHaveAttribute('type', 'password');
  });

  it('works with the keyboard: tab order and Enter to submit', async () => {
    const { user, onSubmit, fields, adult, button } = setup();

    await user.tab();
    expect(fields.name).toHaveFocus();
    await user.keyboard('Ada Lovelace');
    await user.tab();
    expect(fields.email).toHaveFocus();
    await user.keyboard('ada@example.com');
    await user.tab();
    expect(fields.password).toHaveFocus();
    await user.keyboard('password123');
    await user.tab();
    expect(fields.confirmPassword).toHaveFocus();
    await user.keyboard('password123');
    await user.tab();
    expect(adult).toHaveFocus();
    await user.keyboard(' ');
    await user.tab();
    expect(button).toHaveFocus();

    await user.click(fields.confirmPassword);
    await user.keyboard('{Enter}');

    expect(onSubmit).toHaveBeenCalledExactlyOnceWith(valid);
  });

  it('disables the form and shows progress while submitting', async () => {
    let finish: () => void = () => {};
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const { user, fields, adult, fill } = setup(vi.fn().mockReturnValue(pending));

    await fill(valid);
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    const busy = await screen.findByRole('button', { name: 'Creating account…' });
    expect(busy).toBeDisabled();
    expect(fields.email).toBeDisabled();
    expect(adult).toBeDisabled();

    finish();

    // Success navigates away; the form stays disabled until the page changes.
    await vi.waitFor(() => expect(router.replace).toHaveBeenCalledExactlyOnceWith('/'));
    expect(screen.getByRole('button', { name: 'Creating account…' })).toBeDisabled();
    expect(fields.email).toBeDisabled();
  });

  it('goes to the home page after a successful sign-up, replacing the history entry', async () => {
    const { user, button, fill } = setup();

    await fill(valid);
    await user.click(button);

    await vi.waitFor(() => expect(router.replace).toHaveBeenCalledExactlyOnceWith('/'));
    expect(router.push).not.toHaveBeenCalled();
  });

  it('says the email is taken when the backend refuses it, and stays on the page', async () => {
    const taken = new AuthRequestError({
      status: 422,
      code: 'USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL',
    });
    const { user, fields, button, fill } = setup(vi.fn().mockRejectedValue(taken));

    await fill(valid);
    await user.click(button);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'An account with this email already exists.',
    );
    expect(fields.email).toHaveValue('ada@example.com');
    expect(button).toBeEnabled();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('posts the form, so a submit before hydration never puts the password in the URL', () => {
    const { button } = setup();

    expect(button.closest('form')).toHaveAttribute('method', 'post');
  });

  it('shows a form-level alert when submitting fails, and keeps the values', async () => {
    const onSubmit = vi
      .fn()
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValue(undefined);
    const { user, fields, button, fill } = setup(onSubmit);

    await fill(valid);
    await user.click(button);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Something went wrong. Please try again.',
    );
    expect(fields.name).toHaveValue('Ada Lovelace');

    await user.click(button);

    expect(onSubmit).toHaveBeenCalledTimes(2);
    expect(onSubmit).toHaveBeenLastCalledWith(valid);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(router.replace).toHaveBeenCalledOnce();
  });
});
