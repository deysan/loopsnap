import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { TrpcProvider } from '@/components/trpc/trpc-provider';
import type { Post } from '@/lib/dashboard/types';

import { PostCard } from './post-card';

const now = new Date('2026-12-20T12:00:00Z');

function post(overrides: Partial<Post> = {}): Post {
  return {
    id: '0193b6a0-7c1e-7000-8000-000000000001',
    user: { id: 'maya', name: 'Maya Chen', image: '/mock/maya.svg' },
    image: '/mock/photo.svg',
    caption: 'Last light over the ridge.',
    likes: 142,
    isLiked: false,
    comments: 12,
    createdAt: '2026-12-20T10:00:00.000Z',
    ...overrides,
  };
}

describe('PostCard', () => {
  it('shows the author, the photo, the actions, the likes, the caption and the age', () => {
    render(<PostCard post={post()} now={now} viewerId="u1" />, { wrapper: TrpcProvider });

    const article = screen.getByRole('article', { name: 'Post by Maya Chen' });
    const card = within(article);
    expect(card.getByRole('img', { name: "Maya Chen's profile picture" })).toBeInTheDocument();
    expect(card.getByRole('img', { name: 'Photo by Maya Chen' })).toBeInTheDocument();
    expect(card.getByRole('button', { name: 'Like' })).toBeInTheDocument();
    expect(card.getByRole('button', { name: 'Comment' })).toBeInTheDocument();
    expect(card.getByText('142 likes')).toBeInTheDocument();
    expect(card.getByText('Last light over the ridge.', { exact: false })).toHaveTextContent(
      'Maya Chen Last light over the ridge.',
    );
    expect(card.getByText('2 hours ago')).toHaveAttribute('datetime', '2026-12-20T10:00:00.000Z');
  });

  it.each([true, false])('tells whether the reader likes the post (%s)', (isLiked) => {
    render(<PostCard post={post({ isLiked })} now={now} viewerId="u1" />, {
      wrapper: TrpcProvider,
    });

    expect(screen.getByRole('button', { name: 'Like', pressed: isLiked })).toBeInTheDocument();
  });

  it('puts the author picture before the photo', () => {
    render(<PostCard post={post()} now={now} viewerId="u1" />, { wrapper: TrpcProvider });

    const [avatar, photo] = screen.getAllByRole('img');
    expect(avatar).toHaveAccessibleName("Maya Chen's profile picture");
    expect(photo).toHaveAccessibleName('Photo by Maya Chen');
  });

  it('says "1 like" for a single like', () => {
    render(<PostCard post={post({ likes: 1 })} now={now} viewerId="u1" />, {
      wrapper: TrpcProvider,
    });

    expect(screen.getByText('1 like')).toBeInTheDocument();
  });

  it.each([
    [12, 'View all 12 comments'],
    [1, 'View 1 comment'],
  ])('with %i comments shows "%s"', (comments, text) => {
    render(<PostCard post={post({ comments })} now={now} viewerId="u1" />, {
      wrapper: TrpcProvider,
    });

    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('shows no comment line without comments', () => {
    render(<PostCard post={post({ comments: 0 })} now={now} viewerId="u1" />, {
      wrapper: TrpcProvider,
    });

    expect(screen.queryByText(/comment/i)).not.toBeInTheDocument();
  });
});
