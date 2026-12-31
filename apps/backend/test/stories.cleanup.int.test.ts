import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BadRequestException, Logger } from '@nestjs/common';
import { DrizzleQueryError, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { NewAnimation } from '../src/animations/animations.schema.js';
import type { Database } from '../src/database/database.tokens.js';
import * as schema from '../src/database/schema.js';
import { animation, post, story, upload, user } from '../src/database/schema.js';
import { PostsService } from '../src/posts/posts.service.js';
import { LocalStorageProvider } from '../src/storage/local-storage.provider.js';
import { StoriesCleanup } from '../src/stories/stories.cleanup.js';
import { StoriesService } from '../src/stories/stories.service.js';
import { createFreshDatabase, type FreshDatabase } from './support/fresh-database.js';

// StoriesCleanup against PostgreSQL and real files, with a clock the test moves. A database of its
// own: the cleanup covers the stories of all users.

const HOUR = 60 * 60 * 1000;
const START = new Date('2026-12-23T10:00:00.000Z').getTime();

let database: FreshDatabase;
let pool: Pool;
let db: Database;
let dir: string;
let storage: LocalStorageProvider;
let stories: StoriesService;
let cleanup: StoriesCleanup;
let ada: string;

/** Only the date: the database driver needs its real timers. */
const setClock = (now: number) => vi.useFakeTimers({ toFake: ['Date'], now });

const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

beforeAll(async () => {
  database = await createFreshDatabase();
  pool = new Pool({ connectionString: database.url });
  db = drizzle(pool, { schema });
});

beforeEach(async () => {
  setClock(START);
  logged.mockClear();
  dir = await mkdtemp(join(tmpdir(), 'loopsnap-cleanup-'));
  storage = new LocalStorageProvider(dir);
  stories = new StoriesService(db, storage);
  cleanup = new StoriesCleanup(db, storage);
  ada = randomUUID();
  await db.insert(user).values({ id: ada, name: 'Ada', email: `ada+${ada}@example.com` });
});

afterEach(async () => {
  vi.useRealTimers();
  await db.delete(user);
  await rm(dir, { recursive: true, force: true });
});

afterAll(async () => {
  await pool.end();
  await database.drop();
});

async function uploadPhoto(name: string): Promise<string> {
  const key = `${name}.webp`;
  await storage.save(key, Buffer.from(name));
  await db.insert(upload).values({ key, userId: ada });
  return key;
}

const storedStories = async () => (await db.select().from(story)).map(({ image }) => image);
const storedUploads = async () => (await db.select().from(upload)).map(({ key }) => key).sort();
const files = async () => (await readdir(dir)).sort();

describe('StoriesCleanup.deleteExpired', () => {
  it('deletes expired stories, and only the files that nothing else uses', async () => {
    const [own, shared, posted, picture] = [
      await uploadPhoto('own'),
      await uploadPhoto('shared'),
      await uploadPhoto('posted'),
      await uploadPhoto('picture'),
    ];
    for (const image of [own, shared, posted, picture]) await stories.create(ada, { image });
    await db.insert(post).values({ userId: ada, image: posted, caption: 'Hi' });
    await db.update(user).set({ image: picture }).where(eq(user.id, ada));
    setClock(START + 12 * HOUR);
    await stories.create(ada, { image: shared });

    setClock(START + 24 * HOUR - 1);
    await cleanup.deleteExpired();
    expect(await storedStories()).toHaveLength(5);
    expect(await files()).toHaveLength(4);

    setClock(START + 24 * HOUR);
    // Twice: the second run finds nothing to do.
    for (let run = 0; run < 2; run += 1) {
      await cleanup.deleteExpired();
      expect(await storedStories()).toEqual([shared]);
      expect(await files()).toEqual([picture, posted, shared]);
      expect(await storedUploads()).toEqual([picture, posted, shared]);
    }

    setClock(START + 36 * HOUR);
    await cleanup.deleteExpired();
    expect(await storedStories()).toEqual([]);
    expect(await files()).toEqual([picture, posted]);
    expect(logged).not.toHaveBeenCalled();
  });

  describe('with a loop made from the photo', () => {
    const at = new Date(START);
    const keys = { mp4Key: 'a.mp4', gifKey: 'a.gif', posterKey: 'a.webp' };
    const ready = { ...keys, status: 'succeeded', startedAt: at, finishedAt: at } as const;

    /** An expired story whose photo a loop in this state was made from, after the cleanup. */
    async function cleanUpWithLoop(state: Partial<NewAnimation>): Promise<string> {
      const image = await uploadPhoto('animated');
      await stories.create(ada, { image });
      await db.insert(animation).values({
        userId: ada,
        sourceImage: image,
        preset: 'slow_zoom',
        provider: 'ffmpeg',
        reservedCostUsd: 0,
        ...state,
      });
      setClock(START + 24 * HOUR);
      await cleanup.deleteExpired();
      expect(logged).not.toHaveBeenCalled();
      expect(await storedStories()).toEqual([]);
      return image;
    }

    it.each<[string, Partial<NewAnimation>]>([
      ['queued', {}],
      ['processing', { status: 'processing', startedAt: at }],
      ['waiting', ready],
    ])('keeps the photo while the loop is %s', async (_name, state) => {
      const image = await cleanUpWithLoop(state);

      expect(await files()).toEqual([image]);
      expect(await storedUploads()).toEqual([image]);
    });

    it.each<[string, Partial<NewAnimation>]>([
      ['failed', { status: 'failed', error: 'Timeout', finishedAt: at }],
      ['canceled', { status: 'canceled', finishedAt: at }],
      ['shared', { ...ready, closedAt: at, closedReason: 'shared' }],
      ['discarded', { ...ready, closedAt: at, closedReason: 'discarded' }],
      ['expired', { ...ready, closedAt: at, closedReason: 'expired' }],
    ])('deletes the photo when the loop is %s', async (_name, state) => {
      await cleanUpWithLoop(state);

      expect(await files()).toEqual([]);
      expect(await storedUploads()).toEqual([]);
    });
  });

  it('keeps the photo of a loop that is shared while the uses are counted', async () => {
    const image = await uploadPhoto('sharing');
    await stories.create(ada, { image });
    const at = new Date(START);
    const [loop] = await db
      .insert(animation)
      .values({
        userId: ada,
        sourceImage: image,
        preset: 'slow_zoom',
        provider: 'ffmpeg',
        reservedCostUsd: 0,
        status: 'succeeded',
        startedAt: at,
        finishedAt: at,
        mp4Key: 'a.mp4',
        gifKey: 'a.gif',
        posterKey: 'a.webp',
      })
      .returning({ id: animation.id });
    setClock(START + 24 * HOUR);

    const other = await pool.connect();
    try {
      // A share without `requireOwnUpload`, so only the order of the counts protects the photo. The
      // table lock stops the cleanup exactly at the count of the loops.
      await other.query('begin');
      await other.query('lock table animation in access exclusive mode');
      const running = cleanup.deleteExpired();
      await vi.waitFor(
        async () => {
          const { rowCount } = await other.query(
            `select 1 from pg_locks where relation = 'animation'::regclass and not granted`,
          );
          expect(rowCount).toBe(1);
        },
        { timeout: 5000 },
      );
      await other.query(
        `update animation set closed_at = now(), closed_reason = 'shared' where id = $1`,
        [loop?.id],
      );
      await other.query(
        `insert into post (user_id, image, caption, media_type, animation_id)
         values ($1, $2, 'Hi', 'animation', $3)`,
        [ada, image, loop?.id],
      );
      await other.query('commit');
      await running;
    } finally {
      // Closes the connection: after a failure before the commit it still holds the table lock.
      other.release(true);
    }

    expect(logged).not.toHaveBeenCalled();
    expect(await storedStories()).toEqual([]);
    expect(await files()).toEqual([image]);
    expect(await storedUploads()).toEqual([image]);
  });

  it('refuses a new story with a photo that was cleaned up', async () => {
    const image = await uploadPhoto('gone');
    await stories.create(ada, { image });
    setClock(START + 24 * HOUR);
    await cleanup.deleteExpired();

    await expect(stories.create(ada, { image })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('logs a file it cannot delete, goes on with the others and tries again next time', async () => {
    const stuck = await uploadPhoto('a-stuck');
    const next = await uploadPhoto('b-next');
    for (const image of [stuck, next]) await stories.create(ada, { image });
    setClock(START + 24 * HOUR);
    const remove = storage.delete.bind(storage);
    const failing = vi
      .spyOn(storage, 'delete')
      .mockImplementation((key) =>
        key === stuck ? Promise.reject(new Error('EIO')) : remove(key),
      );

    await cleanup.deleteExpired();

    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged.mock.calls[0]?.[0]).toContain(`${stuck}: Error: EIO`);
    expect(await storedStories()).toEqual([stuck]);
    expect(await storedUploads()).toEqual([stuck]);
    expect(await files()).toEqual([stuck]);

    failing.mockRestore();
    await cleanup.deleteExpired();
    expect(await storedStories()).toEqual([]);
    expect(await files()).toEqual([]);
  });

  it('logs a failed query without its parameters', async () => {
    const stuck = await uploadPhoto('private-name');
    await stories.create(ada, { image: stuck });
    setClock(START + 24 * HOUR);
    const secret = 'my secret garden';
    const failing = vi
      .spyOn(db, 'transaction')
      .mockRejectedValue(
        new DrizzleQueryError('select … where prompt = $1', [secret], new Error(secret)),
      );

    await cleanup.deleteExpired();
    failing.mockRestore();

    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged.mock.calls[0]?.[0]).toMatch(/private-name\.webp: Failed query: without a code\n/);
    expect(JSON.stringify(logged.mock.calls)).not.toMatch(/secret|select/);
  });

  it('logs a failed search for expired stories without its parameters', async () => {
    const secret = 'my secret garden';
    const failing = vi.spyOn(db, 'selectDistinct').mockImplementation(() => {
      throw new DrizzleQueryError('select … where prompt = $1', [secret], new Error(secret));
    });

    // A rejection would be logged as it is by the scheduler.
    await cleanup.deleteExpired().finally(() => failing.mockRestore());

    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged.mock.calls[0]?.[0]).toMatch(/expired stories: Failed query: without a code\n/);
    expect(JSON.stringify(logged.mock.calls)).not.toMatch(/secret|select …/);
  });

  it('makes a post with the same photo wait, then refuses it', async () => {
    const image = await uploadPhoto('raced');
    await stories.create(ada, { image });
    setClock(START + 24 * HOUR);
    const posts = new PostsService(db, storage);
    const remove = storage.delete.bind(storage);
    let answered = false;
    let creating: Promise<unknown> | undefined;
    // The post arrives while the cleanup holds the photo and is about to delete the file.
    vi.spyOn(storage, 'delete').mockImplementation(async (key) => {
      creating = posts
        .create({ id: ada, name: 'Ada', image: null }, { image, caption: 'Hi' })
        .catch((error: unknown) => error)
        .finally(() => (answered = true));
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(answered).toBe(false);
      await remove(key);
    });

    await cleanup.deleteExpired();

    expect(logged).not.toHaveBeenCalled();
    await expect(creating).resolves.toBeInstanceOf(BadRequestException);
    await expect(db.select().from(post)).resolves.toEqual([]);
    expect(await files()).toEqual([]);
  });

  it('waits for a use of the photo that is being stored, then keeps the file', async () => {
    const image = await uploadPhoto('kept');
    await stories.create(ada, { image });
    setClock(START + 24 * HOUR);

    const other = await pool.connect();
    try {
      // What `posts.create` does, stopped before its commit.
      await other.query('begin');
      await other.query('select key from upload where key = $1 for key share', [image]);
      await other.query(`insert into post (user_id, image, caption) values ($1, $2, 'Hi')`, [
        ada,
        image,
      ]);
      const running = cleanup.deleteExpired();
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(await storedStories()).toEqual([image]);
      await other.query('commit');
      await running;
    } finally {
      other.release();
    }

    expect(await storedStories()).toEqual([]);
    expect(await files()).toEqual([image]);
    expect(await storedUploads()).toEqual([image]);
  });
});
