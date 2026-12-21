import { InternalServerErrorException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import type { Database } from '../database/database.tokens.js';
import { PostsService } from './posts.service.js';

const author = { id: 'u1', name: 'Ada', image: null };

/** A database whose insert answers with `rows`, recording the values it was given. */
function databaseReturning(rows: unknown[]) {
  const values = vi.fn(() => ({ returning: () => Promise.resolve(rows) }));
  const db = { insert: vi.fn(() => ({ values })) } as unknown as Database;
  return { db, values };
}

describe('PostsService.create (unit)', () => {
  it('inserts the author id, the image key and the caption', async () => {
    const row = {
      id: '0193b6a0-7c1e-7000-8000-1a2b3c4d5e6f',
      userId: 'u1',
      image: 'a.webp',
      caption: 'Hi',
      createdAt: new Date('2026-12-21T10:00:00.000Z'),
    };
    const { db, values } = databaseReturning([row]);

    const created = await new PostsService(db).create(author, { image: 'a.webp', caption: 'Hi' });

    expect(values).toHaveBeenCalledWith({ userId: 'u1', image: 'a.webp', caption: 'Hi' });
    expect(created).toMatchObject({ id: row.id, image: '/uploads/a.webp', user: author });
  });

  // `insert … returning` of one row gives that row or throws; an empty answer would mean a broken
  // driver or a trigger that swallowed the row. It must be a server error, never a fake post.
  it('throws a server error when the insert returns no row', async () => {
    const { db } = databaseReturning([]);

    await expect(
      new PostsService(db).create(author, { image: 'a.webp', caption: 'Hi' }),
    ).rejects.toBeInstanceOf(InternalServerErrorException);
  });
});
