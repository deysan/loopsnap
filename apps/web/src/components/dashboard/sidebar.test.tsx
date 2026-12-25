import { focusManager } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TrpcProvider } from '@/components/trpc/trpc-provider';
import { addressOf, trpcData } from '@/test/trpc';

import { Sidebar } from './sidebar';

vi.mock('next-themes', () => ({ useTheme: () => ({ theme: 'system', setTheme: vi.fn() }) }));

const user = {
  id: 'u1',
  name: 'Ada Lovelace',
  email: 'ada.lovelace.with.a.very.long.address@example.com',
  image: null,
};

/** What `GET /api/me` answers. */
let me: typeof user;

beforeEach(() => {
  me = user;
  vi.stubGlobal(
    'fetch',
    vi.fn<typeof fetch>((input) =>
      Promise.resolve(addressOf(input).includes('/api/me') ? Response.json(me) : trpcData([])),
    ),
  );
});

afterEach(() => {
  focusManager.setFocused(undefined);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Sidebar', () => {
  it('shows the signed-in user with the theme switcher and sign-out', () => {
    render(<Sidebar user={user} />, { wrapper: TrpcProvider });

    expect(screen.getByRole('heading', { name: 'Your account' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: "Ada Lovelace's profile picture" })).toBeInTheDocument();
    const name = screen.getByText('Ada Lovelace');
    const email = screen.getByText(user.email);
    expect(name).toHaveClass('truncate');
    expect(name).toHaveAttribute('href', `/users/${user.id}`);
    expect(email).toHaveClass('truncate');
    expect(email).toHaveAttribute('title', user.email);
    // The name is the main line, the email comes after it.
    expect(name.compareDocumentPosition(email) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Change avatar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Toggle theme' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
  });

  it('never mixes two users when another one signed in in a second tab', async () => {
    const bob = { id: 'u2', name: 'Bob Kahn', email: 'bob@example.com', image: null };
    me = bob;
    vi.useFakeTimers({ toFake: ['Date'] });
    render(<Sidebar user={user} />, { wrapper: TrpcProvider });

    // The tab gets the focus back after the user's data has gone stale.
    vi.setSystemTime(Date.now() + 60_000);
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });

    expect(await screen.findByText('Bob Kahn')).toBeInTheDocument();
    expect(screen.getByText('bob@example.com')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: "Bob Kahn's profile picture" })).toBeInTheDocument();
    expect(screen.queryByText(user.email)).not.toBeInTheDocument();
  });

  it('has the suggestions under the profile card', async () => {
    render(<Sidebar user={user} />, { wrapper: TrpcProvider });

    const heading = screen.getByRole('heading', { name: 'Suggestions for you' });
    expect(
      screen.getByText('Ada Lovelace').compareDocumentPosition(heading) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(await screen.findByText('No suggestions right now.')).toBeInTheDocument();
  });
});
