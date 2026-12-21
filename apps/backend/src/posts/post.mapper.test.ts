import { describe, expect, it } from 'vitest';

import { toPost } from './post.mapper.js';
import type { Post as PostRow } from './posts.schema.js';

const row: PostRow = {
  id: '0193b6a0-7c1e-7000-8000-1a2b3c4d5e6f',
  userId: 'u1JqZ8tY',
  image: 'a1b2.webp',
  caption: 'Sunset',
  createdAt: new Date('2026-12-21T10:00:00.000Z'),
};

describe('toPost', () => {
  it('shapes a stored post for the API', () => {
    const author = { id: 'u1JqZ8tY', name: 'Ada Lovelace', image: '/uploads/ada.webp' };

    expect(toPost(row, author, '/api/uploads/a1b2.webp')).toEqual({
      id: '0193b6a0-7c1e-7000-8000-1a2b3c4d5e6f',
      user: { id: 'u1JqZ8tY', name: 'Ada Lovelace', image: '/uploads/ada.webp' },
      image: '/api/uploads/a1b2.webp',
      caption: 'Sunset',
      likes: 0,
      comments: 0,
      createdAt: '2026-12-21T10:00:00.000Z',
    });
  });

  it('keeps a missing profile picture as null', () => {
    expect(toPost(row, { id: 'u1', name: 'Ada', image: null }, '/x.webp')).toMatchObject({
      user: { image: null },
    });
  });

  it('copies only the public author fields, even when given a whole user row', () => {
    const userRow = {
      id: 'u1',
      name: 'Ada',
      image: null,
      email: 'ada@example.com',
      emailVerified: false,
    };

    expect(toPost(row, userRow, '/x.webp').user).toStrictEqual({
      id: 'u1',
      name: 'Ada',
      image: null,
    });
  });
});
