import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import { Logger } from '@nestjs/common';
import sharp from 'sharp';

import type { Animation, NewAnimation } from '../../src/animations/animations.schema.js';
import { createPool } from '../../src/database/database.pool.js';
import type { Database } from '../../src/database/database.tokens.js';
import * as schema from '../../src/database/schema.js';
import { animation, user } from '../../src/database/schema.js';
import { LocalStorageProvider } from '../../src/storage/local-storage.provider.js';
import { createFreshDatabase } from './fresh-database.js';

export const PHOTO = 'photo.webp';
/** In the prompt of every loop here, and never anywhere outside `animation`. */
export const SECRET = 'my secret garden';

/** A database and a folder of files for the tests of the worker, with one photo and no loops. */
export class LoopWorld {
  private constructor(
    private readonly drop: () => Promise<void>,
    readonly url: string,
    readonly pool: Pool,
    readonly db: Database,
    readonly dir: string,
    readonly storage: LocalStorageProvider,
  ) {}

  static async create(): Promise<LoopWorld> {
    const database = await createFreshDatabase();
    const pool = createPool(database.url, new Logger('TestPool'));
    const dir = await mkdtemp(join(tmpdir(), 'loopsnap-loops-'));
    const db = drizzle(pool, { schema });
    const storage = new LocalStorageProvider(dir);
    const world = new LoopWorld(database.drop, database.url, pool, db, dir, storage);
    await world.savePhoto();
    return world;
  }

  async savePhoto(): Promise<void> {
    const photo = sharp({ create: { width: 90, height: 160, channels: 3, background: '#369' } });
    await this.storage.save(PHOTO, await photo.webp().toBuffer());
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

  async loop(id: string): Promise<Animation> {
    const [loop] = await this.db.select().from(animation).where(eq(animation.id, id));
    if (!loop) throw new Error(`no loop ${id}`);
    return loop;
  }

  /** What `animations.cancel` will do (T-B.6). */
  async cancel(id: string): Promise<void> {
    await this.db
      .update(animation)
      .set({ status: 'canceled', finishedAt: new Date() })
      .where(eq(animation.id, id));
  }

  /** The files of the loops, without the photo. */
  async files(): Promise<string[]> {
    return (await readdir(this.dir)).filter((name) => name !== PHOTO).sort();
  }

  /** Deletes every loop and its files. */
  async clear(): Promise<void> {
    await this.db.delete(user);
    for (const name of await this.files()) await this.storage.delete(name);
  }

  async close(): Promise<void> {
    await this.pool.end();
    await this.drop();
    await rm(this.dir, { recursive: true, force: true });
  }
}
