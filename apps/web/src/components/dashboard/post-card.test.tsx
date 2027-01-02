import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { TrpcProvider } from '@/components/trpc/trpc-provider';
import type { Post } from '@/lib/dashboard/types';
import { emptyParagraphs } from '@/test/empty-paragraphs';
import { makeFiles } from '@/test/loops';

import { PostCard } from './post-card';

const now = new Date('2026-12-20T12:00:00Z');

function post(overrides: Partial<Post> = {}): Post {
  return {
    id: '0193b6a0-7c1e-7000-8000-000000000001',
    user: { id: 'maya', name: 'Maya Chen', image: '/mock/maya.svg' },
    image: '/mock/photo.svg',
    animation: null,
    caption: 'Last light over the ridge.',
    likes: 142,
    isLiked: false,
    isSaved: false,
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

  it('shows a loop with its label, its button and the GIF instead of the photo', () => {
    const animation = makeFiles();
    render(<PostCard post={post({ animation })} now={now} viewerId="u1" />, {
      wrapper: TrpcProvider,
    });

    expect(screen.getByLabelText('Loop by Maya Chen')).toHaveAttribute('src', animation.video);
    expect(screen.queryByRole('img', { name: 'Photo by Maya Chen' })).toBeNull();
    expect(screen.getByText('AI-generated')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play loop' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download GIF' })).toBeInTheDocument();
  });

  it.each([
    ['a photo', null],
    ['a loop', makeFiles()],
  ])('leaves no trace of a missing caption under %s', (_name, animation) => {
    const { container } = render(
      <PostCard post={post({ caption: '', animation })} now={now} viewerId="u1" />,
      { wrapper: TrpcProvider },
    );

    expect(screen.getAllByText('Maya Chen')).toHaveLength(1);
    expect(screen.getAllByRole('link', { name: 'Maya Chen' })).toHaveLength(1);
    expect(emptyParagraphs(container)).toEqual([]);
  });

  it('has nothing of a loop on an ordinary photo', () => {
    render(<PostCard post={post()} now={now} viewerId="u1" />, { wrapper: TrpcProvider });

    expect(screen.queryByText('AI-generated')).toBeNull();
    expect(screen.queryByRole('button', { name: /loop|GIF/ })).toBeNull();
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

  it('opens and closes the comments with the comment count', async () => {
    const user = userEvent.setup();
    render(<PostCard post={post()} now={now} viewerId="u1" />, { wrapper: TrpcProvider });
    const count = screen.getByRole('button', { name: 'View all 12 comments' });

    await user.click(count);
    expect(screen.getByRole('group', { name: 'Comments on this post' })).toBeInTheDocument();
    expect(count).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Comment', expanded: true })).toBeInTheDocument();

    await user.click(count);
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
  });

  it("leads to the author's profile from the header and the caption", () => {
    const author = { id: 'a/b', name: 'Maya Chen', image: null };
    render(<PostCard post={post({ user: author })} now={now} viewerId="u1" />, {
      wrapper: TrpcProvider,
    });

    const links = screen.getAllByRole('link', { name: 'Maya Chen' });
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/users/a%2Fb',
      '/users/a%2Fb',
    ]);
  });

  it('shows no comment line without comments', () => {
    render(<PostCard post={post({ comments: 0 })} now={now} viewerId="u1" />, {
      wrapper: TrpcProvider,
    });

    expect(screen.queryByText(/comment/i)).not.toBeInTheDocument();
  });
});
