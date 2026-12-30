import { BadRequestException, InternalServerErrorException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import type { Database } from '../database/database.tokens.js';
import type { StorageProvider } from '../storage/storage.provider.js';
import { UNKNOWN_IMAGE } from '../uploads/upload-ownership.js';
import { PostsService } from './posts.service.js';

const storage: StorageProvider = {
  save: () => Promise.resolve(),
  read: () => Promise.resolve(Buffer.alloc(0)),
  delete: () => Promise.resolve(),
  publicUrl: (key) => `/files/${key}`,
};

const author = { id: 'u1', name: 'Ada', image: null };

/**
 * A database where the author owns the image (unless `owned` is false) and whose insert answers
 * with `rows`, recording the values it was given.
 */
function databaseReturning(rows: unknown[], owned = true) {
  const values = vi.fn(() => ({ returning: () => Promise.resolve(rows) }));
  const insert = vi.fn(() => ({ values }));
  const uploads = Promise.resolve(owned ? [{ key: 'a.webp' }] : []);
  const select = () => ({ from: () => ({ where: () => ({ for: () => uploads }) }) });
  const transaction = (run: (tx: unknown) => unknown) => run({ insert, select });
  const db = { transaction } as unknown as Database;
  return { db, values, insert };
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

    const created = await new PostsService(db, storage).create(author, {
      image: 'a.webp',
      caption: 'Hi',
    });

    expect(values).toHaveBeenCalledWith({ userId: 'u1', image: 'a.webp', caption: 'Hi' });
    expect(created).toMatchObject({ id: row.id, image: '/files/a.webp', user: author });
  });

  // `insert … returning` of one row gives that row or throws; an empty answer would mean a broken
  // driver or a trigger that swallowed the row. It must be a server error, never a fake post.
  it('throws a server error when the insert returns no row', async () => {
    const { db } = databaseReturning([]);

    await expect(
      new PostsService(db, storage).create(author, { image: 'a.webp', caption: 'Hi' }),
    ).rejects.toBeInstanceOf(InternalServerErrorException);
  });

  it('refuses an image the author did not upload, inserting nothing', async () => {
    const { db, insert } = databaseReturning([], false);

    const error: unknown = await new PostsService(db, storage)
      .create(author, { image: 'a.webp', caption: 'Hi' })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(BadRequestException);
    expect((error as BadRequestException).message).toBe(UNKNOWN_IMAGE);
    expect(insert).not.toHaveBeenCalled();
  });
});
