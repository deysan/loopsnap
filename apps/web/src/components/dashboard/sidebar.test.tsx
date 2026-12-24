import { focusManager } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { TrpcProvider } from '@/components/trpc/trpc-provider';
import type { SuggestedUser } from '@/lib/dashboard/types';

import { Sidebar } from './sidebar';

vi.mock('next-themes', () => ({ useTheme: () => ({ theme: 'system', setTheme: vi.fn() }) }));

const user = {
  id: 'u1',
  name: 'Ada Lovelace',
  email: 'ada.lovelace.with.a.very.long.address@example.com',
  image: null,
};

const suggestions: SuggestedUser[] = [
  { id: 'maya', name: 'Maya Chen', image: '/mock/maya.svg', followedBy: 'Leo Novak' },
  { id: 'sam', name: 'Sam Okafor', image: null, followedBy: null },
];

afterEach(() => {
  focusManager.setFocused(undefined);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Sidebar', () => {
  it('shows the signed-in user with the theme switcher and sign-out', () => {
    render(<Sidebar user={user} suggestions={suggestions} />, { wrapper: TrpcProvider });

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
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(Response.json(bob)));
    vi.useFakeTimers({ toFake: ['Date'] });
    render(<Sidebar user={user} suggestions={[]} />, { wrapper: TrpcProvider });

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

  it('lists suggestions under the profile card, each with a Follow button', () => {
    render(<Sidebar user={user} suggestions={suggestions} />, { wrapper: TrpcProvider });

    const heading = screen.getByRole('heading', { name: 'Suggestions for you' });
    expect(
      screen.getByText('Ada Lovelace').compareDocumentPosition(heading) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(2);

    const [maya, sam] = items as [HTMLElement, HTMLElement];
    expect(within(maya).getByRole('img', { name: "Maya Chen's profile picture" })).toBeVisible();
    expect(within(maya).getByText('Followed by Leo Novak')).toBeInTheDocument();
    expect(within(sam).getByText('Sam Okafor')).toBeInTheDocument();
    expect(within(sam).queryByText(/followed by/i)).not.toBeInTheDocument();
  });

  it('names every button "Follow" and describes it with the user it follows', () => {
    render(<Sidebar user={user} suggestions={suggestions} />, { wrapper: TrpcProvider });

    const buttons = screen.getAllByRole('button', { name: 'Follow' });
    expect(buttons).toHaveLength(2);
    expect(buttons[0]).toHaveAccessibleDescription('Maya Chen');
    expect(buttons[1]).toHaveAccessibleDescription('Sam Okafor');
  });

  it('leaves the suggestions out when there are none', () => {
    render(<Sidebar user={user} suggestions={[]} />, { wrapper: TrpcProvider });

    expect(screen.queryByRole('heading', { name: 'Suggestions for you' })).not.toBeInTheDocument();
    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
  });
});
