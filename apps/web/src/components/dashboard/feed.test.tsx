import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { getMockPosts } from '@/lib/dashboard/mock-data';

import { Feed } from './feed';

const now = new Date('2026-12-20T12:00:00Z');

describe('Feed', () => {
  it('shows one article per post, in the given order', () => {
    const posts = getMockPosts(now);
    render(<Feed posts={posts} now={now} />);

    const articles = screen.getAllByRole('article');
    expect(articles).toHaveLength(posts.length);
    expect(articles[0]).toHaveAccessibleName(`Post by ${posts[0]?.user.name}`);
  });

  it('says so when there are no posts', () => {
    render(<Feed posts={[]} now={now} />);

    expect(screen.queryByRole('article')).not.toBeInTheDocument();
    expect(screen.getByText(/no posts yet/i)).toBeInTheDocument();
  });
});
