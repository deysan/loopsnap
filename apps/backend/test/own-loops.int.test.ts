import { randomUUID } from 'node:crypto';

import { ConflictException, NotFoundException } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { NewAnimation } from '../src/animations/animations.schema.js';
import type { AnimationsService } from '../src/animations/animations.service.js';
import { LoopStore } from '../src/animations/worker/loop-store.js';
import { PAGE_SIZE } from '../src/database/keyset.js';
import { animation } from '../src/database/schema.js';
import { createAnimations } from './support/animations.js';
import { LoopWorld } from './support/loops.js';

// What users do with their own loops: read, cancel and discard them.

const START = new Date('2026-12-30T10:00:00.000Z');
const LATER = new Date('2026-12-30T11:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;

const FILES = { mp4Key: 'a.mp4', gifKey: 'a.gif', posterKey: 'a.webp' };
const processing = { status: 'processing', startedAt: START } satisfies Partial<NewAnimation>;
const waiting = {
  status: 'succeeded',
  startedAt: START,
  finishedAt: START,
  billedCostUsd: 0.25,
  ...FILES,
} satisfies Partial<NewAnimation>;
const failed = {
  status: 'failed',
  startedAt: START,
  finishedAt: START,
  error: 'time_limit',
} satisfies Partial<NewAnimation>;
const canceled = { status: 'canceled', finishedAt: START } satisfies Partial<NewAnimation>;
const closed = (closedReason: 'shared' | 'discarded' | 'expired') => ({
  ...waiting,
  closedAt: START,
  closedReason,
});

let world: LoopWorld;
let service: AnimationsService;
let ada: string;

const setClock = (now: Date | number) => vi.useFakeTimers({ toFake: ['Date'], now });
const addLoop = (change: Partial<NewAnimation> = {}) =>
  world.addLoop({ userId: ada, createdAt: START, ...change });

beforeAll(async () => {
  world = await LoopWorld.create();
  service = createAnimations(world.db);
});

beforeEach(async () => {
  setClock(LATER);
  ada = await world.addUser();
});

afterEach(async () => {
  vi.useRealTimers();
  await world.clear();
});

afterAll(() => world.close());

describe('a loop of somebody else', () => {
  it.each(['get', 'cancel', 'discard'] as const)(
    '%s answers as if it did not exist, and changes nothing',
    async (action) => {
      const grace = await world.addUser();
      const id = await world.addLoop({ userId: grace, ...processing });
      const before = await world.loop(id);

      const foreign: unknown = await service[action](ada, id).catch((error: unknown) => error);
      const missing: unknown = await service[action](ada, randomUUID()).catch(
        (error: unknown) => error,
      );

      expect(foreign).toBeInstanceOf(NotFoundException);
      expect(foreign).toEqual(missing);
      expect(await world.loop(id)).toEqual(before);
    },
  );
});

describe('list', () => {
  it('has only the own loops, the newest first, in pages', async () => {
    await world.addLoop({ userId: await world.addUser() });
    const ids: string[] = [];
    for (let index = 0; index <= PAGE_SIZE; index += 1) {
      const isLast = index === PAGE_SIZE;
      const createdAt = new Date(START.getTime() + index);
      ids.unshift(await addLoop({ createdAt, ...(isLast ? {} : closed('shared')) }));
    }

    const first = await service.list(ada);
    expect(first.items.map(({ id }) => id)).toEqual(ids.slice(0, PAGE_SIZE));
    // The one that is being made: a page finds it here after a reload.
    expect(first.items[0]).toMatchObject({ id: ids[0], status: 'queued' });
    const second = await service.list(ada, first.nextCursor ?? undefined);
    expect(second).toMatchObject({ items: [{ id: ids.at(-1) }], nextCursor: null });
  });

  it('is empty for a new user', async () => {
    expect(await service.list(ada)).toEqual({ items: [], nextCursor: null });
  });
});

describe('cancel', () => {
  it('gives the price of a loop in the queue back', async () => {
    const id = await addLoop();

    expect(await service.cancel(ada, id)).toMatchObject({ id, status: 'canceled', files: null });

    expect(await world.loop(id)).toMatchObject({
      status: 'canceled',
      finishedAt: LATER,
      startedAt: null,
      reservedCostUsd: 0,
      billedCostUsd: null,
    });
  });

  it('keeps the price of a loop that was sent', async () => {
    const id = await addLoop({ ...processing, providerJobId: 'job-1' });

    expect(await service.cancel(ada, id)).toMatchObject({ status: 'canceled' });

    // The job id stays, too: the worker cancels the job with it.
    expect(await world.loop(id)).toMatchObject({
      finishedAt: LATER,
      reservedCostUsd: 0.27,
      providerJobId: 'job-1',
    });
  });

  it.each([
    ['is ready', waiting],
    ['was shared', closed('shared')],
    ['has failed', failed],
    ['was canceled before', canceled],
  ])('changes nothing when the loop %s', async (_name, state) => {
    const id = await addLoop(state);
    const before = await world.loop(id);

    expect(await service.cancel(ada, id)).toEqual(await service.get(ada, id));

    expect(await world.loop(id)).toEqual(before);
  });

  it('never gives a price back when the worker takes the loop at the same moment', async () => {
    const store = new LoopStore(world.db);
    for (let round = 0; round < 20; round += 1) {
      const id = await world.addLoop();
      const [wasSent] = await Promise.all([store.claim(id, LATER), world.cancel(id)]);

      expect(await world.loop(id)).toMatchObject({
        status: 'canceled',
        startedAt: wasSent ? LATER : null,
        reservedCostUsd: wasSent ? 0.27 : 0,
      });
    }
  });

  it('decides about the price after it has waited for the worker', async () => {
    const id = await addLoop();
    let canceling: Promise<unknown> | undefined;

    await world.db.transaction(async (tx) => {
      await tx.update(animation).set(processing).where(eq(animation.id, id));
      canceling = service.cancel(ada, id);
      await vi.waitFor(async () => {
        const { rows } = await world.db.execute(sql`select 1 from pg_locks where not granted`);
        expect(rows).not.toHaveLength(0);
      });
    });
    await canceling;

    expect(await world.loop(id)).toMatchObject({ status: 'canceled', reservedCostUsd: 0.27 });
  });
});

describe('discard', () => {
  it('closes a loop that waits, and answers the same the second time', async () => {
    const id = await addLoop(waiting);

    const first = await service.discard(ada, id);
    expect(first).toMatchObject({ closedReason: 'discarded', files: null, expiresAt: null });
    setClock(LATER.getTime() + 1_000);
    expect(await service.discard(ada, id)).toEqual(first);

    // The keys are for the cleanup, and the bill stays in the budget.
    expect(await world.loop(id)).toMatchObject({ closedAt: LATER, billedCostUsd: 0.25, ...FILES });
  });

  it.each([
    ['is in the queue', {}],
    ['is being made', processing],
    ['was shared', closed('shared')],
  ])('is refused when the loop %s', async (_name, state) => {
    const id = await addLoop(state);
    const before = await world.loop(id);

    await expect(service.discard(ada, id)).rejects.toBeInstanceOf(ConflictException);

    expect(await world.loop(id)).toEqual(before);
  });

  it.each([
    ['has failed', failed],
    ['was canceled', canceled],
    ['has expired', closed('expired')],
  ])('has nothing to do when the loop %s', async (_name, state) => {
    const id = await addLoop(state);
    const before = await world.loop(id);

    await service.discard(ada, id);

    expect(await world.loop(id)).toEqual(before);
  });

  it('says that a loop has expired when nobody has closed it yet', async () => {
    const id = await addLoop(waiting);
    setClock(START.getTime() + DAY);

    expect(await service.discard(ada, id)).toMatchObject({ closedReason: 'expired' });
  });
});
