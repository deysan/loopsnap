import { Logger } from '@nestjs/common';
import { DrizzleQueryError, eq, isNotNull } from 'drizzle-orm';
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
import { animation, upload } from '../src/database/schema.js';
import { LoopWorld, SECRET } from './support/loops.js';

// AnimationsCleanup against PostgreSQL and real files, with a clock the test moves. A database of its
// own: the cleanup covers the loops of all users.

const START = new Date('2026-12-30T10:00:00.000Z');
const HOUR = 60 * 60 * 1000;
const NO_KEYS = { mp4Key: null, gifKey: null, posterKey: null };

let world: LoopWorld;
let cleanup: AnimationsCleanup;
let logged: MockInstance<Logger['error']>;

const setClock = (ms: number) => vi.useFakeTimers({ toFake: ['Date'], now: START.getTime() + ms });

const filesOf = (name: string) => [`${name}.gif`, `${name}.mp4`, `${name}.webp`];

/** A loop of a new user that was ready at the start, with its three files and its photo. */
async function addReady(name: string, change: Partial<NewAnimation> = {}): Promise<string> {
  const { id: userId, image } = await world.addMaker();
  for (const file of filesOf(name)) await world.storage.save(file, Buffer.from(name), 'image/webp');
  return world.addLoop({
    userId,
    sourceImage: image,
    status: 'succeeded',
    createdAt: START,
    startedAt: START,
    finishedAt: START,
    billedCostUsd: 0.25,
    ...{ mp4Key: `${name}.mp4`, gifKey: `${name}.gif`, posterKey: `${name}.webp` },
    ...change,
  });
}
const closed = (closedReason: 'shared' | 'discarded' | 'expired', at = START) => ({
  closedAt: at,
  closedReason,
});

beforeAll(async () => {
  world = await LoopWorld.create();
  cleanup = new AnimationsCleanup(world.db, world.storage);
});

beforeEach(() => {
  setClock(0);
  logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
});

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await world.clear();
});

afterAll(() => world.close());

describe('AnimationsCleanup.deleteFiles', () => {
  it('deletes the files of a loop that waited for 24 hours, and keeps its row and photo', async () => {
    const id = await addReady('ada');
    const before = await world.loop(id);

    setClock(24 * HOUR - 1);
    await cleanup.deleteFiles();
    expect(await world.files()).toEqual(filesOf('ada'));
    expect(await world.loop(id)).toEqual(before);

    setClock(24 * HOUR);
    // Twice: the second run finds nothing to do.
    for (let run = 0; run < 2; run += 1) {
      await cleanup.deleteFiles();
      expect(await world.files()).toEqual([]);
      expect(await world.loop(id)).toEqual({
        ...before,
        ...NO_KEYS,
        ...closed('expired', new Date(START.getTime() + 24 * HOUR)),
      });
      setClock(25 * HOUR);
    }
    expect(await world.db.$count(upload, eq(upload.key, before.sourceImage))).toBe(1);
    expect(logged).not.toHaveBeenCalled();
  });

  it('deletes the files of a discarded loop at once', async () => {
    const id = await addReady('ada', closed('discarded'));

    await cleanup.deleteFiles();

    expect(await world.files()).toEqual([]);
    expect(await world.loop(id)).toMatchObject({
      ...NO_KEYS,
      closedReason: 'discarded',
      billedCostUsd: 0.25,
    });
  });

  it('never touches a shared loop, or one that is not ready', async () => {
    const shared = await addReady('ada', closed('shared'));
    const making = await world.addLoop({ status: 'processing', startedAt: START });
    const before = [await world.loop(shared), await world.loop(making)];
    setClock(48 * HOUR);

    await cleanup.deleteFiles();

    expect(await world.files()).toEqual(filesOf('ada'));
    expect([await world.loop(shared), await world.loop(making)]).toEqual(before);
  });

  it('goes on after a file that cannot be deleted, and tries again next time', async () => {
    const stuck = await addReady('stuck', closed('discarded'));
    await addReady('next', closed('discarded', new Date(START.getTime() + 1)));
    const remove = world.storage.delete.bind(world.storage);
    const failing = vi
      .spyOn(world.storage, 'delete')
      .mockImplementation((key) =>
        key === 'stuck.gif' ? Promise.reject(new Error('EIO')) : remove(key),
      );

    await cleanup.deleteFiles();

    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged.mock.calls[0]?.[0]).toContain(`loop ${stuck}: Error: EIO`);
    // The keys are still there, also of the file that is gone.
    expect(await world.loop(stuck)).toMatchObject({ mp4Key: 'stuck.mp4', gifKey: 'stuck.gif' });
    expect((await world.files()).every((file) => file.startsWith('stuck'))).toBe(true);

    failing.mockRestore();
    await cleanup.deleteFiles();
    expect(await world.files()).toEqual([]);
    expect(await world.loop(stuck)).toMatchObject(NO_KEYS);
    expect(logged).toHaveBeenCalledTimes(1);
  });

  it('takes the 500 oldest loops in a run, and the next run takes the others', async () => {
    const { id: userId, image } = await world.addMaker();
    // The newest first, so that the order of the rows is not the order of the cleanup.
    const loops = Array.from({ length: 502 }, (_, index) => ({
      userId,
      sourceImage: image,
      preset: 'slow_zoom' as const,
      provider: 'ffmpeg' as const,
      reservedCostUsd: 0,
      status: 'succeeded' as const,
      startedAt: START,
      finishedAt: START,
      ...{ mp4Key: `${index}.mp4`, gifKey: `${index}.gif`, posterKey: `${index}.webp` },
      ...closed('discarded', new Date(START.getTime() + 502 - index)),
    }));
    await world.db.insert(animation).values(loops);
    const left = async () =>
      (
        await world.db
          .select({ key: animation.mp4Key })
          .from(animation)
          .where(isNotNull(animation.mp4Key))
      )
        .map(({ key }) => key)
        .sort();

    await cleanup.deleteFiles();
    expect(await left()).toEqual(['0.mp4', '1.mp4']);

    await cleanup.deleteFiles();
    expect(await left()).toEqual([]);
    expect(logged).not.toHaveBeenCalled();
    // More than a thousand small steps: a slow CI machine may need longer than the usual 5 seconds.
  }, 30_000);

  it('logs a failed query without its parameters', async () => {
    vi.spyOn(world.db, 'update').mockImplementation(() => {
      throw new DrizzleQueryError('update "animation"', [SECRET], new Error(SECRET));
    });

    await cleanup.deleteFiles();

    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged.mock.calls[0]?.[0]).toContain('Failed query: without a code');
    expect(JSON.stringify(logged.mock.calls)).not.toContain(SECRET);
  });

  it('leaves the budget and the limits of the day as they were', async () => {
    const id = await addReady('ada', closed('discarded'));
    const costs = () =>
      world.db
        .select({
          status: animation.status,
          reserved: animation.reservedCostUsd,
          billed: animation.billedCostUsd,
          createdAt: animation.createdAt,
        })
        .from(animation)
        .where(eq(animation.id, id));
    const before = await costs();

    await cleanup.deleteFiles();

    expect(await costs()).toEqual(before);
  });
});
