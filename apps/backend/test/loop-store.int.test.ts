import { randomUUID } from 'node:crypto';

import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import type { NewAnimation } from '../src/animations/animations.schema.js';
import { ClipRefusedError } from '../src/animations/media/loop-media.js';
import { LoopStore } from '../src/animations/worker/loop-store.js';
import { LoopWorld, PHOTO } from './support/loops.js';

const START = new Date('2026-12-30T10:00:00.000Z');
const END = new Date('2026-12-30T10:01:00.000Z');
const KEYS = { mp4Key: 'a.mp4', gifKey: 'a.gif', posterKey: 'a.jpg' };

const STATES = {
  queued: { checkResult: 'allowed', checkedAt: START },
  processing: { status: 'processing', startedAt: START },
  succeeded: { status: 'succeeded', startedAt: START, finishedAt: END, ...KEYS },
  failed: { status: 'failed', error: 'x', finishedAt: END },
  canceled: { status: 'canceled', finishedAt: END },
} satisfies Record<string, Partial<NewAnimation>>;
const ALL = Object.keys(STATES) as (keyof typeof STATES)[];

let world: LoopWorld;
let store: LoopStore;

beforeAll(async () => {
  world = await LoopWorld.create();
  store = new LoopStore(world.db);
});
afterEach(() => world.clear());
afterAll(() => world.close());

describe('LoopStore', () => {
  /** Tries a change on a loop in every state. Returns the states in which the loop changed. */
  async function changedFrom(change: (id: string) => Promise<unknown>): Promise<string[]> {
    const changed: string[] = [];
    for (const state of ALL) {
      const id = await world.addLoop(STATES[state]);
      const before = await world.loop(id);
      await change(id);
      const after = await world.loop(id);
      if (JSON.stringify(after) !== JSON.stringify(before)) changed.push(state);
    }
    return changed;
  }

  it('changes a loop only from the right status', async () => {
    expect(await changedFrom((id) => store.claim(id, END))).toEqual(['queued']);
    expect(await changedFrom((id) => store.release(id))).toEqual(['processing']);
    expect(await changedFrom((id) => store.succeed(id, KEYS, 0.25, END))).toEqual(['processing']);
    expect(await changedFrom((id) => store.fail(id, 'queued', 'why', END))).toEqual(['queued']);
    expect(await changedFrom((id) => store.fail(id, 'processing', 'why', END))).toEqual([
      'processing',
    ]);
    expect(await changedFrom((id) => store.saveJob(id, 'job-1'))).toEqual(ALL);
  });

  it('gives nobody a loop that the safety check has not let through', async () => {
    const refused = { checkResult: 'refused', checkedAt: START } as const;
    const unreachable = { checkResult: 'unreachable', checkedAt: START } as const;
    for (const check of [{}, refused, unreachable]) {
      expect(await store.claim(await world.addLoop(check), START)).toBe(false);
    }
    for (const check of [STATES.queued, { checkResult: 'not_needed' } as const]) {
      expect(await store.claim(await world.addLoop(check), START)).toBe(true);
    }
  });

  it('refuses only a queued loop without a result, and keeps the first result', async () => {
    const check = { checkResult: 'refused', checkedAt: END, checkCategories: ['hate'] } as const;
    const refuse = (id: string) =>
      store.refuse(id, 'prompt_refused', { ...check, checkCategories: ['hate'] }, END);
    expect(await changedFrom(refuse)).toEqual([]);
    const id = await world.addLoop();

    expect(await refuse(id)).toBe(true);
    await store.saveCheck(id, { checkResult: 'allowed', checkedAt: START });

    expect(await world.loop(id)).toMatchObject({
      status: 'failed',
      error: 'prompt_refused',
      finishedAt: END,
      reservedCostUsd: 0,
      ...check,
    });
  });

  it('gives a loop to only one of many that claim it at once', async () => {
    const id = await world.addLoop(STATES.queued);

    const claims = await Promise.all(Array.from({ length: 8 }, () => store.claim(id, START)));

    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(await world.loop(id)).toMatchObject({ status: 'processing', startedAt: START });
  });

  it('never puts a loop back into the queue that has a job at the provider', async () => {
    const id = await world.addLoop({ ...STATES.processing, providerJobId: 'job-1' });

    await store.release(id);

    expect(await world.loop(id)).toMatchObject({ status: 'processing', providerJobId: 'job-1' });
  });

  it('says which status a loop has when its job is stored', async () => {
    expect(await store.saveJob(await world.addLoop(STATES.processing), 'job-1')).toBe('processing');
    expect(await store.saveJob(await world.addLoop(STATES.canceled), 'job-2')).toBe('canceled');
    expect(await store.saveJob(randomUUID(), 'job-3')).toBeUndefined();
  });

  it('gives the price back only for an ended loop without a job, a bill or a later start', async () => {
    const started = { startedAt: START };
    const giveBack = (id: string) => store.giveBack({ id, ...started });
    const kept = [
      STATES.processing,
      STATES.succeeded,
      { ...STATES.canceled, ...started, providerJobId: 'job-1' },
      { ...STATES.failed, ...started, billedCostUsd: 0.12 },
      { ...STATES.canceled, startedAt: END },
    ];

    for (const state of kept) {
      const id = await world.addLoop(state);
      await giveBack(id);
      expect(await world.loop(id)).toMatchObject({ ...state, reservedCostUsd: 0.27 });
    }
    for (const state of [STATES.canceled, STATES.failed]) {
      const id = await world.addLoop({ ...state, ...started });
      await giveBack(id);
      expect(await world.loop(id)).toMatchObject({ ...state, ...started, reservedCostUsd: 0 });
    }
  });

  it('keeps the reserved price of a failed loop, unless nothing was sent', async () => {
    const [sent, unused, billed] = [
      await world.addLoop(STATES.processing),
      await world.addLoop(STATES.processing),
      await world.addLoop(STATES.processing),
    ];

    expect(await store.fail(sent, 'processing', 'time_limit', END)).toBe(true);
    await store.fail(unused, 'processing', 'bad_image', END, { isUnused: true });
    await store.fail(billed, 'processing', 'no_file', END, { billedCostUsd: 0.12 });

    expect(await world.loop(sent)).toMatchObject({
      status: 'failed',
      error: 'time_limit',
      finishedAt: END,
      reservedCostUsd: 0.27,
      billedCostUsd: null,
    });
    expect(await world.loop(unused)).toMatchObject({ reservedCostUsd: 0, billedCostUsd: null });
    expect(await world.loop(billed)).toMatchObject({ reservedCostUsd: 0.27, billedCostUsd: 0.12 });
  });

  it('counts the failures among the last finished loops of a model', async () => {
    const finished = (state: 'succeeded' | 'failed' | 'canceled', second: number, model = 'h3') =>
      world.addLoop({
        ...STATES[state],
        startedAt: START,
        model,
        finishedAt: new Date(END.getTime() + second),
      });
    // Too old, stopped by the safety check, of another model, or without a say.
    await finished('failed', 1);
    for (const checkResult of ['refused', 'unreachable'] as const) {
      await world.addLoop({
        ...STATES.failed,
        model: 'h3',
        checkResult,
        checkedAt: START,
        finishedAt: new Date(END.getTime() + 9),
      });
    }
    await finished('failed', 7, 'omni');
    await finished('canceled', 8);
    await finished('succeeded', 2);
    await finished('failed', 3);
    await finished('failed', 4);

    expect(await store.countFailures('h3', 3)).toBe(2);
    expect(await store.countFailures('h3', 5)).toBe(3);
  });

  it('counts a loop that was given up because the model took no request', async () => {
    const id = await world.addLoop({ ...STATES.queued, model: 'busy' });
    await store.claim(id, START);
    await store.release(id);
    await store.fail(id, 'queued', 'gave_up', END, { isUnused: true });

    expect(await world.loop(id)).toMatchObject({ status: 'failed', startedAt: null });
    expect(await store.countFailures('busy', 5)).toBe(1);
  });
});

describe('LoopFiles', () => {
  it('stores the three files under the id of the loop, again and again, and deletes them', async () => {
    const files = world.createFiles();
    const id = randomUUID();

    const save = (clip: string) =>
      files.save(
        { id, sourceImage: PHOTO },
        Buffer.from(clip),
        { isLoop: false },
        new AbortController().signal,
      );

    await save('first');
    const keys = await save('second');

    expect(keys).toEqual({ mp4Key: `${id}.mp4`, gifKey: `${id}.gif`, posterKey: `${id}.jpg` });
    expect(await world.files()).toEqual(Object.values(keys).sort());
    const read = async (key: string) => (await world.storage.read(key)).toString();
    expect(await read(keys.mp4Key)).toBe('second');
    expect(await read(keys.gifKey)).toBe('a GIF');
    expect(await read(keys.posterKey)).toBe('a JPEG');

    await files.delete(id);
    expect(await world.files()).toEqual([]);
  });

  it('stores nothing from a clip that is refused', async () => {
    const files = world.createFiles({
      ...world.media,
      make: () => Promise.reject(new ClipRefusedError('hard_cut')),
    });
    const saved = files.save(
      { id: randomUUID(), sourceImage: PHOTO },
      Buffer.from('a clip'),
      { isLoop: false },
      new AbortController().signal,
    );

    await expect(saved).rejects.toThrow(ClipRefusedError);
    expect(await world.files()).toEqual([]);
  });
});
