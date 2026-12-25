import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { TrpcProvider } from '@/components/trpc/trpc-provider';
import { makePost } from '@/test/posts';

import { Feed } from './feed';

const now = new Date('2026-12-20T12:00:00Z');

describe('Feed', () => {
  it('shows one article per post, in the given order', () => {
    const posts = [makePost({ author: 'Maya Chen' }), makePost({ author: 'Leo Novak' })];
    render(<Feed posts={posts} now={now} viewerId="u1" />, { wrapper: TrpcProvider });

    const articles = screen.getAllByRole('article');
    expect(articles).toHaveLength(2);
    expect(articles[0]).toHaveAccessibleName('Post by Maya Chen');
    expect(articles[1]).toHaveAccessibleName('Post by Leo Novak');
  });

  it('says what to do when there are no posts', () => {
    render(<Feed posts={[]} now={now} viewerId="u1" />, { wrapper: TrpcProvider });

    expect(screen.queryByRole('article')).not.toBeInTheDocument();
    expect(screen.getByText('No posts yet')).toBeInTheDocument();
    expect(screen.getByText(/^follow people/i)).toBeInTheDocument();
  });
});
