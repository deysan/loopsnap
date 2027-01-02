import { inspect } from 'node:util';

import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { eq, sql } from 'drizzle-orm';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from 'vitest';

import { AnimationsCleanup } from '../src/animations/animations.cleanup.js';
import type { NewAnimation } from '../src/animations/animations.schema.js';
import { LoopMedia } from '../src/animations/media/loop-media.js';
import { MOCK_CLIP } from '../src/animations/providers/mock-clip.js';
import { createPool } from '../src/database/database.pool.js';
import { DATABASE_POOL } from '../src/database/database.tokens.js';
import { story, upload } from '../src/database/schema.js';
import { S3StorageProvider } from '../src/storage/s3-storage.provider.js';
import { STORAGE_PROVIDER, type StorageProvider } from '../src/storage/storage.provider.js';
import { StoriesCleanup } from '../src/stories/stories.cleanup.js';
import { WorkerModule } from '../src/worker.module.js';
import { createAnimations } from './support/animations.js';
import { LoopWorld, PHOTO } from './support/loops.js';
import { plain } from './support/plain.js';
import { clientFor, RefusingS3, S3Server, sameClient } from './support/storages.js';

// The worker and the two cleanup jobs with files in S3. What they do in every case is tested with the
// local folder (`animation-worker`, `loop-runner`, `*.cleanup`); here is what touches files.

const HOUR = 60 * 60 * 1000;
const WAIT = { timeout: 20_000, interval: 50 };

let server: S3Server;
let world: LoopWorld;
let errors: MockInstance<Logger['error']>;
/** Reaches the server, but not the bucket of the test. */
let broken: S3StorageProvider;
let refusing: RefusingS3;

beforeAll(async () => {
  refusing = await RefusingS3.start();
  server = await S3Server.start();
  world = await LoopWorld.create(await server.createBucket());
  broken = new S3StorageProvider(sameClient(clientFor(server.endpoint)), 'no-such-bucket');
});

beforeEach(() => {
  errors = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await world.clear();
});

afterAll(async () => {
  refusing.stop();
  await world.close();
  await server.stop();
});

/** Everything that was logged as an error, as text. */
const errorLog = () => inspect(errors.mock.calls, { depth: null });

describe('the worker with S3', () => {
  /** A loop of a new user, in the queue. */
  async function addQueued(): Promise<string> {
    const userId = await world.addUser();
    const id = await world.db.transaction((tx) =>
      createAnimations(world.db).create(tx, {
        userId,
        sourceImage: PHOTO,
        preset: 'custom_prompt',
        prompt: 'waves',
        createdAt: new Date(),
      }),
    );
    return id ?? '';
  }

  /** Runs the real worker with this storage until `check` passes. */
  async function runWorker(storage: StorageProvider, check: () => Promise<void> | void) {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const moduleRef = await Test.createTestingModule({ imports: [WorkerModule] })
      .overrideProvider(DATABASE_POOL)
      .useFactory({ factory: () => createPool(plain(world.url), new Logger('TestPool')) })
      .overrideProvider(STORAGE_PROVIDER)
      .useValue(storage)
      .overrideProvider(LoopMedia)
      .useValue(world.media)
      .compile();
    await moduleRef.init();
    try {
      await vi.waitFor(check, WAIT);
    } finally {
      await moduleRef.close();
      await world.db.execute(sql`delete from pgboss.job`);
    }
  }

  it('does not log what S3 says about the account, the role and the bucket', async () => {
    await addQueued();

    await runWorker(refusing.storage, () => expect(errors).toHaveBeenCalled());

    expect(errorLog()).toContain('S3 could not read a file: AccessDenied (403)');
    expect(errorLog()).not.toMatch(refusing.secrets);
  }, 30_000);

  it('reads the photo from the bucket and stores the three files of the loop there', async () => {
    const id = await addQueued();
    // A first try that stopped in the middle left a file.
    await world.storage.save(`${id}.mp4`, Buffer.from('half a loop'), 'video/mp4');

    await runWorker(world.storage, async () =>
      expect(await world.loop(id)).toMatchObject({ status: 'succeeded' }),
    );

    expect(await world.files()).toEqual([`${id}.gif`, `${id}.jpg`, `${id}.mp4`]);
    expect((await world.storage.read(`${id}.mp4`)).equals(MOCK_CLIP)).toBe(true);
  }, 30_000);

  it('deletes the files of a loop, also when only some are there', async () => {
    await world.storage.save('some.mp4', MOCK_CLIP, 'video/mp4');

    await world.createFiles().delete('some');

    expect(await world.files()).toEqual([]);
  });
});

describe('AnimationsCleanup with S3', () => {
  const NAMES = ['ada.gif', 'ada.mp4', 'ada.webp'];

  async function addDiscarded(): Promise<string> {
    for (const name of NAMES) await world.storage.save(name, Buffer.from(name), 'image/webp');
    const at = new Date();
    const change: Partial<NewAnimation> = {
      ...{ status: 'succeeded', startedAt: at, finishedAt: at },
      ...{ mp4Key: 'ada.mp4', gifKey: 'ada.gif', posterKey: 'ada.webp' },
      ...{ closedAt: at, closedReason: 'discarded' },
    };
    return world.addLoop(change);
  }

  it('deletes the files, and after a failure of S3 the next run does', async () => {
    const id = await addDiscarded();

    await new AnimationsCleanup(world.db, broken).deleteFiles();

    expect(errors).toHaveBeenCalledTimes(1);
    expect(await world.files()).toEqual(NAMES);
    expect(await world.loop(id)).toMatchObject({ mp4Key: 'ada.mp4' });

    await new AnimationsCleanup(world.db, world.storage).deleteFiles();

    expect(errors).toHaveBeenCalledTimes(1);
    expect(await world.files()).toEqual([]);
    expect(await world.loop(id)).toMatchObject({ mp4Key: null, gifKey: null, posterKey: null });
  });

  it('does not log what S3 says about the account, the role and the bucket', async () => {
    await addDiscarded();

    await new AnimationsCleanup(world.db, refusing.storage).deleteFiles();

    expect(errorLog()).toContain('S3 could not delete a file: AccessDenied (403)');
    expect(errorLog()).not.toMatch(refusing.secrets);
  });
});

describe('StoriesCleanup with S3', () => {
  it('deletes the photo of an expired story, and after a failure of S3 the next run does', async () => {
    const { id: userId, image } = await world.addMaker();
    await world.storage.save(image, Buffer.from('photo'), 'image/webp');
    await world.db.insert(story).values({
      userId,
      image,
      createdAt: new Date(Date.now() - 25 * HOUR),
      expiresAt: new Date(Date.now() - HOUR),
    });
    const rows = async () => [
      await world.db.$count(story, eq(story.image, image)),
      await world.db.$count(upload, eq(upload.key, image)),
    ];

    await new StoriesCleanup(world.db, broken).deleteExpired();

    expect(errors).toHaveBeenCalledTimes(1);
    expect(await rows()).toEqual([1, 1]);
    expect(await world.files()).toEqual([image]);

    await new StoriesCleanup(world.db, world.storage).deleteExpired();

    expect(errors).toHaveBeenCalledTimes(1);
    expect(await rows()).toEqual([0, 0]);
    expect(await world.files()).toEqual([]);
  });
});
