import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { Story } from '@/lib/dashboard/types';

import { StoriesBar } from './stories-bar';

const stories: Story[] = [
  { id: 1, user: { id: 'a', name: 'Maya Chen', image: '/mock/a.svg' } },
  { id: 2, user: { id: 'b', name: 'Leo Novak', image: null } },
];

describe('StoriesBar', () => {
  it('lists each story with the picture and the name', () => {
    render(<StoriesBar stories={stories} />);

    const list = screen.getByRole('list', { name: 'Stories' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(within(items[0]!).getByRole('img', { name: /Maya Chen/ })).toBeInTheDocument();
    expect(within(items[0]!).getByText('Maya Chen')).toHaveAttribute('title', 'Maya Chen');
    expect(within(items[1]!).getByRole('img', { name: /Leo Novak/ })).toBeInTheDocument();
  });

  it('can be focused, so the row scrolls from the keyboard', () => {
    render(<StoriesBar stories={stories} />);

    expect(screen.getByRole('list', { name: 'Stories' })).toHaveAttribute('tabindex', '0');
  });

  it('renders nothing without stories', () => {
    const { container } = render(<StoriesBar stories={[]} />);

    expect(container).toBeEmptyDOMElement();
  });
});
