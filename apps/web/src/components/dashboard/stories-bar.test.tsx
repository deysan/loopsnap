import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { TrpcProvider } from '@/components/trpc/trpc-provider';
import type { Story } from '@/lib/dashboard/types';

import { StoriesBar } from './stories-bar';

const stories: Story[] = [
  { id: 1, user: { id: 'a', name: 'Maya Chen', image: '/mock/a.svg' } },
  { id: 2, user: { id: 'b', name: 'Leo Novak', image: null } },
];

const user = {
  id: 'u1',
  email: 'ada@example.com',
  name: 'Ada Lovelace',
  image: '/api/uploads/ada.webp',
};

describe('StoriesBar', () => {
  it('lists each story with the picture and the name', () => {
    render(<StoriesBar user={user} stories={stories} />, { wrapper: TrpcProvider });

    const list = screen.getByRole('list', { name: 'Stories' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(within(items[1]!).getByRole('img', { name: /Maya Chen/ })).toBeInTheDocument();
    expect(within(items[1]!).getByText('Maya Chen')).toHaveAttribute('title', 'Maya Chen');
    expect(within(items[2]!).getByRole('img', { name: /Leo Novak/ })).toBeInTheDocument();
  });

  it('can be focused, so the row scrolls from the keyboard', () => {
    render(<StoriesBar user={user} stories={stories} />, { wrapper: TrpcProvider });

    expect(screen.getByRole('list', { name: 'Stories' })).toHaveAttribute('tabindex', '0');
  });

  it.each([
    ["the user's picture", user, 'ada.webp'],
    ['the default picture', { ...user, image: null }, 'default.svg'],
  ])('starts with "Your story" and %s, even without stories', (_name, owner, file) => {
    render(<StoriesBar user={owner} stories={[]} />, { wrapper: TrpcProvider });

    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveTextContent('Your story');
    const picture = within(items[0]!).getByRole('img', { name: "Ada Lovelace's profile picture" });
    expect(decodeURIComponent(picture.getAttribute('src') ?? '')).toContain(file);
  });
});
