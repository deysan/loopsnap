import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useTheme } from 'next-themes';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ThemeToggle } from './theme-toggle';

vi.mock('next-themes', () => ({ useTheme: vi.fn() }));

const setTheme = vi.fn();

function mockTheme(theme: string) {
  vi.mocked(useTheme).mockReturnValue({ theme, setTheme, themes: [] });
}

async function openMenu() {
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Toggle theme' }));
  return user;
}

beforeEach(() => {
  setTheme.mockReset();
  mockTheme('system');
});

describe('ThemeToggle', () => {
  it('offers the light, dark and system themes', async () => {
    render(<ThemeToggle />);

    await openMenu();

    const items = await screen.findAllByRole('menuitemradio');
    expect(items.map((item) => item.textContent)).toEqual(['Light', 'Dark', 'System']);
  });

  it('marks the current theme as checked', async () => {
    mockTheme('dark');
    render(<ThemeToggle />);

    await openMenu();

    expect(await screen.findByRole('menuitemradio', { name: 'Dark' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByRole('menuitemradio', { name: 'System' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
  });

  it('switches to the chosen theme', async () => {
    render(<ThemeToggle />);

    const user = await openMenu();
    await user.click(await screen.findByRole('menuitemradio', { name: 'Dark' }));

    expect(setTheme).toHaveBeenCalledExactlyOnceWith('dark');
  });

  it('closes after a choice, so the next press opens it again', async () => {
    render(<ThemeToggle />);

    const user = await openMenu();
    await user.click(await screen.findByRole('menuitemradio', { name: 'Dark' }));

    const trigger = screen.getByRole('button', { name: 'Toggle theme' });
    await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'false'));
    await user.click(trigger);
    await waitFor(() => expect(trigger).toHaveAttribute('aria-expanded', 'true'));
  });
});
