import { Logger } from '@nestjs/common';
import type { AnimationPreset } from '@repo/trpc/schemas';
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

import type { AnimationsService } from '../src/animations/animations.service.js';
import { MockAnimationProvider } from '../src/animations/providers/mock-animation.provider.js';
import { MockSafetyCheck } from '../src/animations/safety/mock-safety-check.js';
import {
  type SafetyCheck,
  SafetyCheckError,
  type SafetyVerdict,
} from '../src/animations/safety/safety-check.js';
import { LoopError, LoopRunner } from '../src/animations/worker/loop-runner.js';
import { LoopStore } from '../src/animations/worker/loop-store.js';
import { animation, motionConsent } from '../src/database/schema.js';
import { createAnimations } from './support/animations.js';
import { LoopWorld, PHOTO, SECRET } from './support/loops.js';

// The safety check in front of the provider (AB.26, AB.28, AB.37), with a real database and without a
// queue. A database of its own: the budget counts the loops of all users.

const never = new AbortController().signal;
const FAL_PRESETS = ['subtle_motion', 'water_and_sky', 'custom_prompt'] as const;
const FREE_PRESETS = ['slow_zoom', 'parallax'] as const;

let world: LoopWorld;
let provider: MockAnimationProvider;
let submit: MockInstance<MockAnimationProvider['submit']>;
const check = vi.fn<SafetyCheck['check']>();
let logs: MockInstance[];

beforeAll(async () => {
  world = await LoopWorld.create();
});

beforeEach(() => {
  provider = new MockAnimationProvider();
  submit = vi.spyOn(provider, 'submit');
  check.mockReset().mockResolvedValue({ result: 'allowed' });
  logs = (['log', 'warn', 'error', 'debug'] as const).map((level) =>
    vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined),
  );
});

afterEach(async () => {
  expect(JSON.stringify(logs.map((log) => log.mock.calls))).not.toContain(SECRET);
  vi.restoreAllMocks();
  await world.db.execute(sql`delete from pgboss.job`);
  await world.clear();
});

afterAll(() => world.close());

const createRunner = (safetyCheck: SafetyCheck = { check }) =>
  new LoopRunner({
    store: new LoopStore(world.db),
    files: world.createFiles(),
    storage: world.storage,
    providers: { get: () => provider },
    safetyCheck,
    timeLimitMs: 60_000,
    sleep: () => new Promise((resolve) => setImmediate(resolve)),
  });

const promptOf = (preset: AnimationPreset) => (preset === 'custom_prompt' ? SECRET : null);
const addLoop = (preset: AnimationPreset = 'custom_prompt') =>
  world.addLoop({ preset, prompt: promptOf(preset) });
const refusal = (blame: 'prompt' | 'photo' | 'both'): SafetyVerdict => ({
  result: 'refused',
  blame,
  categories: ['violence'],
});

describe('a loop with a style of fal', () => {
  it.each(FAL_PRESETS)(
    'is checked with its photo and prompt, and then sent: %s',
    async (preset) => {
      const id = await addLoop(preset);
      submit.mockImplementationOnce(async (request) => {
        // The result is on record before anything leaves.
        expect(await world.loop(id)).toMatchObject({
          checkResult: 'allowed',
          status: 'processing',
        });
        return new MockAnimationProvider().submit(request);
      });

      await createRunner().run(id, never);

      expect(check).toHaveBeenCalledOnce();
      expect(check.mock.calls[0]?.[0]).toEqual({
        image: await world.storage.read(PHOTO),
        prompt: promptOf(preset),
      });
      expect(submit).toHaveBeenCalledOnce();
      const loop = await world.loop(id);
      expect(loop).toMatchObject({ status: 'succeeded', checkResult: 'allowed' });
      expect(loop.checkedAt).toBeInstanceOf(Date);
      expect(loop.checkCategories).toBeNull();
    },
  );

  it.each([
    ['prompt', 'prompt_refused'],
    ['photo', 'photo_refused'],
    ['both', 'photo_and_prompt_refused'],
  ] as const)('is not sent and costs nothing when the check blames %s', async (blame, error) => {
    check.mockResolvedValue(refusal(blame));
    const id = await addLoop();

    await createRunner().run(id, never);
    await createRunner().run(id, never);

    expect(check).toHaveBeenCalledOnce();
    expect(submit).not.toHaveBeenCalled();
    expect(await world.loop(id)).toMatchObject({
      status: 'failed',
      error,
      startedAt: null,
      reservedCostUsd: 0,
      billedCostUsd: null,
      checkResult: 'refused',
      checkCategories: ['violence'],
    });
  });

  it.each<[string, Error]>([
    ['has no answer', new SafetyCheckError('no_answer')],
    ['breaks', new TypeError('something else')],
  ])('is not sent and costs nothing when the check %s', async (_name, error) => {
    check.mockRejectedValue(error);
    const id = await addLoop();

    // No rejection, so the queue does not repeat it.
    await createRunner().run(id, never);

    expect(submit).not.toHaveBeenCalled();
    const loop = await world.loop(id);
    expect(loop).toMatchObject({
      status: 'failed',
      error: 'check_unavailable',
      reservedCostUsd: 0,
      checkResult: 'unreachable',
      checkCategories: null,
    });
    expect(loop.checkedAt).toBeInstanceOf(Date);
  });

  it('is not checked again by a run after a crash', async () => {
    const id = await world.addLoop({ checkResult: 'allowed', checkedAt: new Date() });

    await createRunner().run(id, never);

    expect(check).not.toHaveBeenCalled();
    expect(await world.loop(id)).toMatchObject({ status: 'succeeded' });
  });

  it('goes back into the queue when the worker stops during the check', async () => {
    const stopping = new AbortController();
    check.mockImplementationOnce(() => {
      stopping.abort(new LoopError('stopped'));
      return Promise.reject(new SafetyCheckError('stopped'));
    });
    const id = await addLoop();

    await expect(createRunner().run(id, stopping.signal)).rejects.toBeInstanceOf(LoopError);
    expect(await world.loop(id)).toMatchObject({ status: 'queued', checkResult: null });
    expect(submit).not.toHaveBeenCalled();

    await createRunner().run(id, never);
    expect(await world.loop(id)).toMatchObject({ status: 'succeeded', checkResult: 'allowed' });
  });

  it('is refused also when the worker stops before the check has said who is to blame', async () => {
    const stopping = new AbortController();
    check.mockImplementationOnce(() => {
      stopping.abort(new LoopError('stopped'));
      return Promise.resolve(refusal('both'));
    });
    const id = await addLoop();

    await createRunner().run(id, stopping.signal);

    expect(await world.loop(id)).toMatchObject({
      status: 'failed',
      error: 'photo_and_prompt_refused',
      checkResult: 'refused',
      reservedCostUsd: 0,
    });
    expect(submit).not.toHaveBeenCalled();
  });

  it.each<[string, SafetyVerdict]>([
    ['allowed', { result: 'allowed' }],
    ['refused', refusal('prompt')],
  ])('stays canceled when that happens during the check: %s', async (checkResult, verdict) => {
    const id = await addLoop();
    check.mockImplementationOnce(async () => {
      await world.cancel(id);
      return verdict;
    });

    await createRunner().run(id, never);

    expect(submit).not.toHaveBeenCalled();
    expect(await world.loop(id)).toMatchObject({
      status: 'canceled',
      error: null,
      reservedCostUsd: 0,
      checkResult,
    });
  });

  describe.each(['queued', 'processing'] as const)(
    'stays in the queue when another worker let it through during the check, and it is %s',
    (status) => {
      it.each<[string, () => Promise<SafetyVerdict>]>([
        ['refused', () => Promise.resolve(refusal('prompt'))],
        ['without an answer', () => Promise.reject(new SafetyCheckError('no_answer'))],
      ])('%s', async (_name, answer) => {
        const id = await addLoop();
        const store = new LoopStore(world.db);
        check.mockImplementationOnce(async () => {
          await store.saveCheck(id, { checkResult: 'allowed', checkedAt: new Date() });
          if (status === 'processing') await store.claim(id, new Date());
          return answer();
        });

        await expect(createRunner().run(id, never)).rejects.toMatchObject({
          code: 'checked_by_another',
        });

        expect(submit).not.toHaveBeenCalled();
        expect(await world.loop(id)).toMatchObject({
          status,
          error: null,
          checkResult: 'allowed',
          reservedCostUsd: 0.27,
        });
      });
    },
  );
});

describe('a loop with a free style', () => {
  it.each(FREE_PRESETS)(
    'is made without the check, also while that is down: %s',
    async (preset) => {
      check.mockRejectedValue(new SafetyCheckError('no_answer'));
      // A row from before T-B.8 has no result.
      const old = await addLoop(preset);
      const maker = await world.addMaker({ hasAgreed: false });
      const { id } = await createAnimations(world.db).request(maker.id, {
        preset,
        image: maker.image,
      });
      await world.db.update(animation).set({ sourceImage: PHOTO }).where(eq(animation.id, id));
      expect(await world.loop(id)).toMatchObject({ checkResult: 'not_needed', checkedAt: null });

      for (const loop of [old, id]) {
        await createRunner().run(loop, never);
        expect(await world.loop(loop)).toMatchObject({
          status: 'succeeded',
          checkResult: 'not_needed',
          checkedAt: null,
        });
      }

      expect(check).not.toHaveBeenCalled();
    },
  );
});

/** Asks for a loop as the user does, and lets the worker make it. */
async function make(
  service: AnimationsService,
  userId: string,
  image: string,
  prompt: string | null,
): Promise<string> {
  const { id } = await service.request(
    userId,
    prompt === null ? { preset: 'slow_zoom', image } : { preset: 'custom_prompt', image, prompt },
  );
  await createRunner(new MockSafetyCheck()).run(id, never);
  if ((await world.loop(id)).status === 'succeeded') await service.discard(userId, id);
  return id;
}

describe('the records of a day (AB.28)', () => {
  it('have the status, the times, the check and the price of every loop, and nothing private is in the log', async () => {
    const maker = await world.addMaker();
    await world.storage.save(maker.image, await world.storage.read(PHOTO), 'image/webp');
    const service = createAnimations(world.db, { budgetUsd: 1 });
    const makeOne = (prompt: string | null) => make(service, maker.id, maker.image, prompt);

    const ids = {
      finished: await makeOne(SECRET),
      failed: await makeOne(`${SECRET} test:fail`),
      refused: await makeOne(`${SECRET} test:refuse`),
      unchecked: await makeOne(`${SECRET} test:check-down`),
      free: await makeOne(null),
    };

    const time = expect.any(Date) as Date;
    const allowed = { checkResult: 'allowed', checkedAt: time, startedAt: time, finishedAt: time };
    const unsent = { status: 'failed', startedAt: null, finishedAt: time, checkedAt: time };
    // The bill, or the highest price while none is known: `billed` tells which of the two it is.
    expect(await world.loop(ids.finished)).toMatchObject({
      ...allowed,
      status: 'succeeded',
      reservedCostUsd: 0.27,
      billedCostUsd: 0.25,
    });
    expect(await world.loop(ids.failed)).toMatchObject({
      ...allowed,
      status: 'failed',
      reservedCostUsd: 0.27,
      billedCostUsd: null,
    });
    const nothing = { reservedCostUsd: 0, billedCostUsd: null };
    expect(await world.loop(ids.refused)).toMatchObject({
      ...unsent,
      ...nothing,
      checkResult: 'refused',
    });
    expect(await world.loop(ids.unchecked)).toMatchObject({
      ...unsent,
      ...nothing,
      checkResult: 'unreachable',
    });
    expect(await world.loop(ids.free)).toMatchObject({
      status: 'succeeded',
      startedAt: time,
      finishedAt: time,
      checkResult: 'not_needed',
      checkedAt: null,
      reservedCostUsd: 0,
      billedCostUsd: 0,
    });
    expect(submit).toHaveBeenCalledTimes(3);

    // $0.52 of the day are gone, so $0.27 more fit into $0.79 and not into $0.78.
    const falStyles = async (budgetUsd: number) =>
      (await createAnimations(world.db, { budgetUsd }).limits(maker.id)).falStyles;
    expect(await falStyles(0.79)).toBe('available');
    expect(await falStyles(0.78)).toBe('budget_used_up');
    // Only the two finished ones count for the day of the user.
    expect((await service.limits(maker.id)).loopsLeft).toBe(1);

    const text = JSON.stringify(logs.map((log) => log.mock.calls));
    for (const id of Object.values(ids)) expect(text).toContain(id);
    expect(text).not.toMatch(
      new RegExp(`${SECRET}|${maker.image}|@example\\.com|cookie|base64|Bearer|sk-`, 'i'),
    );
  });
});

describe('the consent before the check', () => {
  it('is asked for again after version 1, and nothing is handed over before (AB.37)', async () => {
    const alan = await world.addMaker({ hasAgreed: false });
    await world.db.insert(motionConsent).values({ userId: alan.id, version: 1 });
    const service = createAnimations(world.db);

    await expect(
      service.request(alan.id, { preset: 'water_and_sky', image: alan.image }),
    ).rejects.toMatchObject({ status: 428 });

    expect((await service.limits(alan.id)).hasConsent).toBe(false);
    expect(await world.db.$count(animation)).toBe(0);
    const { rows } = await world.db.execute(sql`select 1 from pgboss.job`);
    expect(rows).toEqual([]);
  });

  it('can be taken back while a loop is being made, which still gets ready (AB.39)', async () => {
    const ada = await world.addMaker();
    await world.storage.save(ada.image, await world.storage.read(PHOTO), 'image/webp');
    const service = createAnimations(world.db);
    const { id } = await service.request(ada.id, { preset: 'water_and_sky', image: ada.image });

    await service.withdrawConsent(ada.id);
    await createRunner().run(id, never);

    expect(await world.loop(id)).toMatchObject({ status: 'succeeded', closedAt: null });
  });
});
