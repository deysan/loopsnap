import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import { Logger } from '@nestjs/common';
import { MOTION_CONSENT } from '@repo/trpc/schemas';
import sharp from 'sharp';
import { expect, vi } from 'vitest';

import type { Animation, NewAnimation } from '../../src/animations/animations.schema.js';
import type { LoopMedia } from '../../src/animations/media/loop-media.js';
import { MOCK_CLIP } from '../../src/animations/providers/mock-clip.js';
import { LoopFiles } from '../../src/animations/worker/loop-files.js';
import { createPool } from '../../src/database/database.pool.js';
import type { Database } from '../../src/database/database.tokens.js';
import * as schema from '../../src/database/schema.js';
import { animation, motionConsent, upload, user } from '../../src/database/schema.js';
import type { StorageProvider } from '../../src/storage/storage.provider.js';
import { createAnimations } from './animations.js';
import { createFreshDatabase } from './fresh-database.js';
import { plain } from './plain.js';
import { localFiles, type TestFiles } from './storages.js';

export const PHOTO = 'photo.webp';
/** In the prompt of every loop here, and never anywhere outside `animation`. */
export const SECRET = 'my secret garden';

/**
 * A database and a storage for the tests of the worker, with one photo and no loops. The storage is a
 * folder unless a test brings its own.
 */
export class LoopWorld {
  private constructor(
    private readonly drop: () => Promise<void>,
    readonly url: string,
    readonly pool: Pool,
    readonly db: Database,
    private readonly root: string,
    private readonly stored: TestFiles,
  ) {}

  get storage(): StorageProvider {
    return this.stored.storage;
  }

  static async create(files?: TestFiles): Promise<LoopWorld> {
    const database = await createFreshDatabase();
    const pool = createPool(plain(database.url), new Logger('TestPool'));
    // On macOS the temp folder is a link, which Docker does not follow.
    const root = await realpath(await mkdtemp(join(tmpdir(), 'loopsnap-loops-')));
    await mkdir(join(root, 'scratch'));
    const db = drizzle(pool, { schema });
    const stored = files ?? localFiles(join(root, 'files'));
    const world = new LoopWorld(database.drop, database.url, pool, db, root, stored);
    await world.savePhoto();
    return world;
  }

  /** For ffmpeg. */
  get scratch(): string {
    return join(this.root, 'scratch');
  }

  async savePhoto(): Promise<void> {
    const photo = sharp({ create: { width: 90, height: 160, channels: 3, background: '#369' } });
    await this.storage.save(PHOTO, await photo.webp().toBuffer(), 'image/webp');
  }

  /** A new user with one loop. It has no job in the queue. */
  async addLoop(change: Partial<NewAnimation> = {}): Promise<string> {
    const userId = await this.addUser();
    const [loop] = await this.db
      .insert(animation)
      .values({
        userId,
        sourceImage: PHOTO,
        preset: 'custom_prompt',
        prompt: SECRET,
        provider: 'mock',
        reservedCostUsd: 0.27,
        ...change,
      })
      .returning({ id: animation.id });
    if (!loop) throw new Error('no loop was stored');
    return loop.id;
  }

  async addUser(): Promise<string> {
    const id = randomUUID();
    await this.db.insert(user).values({ id, name: 'Ada', email: `ada+${id}@example.com` });
    return id;
  }

  /** A new user with a photo of their own, who has agreed to the styles of fal. */
  async addMaker({ hasAgreed = true } = {}): Promise<{ id: string; image: string }> {
    const id = await this.addUser();
    const image = `${id.toLowerCase()}.webp`;
    await this.db.insert(upload).values({ key: image, userId: id });
    if (hasAgreed) {
      await this.db
        .insert(motionConsent)
        .values({ userId: id, version: MOTION_CONSENT.version, agreedAt: new Date() });
    }
    return { id, image };
  }

  async loop(id: string): Promise<Animation> {
    const [loop] = await this.db.select().from(animation).where(eq(animation.id, id));
    if (!loop) throw new Error(`no loop ${id}`);
    return loop;
  }

  /** What `animations.cancel` does for the user of the loop. */
  async cancel(id: string): Promise<void> {
    const { userId } = await this.loop(id);
    await createAnimations(this.db).cancel(userId, id);
  }

  /**
   * Waits until a request waits for a lock. Only in this database: `pg_locks` shows the whole server,
   * where other test files run at the same time, and has no database for a lock on a row.
   */
  async waitForBlocked(kind?: 'advisory'): Promise<void> {
    await vi.waitFor(async () => {
      const { rows } = await this.db.execute(sql`
        select 1 from pg_locks join pg_stat_activity using (pid)
        where datname = current_database() and not granted
          and locktype = coalesce(${kind ?? null}, locktype)`);
      expect(rows).toHaveLength(1);
    });
  }

  /** Stands in for ffmpeg. */
  async writeClip(file: string): Promise<void> {
    await writeFile(file, MOCK_CLIP);
  }

  /** Stands in for ffmpeg: the clip as it is, and two pictures. */
  readonly media: Pick<LoopMedia, 'make' | 'checkFfmpeg'> = {
    checkFfmpeg: () => Promise.resolve(),
    make: (mp4) =>
      Promise.resolve({ mp4, gif: Buffer.from('a GIF'), poster: Buffer.from('a JPEG') }),
  };

  createFiles(media = this.media): LoopFiles {
    return new LoopFiles(this.storage, media);
  }

  /** The files of the loops, without the photo. */
  async files(): Promise<string[]> {
    return (await this.stored.names()).filter((name) => name !== PHOTO);
  }

  /** Deletes every loop and its files. */
  async clear(): Promise<void> {
    await this.db.delete(user);
    for (const name of await this.files()) await this.storage.delete(name);
  }

  async close(): Promise<void> {
    await this.pool.end();
    await this.drop();
    await rm(this.root, { recursive: true, force: true });
  }
}
