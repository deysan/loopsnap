import { zodResolver } from '@hookform/resolvers/zod';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useForm } from 'react-hook-form';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { TextField } from './text-field';

const schema = z.object({
  email: z.email('Enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});
type Values = z.infer<typeof schema>;

function TestForm({ onSubmit }: { onSubmit: (values: Values) => void }) {
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { email: '', password: '' },
  });

  return (
    <form noValidate onSubmit={(event) => void form.handleSubmit(onSubmit)(event)}>
      <TextField
        control={form.control}
        name="email"
        label="Email"
        type="email"
        autoComplete="email"
      />
      <TextField
        control={form.control}
        name="password"
        label="Password"
        type="password"
        autoComplete="new-password"
        description="Use at least 8 characters."
      />
      <button type="submit">Submit</button>
    </form>
  );
}

function ServerErrorForm() {
  const form = useForm<Values>({ defaultValues: { email: '', password: '' } });

  return (
    <form>
      <TextField control={form.control} name="email" label="Email" />
      <button type="button" onClick={() => form.setError('email', { type: 'server' })}>
        Fail
      </button>
    </form>
  );
}

function setup() {
  const onSubmit = vi.fn<(values: Values) => void>();
  const user = userEvent.setup();
  render(<TestForm onSubmit={onSubmit} />);
  return {
    onSubmit,
    user,
    email: screen.getByLabelText('Email'),
    password: screen.getByLabelText('Password'),
    submit: () => user.click(screen.getByRole('button', { name: 'Submit' })),
  };
}

describe('TextField', () => {
  it('links the label to the input and starts without an error', () => {
    const { email } = setup();

    expect(email).toHaveAttribute('aria-invalid', 'false');
    expect(email).not.toHaveAttribute('aria-describedby');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('passes input props through to the input', () => {
    const { email, password } = setup();

    expect(email).toHaveAttribute('type', 'email');
    expect(email).toHaveAttribute('autocomplete', 'email');
    expect(password).toHaveAttribute('type', 'password');
    expect(password).toHaveAttribute('autocomplete', 'new-password');
  });

  it('describes the input with its description before any error', () => {
    const { password } = setup();

    expect(password).toHaveAccessibleDescription('Use at least 8 characters.');
  });

  it('shows the schema error, marks the input invalid and announces the error', async () => {
    const { email, onSubmit, submit, user } = setup();

    await user.type(email, 'not-an-email');
    await submit();

    expect(onSubmit).not.toHaveBeenCalled();
    expect(email).toHaveAttribute('aria-invalid', 'true');
    expect(email).toHaveAccessibleDescription('Enter a valid email address');
    expect(screen.getAllByRole('alert')).toHaveLength(2);
  });

  it('announces both the description and the error', async () => {
    const { password, submit } = setup();

    await submit();

    expect(password).toHaveAccessibleDescription(
      'Use at least 8 characters. Password must be at least 8 characters',
    );
  });

  it('clears the error and submits the parsed values once the input is valid', async () => {
    const { email, password, onSubmit, submit, user } = setup();

    await submit();
    await user.type(email, 'ada@example.com');
    await user.type(password, 'correct-horse');
    await submit();

    expect(onSubmit).toHaveBeenCalledWith(
      { email: 'ada@example.com', password: 'correct-horse' },
      expect.anything(),
    );
    expect(email).toHaveAttribute('aria-invalid', 'false');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('does not point at an error element when the error has no message', async () => {
    const user = userEvent.setup();
    render(<ServerErrorForm />);

    await user.click(screen.getByRole('button', { name: 'Fail' }));

    const email = screen.getByLabelText('Email');
    expect(email).toHaveAttribute('aria-invalid', 'true');
    expect(email).not.toHaveAttribute('aria-describedby');
  });

  it('disables the input through the form and marks the field disabled', () => {
    function DisabledForm() {
      const form = useForm<Values>({ defaultValues: { email: '', password: '' } });
      return <TextField control={form.control} name="email" label="Email" disabled />;
    }
    render(<DisabledForm />);

    const email = screen.getByLabelText('Email');
    expect(email).toBeDisabled();
    expect(email.closest('[data-slot="field"]')).toHaveAttribute('data-disabled', 'true');
  });
});
