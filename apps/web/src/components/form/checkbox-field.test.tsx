import { zodResolver } from '@hookform/resolvers/zod';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useForm } from 'react-hook-form';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { CheckboxField } from './checkbox-field';

const ERROR = 'Please agree first';
const schema = z.object({ agreed: z.boolean().refine((agreed) => agreed, ERROR) });
type Values = z.infer<typeof schema>;

function TestForm({
  onSubmit,
  isDisabled,
}: {
  onSubmit: (values: Values) => void;
  isDisabled: boolean;
}) {
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { agreed: false },
  });

  return (
    <form noValidate onSubmit={(event) => void form.handleSubmit(onSubmit)(event)}>
      <fieldset disabled={isDisabled}>
        <CheckboxField control={form.control} name="agreed" label="I agree" />
        <button type="submit">Submit</button>
      </fieldset>
      <button type="button" onClick={() => form.setError('agreed', { type: 'server' })}>
        Fail
      </button>
    </form>
  );
}

function setup({ isDisabled = false } = {}) {
  const onSubmit = vi.fn<(values: Values) => void>();
  const user = userEvent.setup();
  render(<TestForm onSubmit={onSubmit} isDisabled={isDisabled} />);
  return {
    onSubmit,
    user,
    // A string matches the whole name.
    checkbox: screen.getByRole('checkbox', { name: 'I agree' }),
    submit: () => user.click(screen.getByRole('button', { name: 'Submit' })),
  };
}

describe('CheckboxField', () => {
  it('starts with the default value and without an error', () => {
    const { checkbox } = setup();

    expect(checkbox).not.toBeChecked();
    expect(checkbox).toHaveAttribute('aria-invalid', 'false');
    expect(checkbox).not.toHaveAttribute('aria-describedby');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('is toggled by a click on its text and by Space', async () => {
    const { checkbox, user } = setup();

    await user.click(screen.getByText('I agree'));
    expect(checkbox).toBeChecked();

    checkbox.focus();
    await user.keyboard(' ');
    expect(checkbox).not.toBeChecked();
  });

  it('announces the error, takes the focus and keeps its name', async () => {
    const { checkbox, onSubmit, submit } = setup();

    await submit();

    expect(onSubmit).not.toHaveBeenCalled();
    expect(checkbox).toHaveAttribute('aria-invalid', 'true');
    expect(checkbox).toHaveAccessibleDescription(ERROR);
    expect(checkbox).toHaveAccessibleName('I agree');
    expect(checkbox).toHaveFocus();
    expect(screen.getByRole('alert')).toHaveTextContent(ERROR);
  });

  it('clears the error when it is ticked, and submits a boolean', async () => {
    const { checkbox, onSubmit, submit, user } = setup();

    await submit();
    await user.click(checkbox);

    expect(checkbox).toHaveAttribute('aria-invalid', 'false');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await submit();
    expect(onSubmit).toHaveBeenCalledExactlyOnceWith({ agreed: true }, expect.anything());
  });

  it('does not point at an error element when the error has no message', async () => {
    const { checkbox, user } = setup();

    await user.click(screen.getByRole('button', { name: 'Fail' }));

    expect(checkbox).toHaveAttribute('aria-invalid', 'true');
    expect(checkbox).not.toHaveAttribute('aria-describedby');
  });

  it('is disabled in a disabled fieldset', async () => {
    const { checkbox, user } = setup({ isDisabled: true });

    await user.click(screen.getByText('I agree'));

    expect(checkbox).toBeDisabled();
    expect(checkbox).not.toBeChecked();
  });
});
