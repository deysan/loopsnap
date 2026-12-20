import { zodResolver } from '@hookform/resolvers/zod';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useForm } from 'react-hook-form';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { useFormSubmit } from './use-form-submit';

const schema = z.object({ title: z.string().trim().min(1, { error: 'Required' }) });
type Values = z.input<typeof schema>;
type Data = z.output<typeof schema>;

type Options = Parameters<typeof useFormSubmit<Values, unknown, Data>>[1];

function TestForm(options: Options) {
  const form = useForm<Values, unknown, Data>({
    resolver: zodResolver(schema),
    defaultValues: { title: '' },
  });
  const { submit, isBusy } = useFormSubmit(form, options);

  return (
    <form onSubmit={submit}>
      <input aria-label="Title" {...form.register('title')} />
      {form.formState.errors.root && <p role="alert">{form.formState.errors.root.message}</p>}
      <button type="submit" disabled={isBusy}>
        Save
      </button>
    </form>
  );
}

function deferred() {
  let resolve: () => void = () => {};
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

async function fillAndSubmit(value: string) {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('Title'), value);
  await user.click(screen.getByRole('button', { name: 'Save' }));
  return user;
}

describe('useFormSubmit', () => {
  it('passes the validated data and calls onSuccess once after it resolved', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    const onSuccess = vi.fn();
    render(<TestForm onSubmit={onSubmit} onSuccess={onSuccess} />);

    await fillAndSubmit('  Hello ');

    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({ title: 'Hello' });
    expect(onSuccess).toHaveBeenCalledOnce();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('calls onSuccess only after onSubmit settled', async () => {
    const request = deferred();
    const onSuccess = vi.fn();
    render(<TestForm onSubmit={() => request.promise} onSuccess={onSuccess} />);

    await fillAndSubmit('Hello');
    expect(onSuccess).not.toHaveBeenCalled();

    request.resolve();
    await vi.waitFor(() => expect(onSuccess).toHaveBeenCalledOnce());
  });

  it('stays busy after a successful submit, so a second click sends nothing', async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<TestForm onSubmit={onSubmit} />);

    const user = await fillAndSubmit('Hello');
    const button = screen.getByRole('button', { name: 'Save' });
    await vi.waitFor(() => expect(button).toBeDisabled());
    await user.click(button);

    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('shows the mapped message as the root error and becomes usable again', async () => {
    const failure = new Error('refused');
    const errorMessage = vi.fn().mockReturnValue('Mapped message');
    const onSuccess = vi.fn();
    render(
      <TestForm
        onSubmit={vi.fn().mockRejectedValue(failure)}
        onSuccess={onSuccess}
        errorMessage={errorMessage}
      />,
    );

    await fillAndSubmit('Hello');

    expect(await screen.findByRole('alert')).toHaveTextContent('Mapped message');
    expect(errorMessage).toHaveBeenCalledExactlyOnceWith(failure);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('shows the generic message when no mapper is given', async () => {
    render(<TestForm onSubmit={vi.fn().mockRejectedValue(new Error('refused'))} />);

    await fillAndSubmit('Hello');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Something went wrong. Please try again.',
    );
  });

  it('clears the root error on the next attempt and succeeds', async () => {
    const onSubmit = vi
      .fn()
      .mockRejectedValueOnce(new Error('refused'))
      .mockResolvedValueOnce(undefined);
    const onSuccess = vi.fn();
    render(<TestForm onSubmit={onSubmit} onSuccess={onSuccess} />);

    const user = await fillAndSubmit('Hello');
    await screen.findByRole('alert');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await vi.waitFor(() => expect(onSuccess).toHaveBeenCalledOnce());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('does not call onSubmit for invalid data', async () => {
    const onSubmit = vi.fn();
    render(<TestForm onSubmit={onSubmit} />);

    await userEvent.setup().click(screen.getByRole('button', { name: 'Save' }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });
});
