import { describe, expect, it } from 'vitest';

import { toPost } from './post.mapper.js';
import type { Post as PostRow } from './posts.schema.js';

const row: PostRow = {
  id: '0193b6a0-7c1e-7000-8000-1a2b3c4d5e6f',
  userId: 'u1JqZ8tY',
  image: 'a1b2.webp',
  caption: 'Sunset',
  mediaType: 'image',
  animationId: null,
  createdAt: new Date('2026-12-21T10:00:00.000Z'),
};

const activity = { likes: 3, isLiked: true, isSaved: true, comments: 2 };

const storage = { publicUrl: (key: string) => `/api/uploads/${key}` };

describe('toPost', () => {
  it('shapes a stored post for the API', () => {
    const author = { id: 'u1JqZ8tY', name: 'Ada Lovelace', image: 'ada.webp' };

    expect(toPost(row, author, activity, null, storage)).toEqual({
      id: '0193b6a0-7c1e-7000-8000-1a2b3c4d5e6f',
      user: { id: 'u1JqZ8tY', name: 'Ada Lovelace', image: '/api/uploads/ada.webp' },
      image: '/api/uploads/a1b2.webp',
      animation: null,
      caption: 'Sunset',
      likes: 3,
      isLiked: true,
      isSaved: true,
      comments: 2,
      createdAt: '2026-12-21T10:00:00.000Z',
    });
  });

  it('gives the addresses of a loop, and nothing else of it', () => {
    const author = { id: 'u1', name: 'Ada', image: null };
    const loop = {
      ...{ mp4Key: 'a.mp4', gifKey: 'a.gif', posterKey: 'a.webp' },
      prompt: 'my secret garden',
    };

    const post = toPost({ ...row, mediaType: 'animation' }, author, activity, loop, storage);

    expect(post.image).toBe('/api/uploads/a1b2.webp');
    expect(post.animation).toStrictEqual({
      video: '/api/uploads/a.mp4',
      gif: '/api/uploads/a.gif',
      poster: '/api/uploads/a.webp',
    });
  });

  it("leaves out an author's picture that is not a stored file", () => {
    const author = { id: 'u1', name: 'Eve', image: 'https://evil.example/track.png' };

    expect(toPost(row, author, activity, null, storage).user.image).toBeNull();
  });

  it('copies only the public author fields, even when given a whole user row', () => {
    const userRow = {
      id: 'u1',
      name: 'Ada',
      image: null,
      email: 'ada@example.com',
      emailVerified: false,
    };

    expect(toPost(row, userRow, activity, null, storage).user).toStrictEqual({
      id: 'u1',
      name: 'Ada',
      image: null,
    });
  });
});
