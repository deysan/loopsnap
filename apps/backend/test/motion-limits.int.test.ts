import { HttpException } from '@nestjs/common';
import {
  type AnimationPreset,
  type CreateAnimationInput,
  MOTION_CONSENT,
} from '@repo/trpc/schemas';
import { asc, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import type { NewAnimation } from '../src/animations/animations.schema.js';
import {
  type AnimationsService,
  BUDGET_USED_UP,
  FAL_OFF,
  MOTION_OFF,
  NO_CONSENT,
  NO_LOOPS_LEFT,
  ONE_AT_A_TIME,
  tooManyAttempts,
} from '../src/animations/animations.service.js';
import { OLD_CONSENT } from '../src/animations/motion-consent.js';
import { MotionLimits } from '../src/animations/motion-limits.js';
import { LoopStore } from '../src/animations/worker/loop-store.js';
import * as schema from '../src/database/schema.js';
import { animation, motionConsent } from '../src/database/schema.js';
import { UNKNOWN_IMAGE } from '../src/uploads/upload-ownership.js';
import { createAnimations } from './support/animations.js';
import { LoopWorld } from './support/loops.js';

// Which requests for a loop are refused. A database of its own: the budget counts the loops of all users.

const NOON = new Date('2026-12-30T12:00:00.000Z');
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const NEXT_VERSION = MOTION_CONSENT.version + 1;
const FILES = { mp4Key: 'a.mp4', gifKey: 'a.gif', posterKey: 'a.webp' };

interface Maker {
  id: string;
  image: string;
}

let world: LoopWorld;
let ada: Maker;

const setClock = (now: Date | number) => vi.useFakeTimers({ toFake: ['Date'], now });

beforeAll(async () => {
  world = await LoopWorld.create();
});

beforeEach(async () => {
  setClock(NOON);
  ada = await world.addMaker();
});

afterEach(async () => {
  vi.useRealTimers();
  await world.db.execute(sql`delete from pgboss.job`);
  await world.clear();
});

afterAll(() => world.close());

const inputOf = (image: string, preset: AnimationPreset): CreateAnimationInput =>
  preset === 'custom_prompt' ? { preset, image, prompt: 'Waves' } : { preset, image };

const ask = (service: AnimationsService, { id, image }: Maker, preset: AnimationPreset) =>
  service.request(id, inputOf(image, preset));

/** The status and the message of a refusal, or `started`. */
const answerOf = (request: Promise<unknown>) =>
  request.then(
    () => 'started',
    (error: unknown) => {
      if (!(error instanceof HttpException)) throw error;
      return [error.getStatus(), error.message];
    },
  );
const answersOf = (requests: Promise<unknown>[]) => Promise.all(requests.map(answerOf));
const startedIn = (answers: unknown[]) => answers.filter((answer) => answer === 'started').length;

/** A loop that is over, so that it does not stop the next one. By default it was free and counts. */
const addPast = (userId: string, change: Partial<NewAnimation> = {}) =>
  world.addLoop({ ...past(userId), ...change });
function past(userId: string): Partial<NewAnimation> {
  const at = new Date();
  return {
    userId,
    status: 'succeeded',
    startedAt: at,
    finishedAt: at,
    closedAt: at,
    closedReason: 'shared',
    ...FILES,
    reservedCostUsd: 0,
    createdAt: at,
  };
}
const NOT_READY = {
  closedAt: null,
  closedReason: null,
  mp4Key: null,
  gifKey: null,
  posterKey: null,
};
const failed = { ...NOT_READY, status: 'failed', error: 'time_limit' } as const;
const canceled = { ...NOT_READY, status: 'canceled' } as const;
const canceledInQueue = { ...canceled, startedAt: null } as const;

/** Ends the open loop of a user, as if it had been shared. */
async function endLoopOf(userId: string): Promise<void> {
  const at = new Date();
  await world.db
    .update(animation)
    .set({
      status: 'succeeded',
      startedAt: at,
      finishedAt: at,
      closedAt: at,
      closedReason: 'shared',
      ...FILES,
    })
    .where(eq(animation.userId, userId));
}

const countLoops = () => world.db.$count(animation);
const countJobs = async () =>
  (await world.db.execute<{ count: number }>(sql`select count(*)::int as count from pgboss.job`))
    .rows[0]?.count;

describe('a loop that nothing speaks against', () => {
  it('is stored with its price and its job, and shown without them', async () => {
    const loop = await ask(createAnimations(world.db), ada, 'custom_prompt');

    expect(loop).toEqual({
      id: loop.id,
      status: 'queued',
      preset: 'custom_prompt',
      prompt: 'Waves',
      image: `/files/${ada.image}`,
      imageKey: ada.image,
      files: null,
      closedReason: null,
      failure: null,
      createdAt: NOON.toISOString(),
      expiresAt: null,
    });
    expect(await world.loop(loop.id)).toMatchObject({
      userId: ada.id,
      reservedCostUsd: 0.27,
      createdAt: NOON,
    });
    expect(await countJobs()).toBe(1);
  });

  it('needs only the connection of its transaction', async () => {
    const pool = new Pool({ connectionString: world.url, max: 1, connectionTimeoutMillis: 1_000 });
    try {
      const small = createAnimations(drizzle(pool, { schema }));

      expect((await ask(small, ada, 'subtle_motion')).status).toBe('queued');
    } finally {
      await pool.end();
    }
  });
});

describe('the order of the refusals', () => {
  const REASONS = [
    ['a foreign photo', 400, UNKNOWN_IMAGE],
    ['a budget of 0', 412, MOTION_OFF],
    ['the switch', 412, FAL_OFF],
    ['no consent', 428, NO_CONSENT],
    ['an open loop', 409, ONE_AT_A_TIME],
    ['no loops left', 429, NO_LOOPS_LEFT],
    ['too many attempts', 429, tooManyAttempts(10)],
    ['the budget', 429, BUDGET_USED_UP],
  ] as const;

  it.each(REASONS.map((reason, index) => [...reason, index] as const))(
    '%s comes before everything after it, and nothing is stored',
    async (_name, status, message, first) => {
      // This reason and all later ones are true.
      const isTrue = (reason: number) => first <= reason;
      const maker = await world.addMaker({ hasAgreed: !isTrue(3) });
      if (isTrue(4)) await addPast(maker.id, { closedAt: null, closedReason: null });
      else if (isTrue(5)) await addPast(maker.id);
      if (isTrue(6)) await addPast(maker.id, failed);
      const service = createAnimations(world.db, {
        budgetUsd: isTrue(1) ? 0 : 0.1,
        isFalEnabled: !isTrue(2),
        loopsPerDay: 1,
        attempts: isTrue(6) ? 1 : 10,
      });
      const before = await countLoops();

      const image = isTrue(0) ? ada.image : maker.image;
      const answer = await answerOf(ask(service, { ...maker, image }, 'custom_prompt'));

      expect(answer).toEqual([status, message]);
      expect(await countLoops()).toBe(before);
      expect(await countJobs()).toBe(0);
    },
  );

  it.each(['subtle_motion', 'water_and_sky', 'custom_prompt'] as const)(
    'the switch, the consent and the budget stop %s',
    async (preset) => {
      const off = createAnimations(world.db, { isFalEnabled: false });
      const poor = createAnimations(world.db, { budgetUsd: 0.26 });
      const newVersion = createAnimations(world.db, { consentVersion: NEXT_VERSION });

      expect(await answerOf(ask(off, ada, preset))).toEqual([412, FAL_OFF]);
      expect(await answerOf(ask(newVersion, ada, preset))).toEqual([428, NO_CONSENT]);
      expect(await answerOf(ask(poor, ada, preset))).toEqual([429, BUDGET_USED_UP]);
      expect(await countLoops()).toBe(0);
    },
  );

  it.each(['slow_zoom', 'parallax'] as const)(
    'only a budget of 0 stops %s, and it changes no sum',
    async (preset) => {
      const maker = await world.addMaker({ hasAgreed: false });
      const off = createAnimations(world.db, { budgetUsd: 0 });
      expect(await answerOf(ask(off, maker, preset))).toEqual([412, MOTION_OFF]);

      await addPast(ada.id, { reservedCostUsd: 0.27 });
      const poor = createAnimations(world.db, { budgetUsd: 0.27, isFalEnabled: false });
      const { id } = await ask(poor, maker, preset);

      expect(await world.loop(id)).toMatchObject({ reservedCostUsd: 0 });
    },
  );
});

describe('the limit of a user', () => {
  it.each([3, 1])('lets one of ten requests at once start, with %d left', async (left) => {
    const service = createAnimations(world.db);
    for (let used = left; used < 3; used += 1) await addPast(ada.id);

    const answers = await answersOf(
      Array.from({ length: 10 }, () => ask(service, ada, 'custom_prompt')),
    );

    expect(startedIn(answers)).toBe(1);
    expect(answers.filter((answer) => answer !== 'started')).toEqual(
      Array.from({ length: 9 }, () => [409, ONE_AT_A_TIME]),
    );
    expect(await countJobs()).toBe(1);
  });

  it.each<[string, Partial<NewAnimation>, number]>([
    ['shared', {}, 1],
    ['discarded', { closedReason: 'discarded' }, 1],
    ['expired', { closedReason: 'expired' }, 1],
    ['canceled after its start', canceled, 1],
    ['canceled in the queue', canceledInQueue, 0],
    ['failed', failed, 0],
  ])('counts a loop that was %s: %#', async (_name, change, count) => {
    const service = createAnimations(world.db, { loopsPerDay: 1 });
    await addPast(ada.id, change);

    expect((await service.limits(ada.id)).loopsLeft).toBe(1 - count);
    expect(await answerOf(ask(service, ada, 'slow_zoom'))).toEqual(
      count === 0 ? 'started' : [429, NO_LOOPS_LEFT],
    );
    // Another user is not affected.
    expect(await answerOf(ask(service, await world.addMaker(), 'slow_zoom'))).toBe('started');
  });

  it('counts a loop that is being made, and gives it back when it fails', async () => {
    const service = createAnimations(world.db);
    const { id } = await ask(service, ada, 'slow_zoom');
    expect((await service.limits(ada.id)).loopsLeft).toBe(2);

    await new LoopStore(world.db).fail(id, 'queued', 'gave_up', new Date());

    expect((await service.limits(ada.id)).loopsLeft).toBe(3);
  });
});

describe('the limit of attempts', () => {
  const FULL = [429, tooManyAttempts(10)];
  /** Many loops for a day, so that only the attempts are in the way. */
  const create = (attempts = 10) => createAnimations(world.db, { loopsPerDay: 1000, attempts });
  const addPasts = async (count: number, change?: Partial<NewAnimation>) => {
    for (let index = 0; index < count; index += 1) await addPast(ada.id, change);
  };

  it.each<[string, Partial<NewAnimation>]>([
    ['finished', {}],
    ['finished and free', { preset: 'slow_zoom', prompt: null, checkResult: 'not_needed' }],
    ['failed', failed],
    ['canceled', canceled],
    ['canceled in the queue', canceledInQueue],
    [
      'refused by the check',
      {
        ...failed,
        startedAt: null,
        error: 'prompt_refused',
        checkResult: 'refused',
        checkedAt: NOON,
      },
    ],
    [
      'without a check',
      {
        ...failed,
        startedAt: null,
        error: 'check_unavailable',
        checkResult: 'unreachable',
        checkedAt: NOON,
      },
    ],
  ])('counts ten loops that were %s, for every style', async (_name, change) => {
    await addPasts(9, change);
    expect((await create().limits(ada.id)).tryAgainAt).toBeNull();
    await addPasts(1, change);

    expect((await create().limits(ada.id)).tryAgainAt).toBe('2026-12-30T12:10:00.000Z');
    expect(await answerOf(ask(create(), ada, 'custom_prompt'))).toEqual(FULL);
    expect(await answerOf(ask(create(), ada, 'slow_zoom'))).toEqual(FULL);
    // Another user is not affected.
    expect(await answerOf(ask(create(), await world.addMaker(), 'custom_prompt'))).toBe('started');
  });

  it('allows the tenth one', async () => {
    await addPasts(9);

    expect(await answerOf(ask(create(), ada, 'slow_zoom'))).toBe('started');
  });

  it('ends exactly 10 minutes after the first one, whatever was refused meanwhile', async () => {
    await addPasts(1);
    setClock(NOON.getTime() + 3 * MINUTE);
    await addPasts(9);
    const before = await countLoops();

    for (const [after, minutes] of [
      [3 * MINUTE, 7],
      [3 * MINUTE + 1, 7],
      [4 * MINUTE, 6],
      [9 * MINUTE, 1],
      [10 * MINUTE - 1, 1],
    ] as const) {
      setClock(NOON.getTime() + after);
      expect(await answerOf(ask(create(), ada, 'custom_prompt'))).toEqual([
        429,
        tooManyAttempts(minutes),
      ]);
    }
    // They are not attempts, so nothing of them is stored or handed over.
    expect(await countLoops()).toBe(before);
    expect(await countJobs()).toBe(0);

    setClock(NOON.getTime() + 10 * MINUTE);
    expect(await answerOf(ask(create(), ada, 'custom_prompt'))).toBe('started');
    // Now the second one is the oldest that counts.
    await endLoopOf(ada.id);
    expect((await create().limits(ada.id)).tryAgainAt).toBe('2026-12-30T12:13:00.000Z');
  });

  it('gives the last attempt to one of several requests at once', async () => {
    await addPasts(9);
    // One that starts and is over at once, so that an open loop does not stop the others.
    const cancelAtOnce = async () => {
      const service = create();
      const { id } = await ask(service, ada, 'slow_zoom');
      await service.cancel(ada.id, id);
    };

    const answers = await answersOf(Array.from({ length: 6 }, cancelAtOnce));

    expect(startedIn(answers)).toBe(1);
    expect(await countLoops()).toBe(10);
  });

  it('says how long to wait, and nothing about the day', () => {
    expect(tooManyAttempts(1)).toMatch(/ 1 minute\.$/);
    expect(tooManyAttempts(7)).toMatch(/ 7 minutes\.$/);
    expect(tooManyAttempts(7)).not.toMatch(/today|daily/i);
  });
});

describe('the budget of a day', () => {
  it.each([
    [0.6, 2],
    [0.54, 2],
    [0.53, 1],
    [0.27, 1],
    [0.26, 0],
  ])('of $%d is enough for %d of five users at once', async (budgetUsd, count) => {
    const service = createAnimations(world.db, { budgetUsd });
    const makers = await Promise.all(Array.from({ length: 5 }, () => world.addMaker()));

    const answers = await answersOf(makers.map((maker) => ask(service, maker, 'custom_prompt')));

    expect(startedIn(answers)).toBe(count);
    expect(answers.filter((answer) => answer !== 'started')).toEqual(
      Array.from({ length: 5 - count }, () => [429, BUDGET_USED_UP]),
    );
    expect(await countLoops()).toBe(count);
  });

  // With $0.27 for the new loop, at most $0.23 may be spent.
  it.each<[string, Partial<NewAnimation>, boolean]>([
    ['a bill below the reserved price', { reservedCostUsd: 0.27, billedCostUsd: 0.23 }, true],
    ['a bill that is a little too high', { reservedCostUsd: 0.27, billedCostUsd: 0.230001 }, false],
    ['no bill yet', { reservedCostUsd: 0.27 }, false],
    ['a failed loop with a bill', { ...failed, reservedCostUsd: 0.1, billedCostUsd: 0.24 }, false],
    ['a failed loop that was free', { ...failed, reservedCostUsd: 0.27, billedCostUsd: 0 }, true],
    ['a failed loop without a bill', { ...failed, reservedCostUsd: 0.27 }, false],
    ['a loop canceled after its start', { ...canceled, reservedCostUsd: 0.27 }, false],
    ['a loop canceled in the queue', { ...canceledInQueue, reservedCostUsd: 0 }, true],
  ])('counts %s', async (_name, change, isEnough) => {
    await addPast(await world.addUser(), change);
    const service = createAnimations(world.db, { budgetUsd: 0.5 });

    expect((await service.limits(ada.id)).falStyles).toBe(
      isEnough ? 'available' : 'budget_used_up',
    );
    expect(await answerOf(ask(service, ada, 'water_and_sky'))).toEqual(
      isEnough ? 'started' : [429, BUDGET_USED_UP],
    );
  });

  it('is counted under a lock that only the styles of fal wait for', async () => {
    const service = createAnimations(world.db, { budgetUsd: 0.5 });
    const limits = new MotionLimits({
      ANIMATION_DAILY_BUDGET_USD: 0.5,
      ANIMATION_FAL_ENABLED: true,
      ANIMATION_DAILY_LOOPS_PER_USER: 3,
      ANIMATION_ATTEMPTS_PER_10_MINUTES: 10,
    });
    const [grace, alan] = [await world.addMaker(), await world.addMaker()];
    let answer: unknown;
    let waiting: Promise<void> | undefined;

    await world.db.transaction(async (tx) => {
      await limits.lockBudget(tx);
      waiting = answerOf(ask(service, ada, 'custom_prompt')).then((value) => void (answer = value));
      await world.waitForBlocked('advisory');
      expect(await answerOf(ask(service, grace, 'slow_zoom'))).toBe('started');
      expect(answer).toBeUndefined();
      // The price of the request before, stored while the other one waits.
      await service.create(tx, {
        userId: alan.id,
        sourceImage: alan.image,
        preset: 'subtle_motion',
        prompt: null,
        createdAt: new Date(),
      });
    });
    await waiting;

    expect(answer).toEqual([429, BUDGET_USED_UP]);
  });
});

describe('midnight UTC', () => {
  const MIDNIGHT = Date.parse('2026-12-31T00:00:00.000Z');

  it('gives everybody new loops and the app a new budget', async () => {
    const service = createAnimations(world.db, { budgetUsd: 0.3, loopsPerDay: 1 });
    setClock(MIDNIGHT - MINUTE);
    const grace = await world.addMaker();
    await ask(service, grace, 'custom_prompt');
    const alan = await world.addMaker();
    await addPast(alan.id);
    expect(await answerOf(ask(service, alan, 'parallax'))).toEqual([429, NO_LOOPS_LEFT]);
    // Billed on the next day, but it was made on this one.
    setClock(MIDNIGHT - 1);
    expect(await answerOf(ask(service, ada, 'custom_prompt'))).toEqual([429, BUDGET_USED_UP]);
    await addPast(ada.id);
    expect(await answerOf(ask(service, ada, 'slow_zoom'))).toEqual([429, NO_LOOPS_LEFT]);
    expect(await answerOf(ask(service, alan, 'parallax'))).toEqual([429, NO_LOOPS_LEFT]);
    expect(await service.limits(ada.id)).toEqual({
      isAvailable: true,
      falStyles: 'budget_used_up',
      hasConsent: true,
      loopsPerDay: 1,
      loopsLeft: 0,
      resetsAt: '2026-12-31T00:00:00.000Z',
      tryAgainAt: null,
    });

    setClock(MIDNIGHT);
    await endLoopOf(grace.id);
    await world.db
      .update(animation)
      .set({ billedCostUsd: 0.25 })
      .where(eq(animation.userId, grace.id));

    expect(await service.limits(ada.id)).toMatchObject({
      falStyles: 'available',
      loopsLeft: 1,
      resetsAt: '2027-01-01T00:00:00.000Z',
    });
    expect(await answerOf(ask(service, ada, 'custom_prompt'))).toBe('started');
    expect(await answerOf(ask(service, alan, 'parallax'))).toBe('started');
  });
});

describe('a finished loop that nobody shares', () => {
  it('stops the next one for 24 hours, and not longer', async () => {
    const service = createAnimations(world.db);
    const id = await addPast(ada.id, { closedAt: null, closedReason: null });

    setClock(NOON.getTime() + DAY - 1);
    expect(await answerOf(ask(service, ada, 'slow_zoom'))).toEqual([409, ONE_AT_A_TIME]);

    setClock(NOON.getTime() + DAY);
    expect(await answerOf(ask(service, ada, 'slow_zoom'))).toBe('started');
    expect(await world.loop(id)).toMatchObject({
      closedReason: 'expired',
      closedAt: new Date(NOON.getTime() + DAY),
    });
  });
});

describe('the stored consent', () => {
  const FAL_STYLES = ['subtle_motion', 'water_and_sky', 'custom_prompt'] as const;
  const { version } = MOTION_CONSENT;
  const consentsOf = (userId: string) =>
    world.db
      .select({ version: motionConsent.version, agreedAt: motionConsent.agreedAt })
      .from(motionConsent)
      .where(eq(motionConsent.userId, userId))
      .orderBy(asc(motionConsent.version));

  it('keeps its date and its version when the user makes loops later', async () => {
    const service = createAnimations(world.db);
    const maker = await world.addMaker({ hasAgreed: false });
    await service.consent(maker.id, version);
    const first = [{ version, agreedAt: NOON }];
    expect(await consentsOf(maker.id)).toEqual(first);

    for (const after of [0, MINUTE, DAY]) {
      setClock(NOON.getTime() + after);
      expect(await answerOf(ask(service, maker, 'custom_prompt'))).toBe('started');
      await endLoopOf(maker.id);
      expect(await consentsOf(maker.id)).toEqual(first);
    }
  });

  it('is needed again after the text has changed, and only for the styles of fal', async () => {
    // Before the change, with a loop that was made.
    await ask(createAnimations(world.db), ada, 'custom_prompt');
    await endLoopOf(ada.id);
    const changed = createAnimations(world.db, { consentVersion: NEXT_VERSION, loopsPerDay: 10 });
    const later = new Date(NOON.getTime() + MINUTE);
    setClock(later);

    for (const preset of FAL_STYLES) {
      expect(await answerOf(ask(changed, ada, preset))).toEqual([428, NO_CONSENT]);
    }
    for (const preset of ['slow_zoom', 'parallax'] as const) {
      expect(await answerOf(ask(changed, ada, preset))).toBe('started');
      await endLoopOf(ada.id);
    }
    expect(await answerOf(changed.consent(ada.id, version))).toEqual([409, OLD_CONSENT]);
    expect(await answerOf(ask(changed, ada, 'custom_prompt'))).toEqual([428, NO_CONSENT]);

    await changed.consent(ada.id, NEXT_VERSION);

    for (const preset of FAL_STYLES) {
      expect(await answerOf(ask(changed, ada, preset))).toBe('started');
      await endLoopOf(ada.id);
    }
    expect(await consentsOf(ada.id)).toEqual([
      { version, agreedAt: NOON },
      { version: NEXT_VERSION, agreedAt: later },
    ]);
  });
});

describe('taking the consent back', () => {
  it('stops the styles of fal, for this user only, and not the free ones', async () => {
    const service = createAnimations(world.db);
    const grace = await world.addMaker();

    expect(await service.withdrawConsent(ada.id)).toEqual({ hasConsent: false });
    expect(await service.withdrawConsent(ada.id)).toEqual({ hasConsent: false });

    for (const preset of ['subtle_motion', 'water_and_sky', 'custom_prompt'] as const) {
      expect(await answerOf(ask(service, ada, preset))).toEqual([428, NO_CONSENT]);
    }
    expect(await countJobs()).toBe(0);
    expect(await answerOf(ask(service, ada, 'slow_zoom'))).toBe('started');
    expect(await answerOf(ask(service, grace, 'custom_prompt'))).toBe('started');

    await endLoopOf(ada.id);
    await service.consent(ada.id, MOTION_CONSENT.version);
    expect(await answerOf(ask(service, ada, 'custom_prompt'))).toBe('started');
  });

  it('waits for a request that has begun, and no later one goes by the old consent', async () => {
    const service = createAnimations(world.db);
    const limits = new MotionLimits({
      ANIMATION_DAILY_BUDGET_USD: 1000,
      ANIMATION_FAL_ENABLED: true,
      ANIMATION_DAILY_LOOPS_PER_USER: 3,
      ANIMATION_ATTEMPTS_PER_10_MINUTES: 10,
    });
    let withdrawn = false;
    let waiting: Promise<void> | undefined;

    await world.db.transaction(async (tx) => {
      await limits.lockUser(tx, ada.id); // where every request begins
      waiting = service.withdrawConsent(ada.id).then(() => void (withdrawn = true));
      await world.waitForBlocked();
      expect(withdrawn).toBe(false);
    });
    await waiting;

    expect(await answerOf(ask(service, ada, 'custom_prompt'))).toEqual([428, NO_CONSENT]);
  });
});

describe('limits', () => {
  it('says what is switched off, and whether the user has agreed', async () => {
    const stranger = await world.addMaker({ hasAgreed: false });
    const off = createAnimations(world.db, { isFalEnabled: false, budgetUsd: 0 });

    expect(await off.limits(stranger.id)).toMatchObject({
      isAvailable: false,
      falStyles: 'switched_off',
      hasConsent: false,
      loopsLeft: 3,
    });
    const changed = createAnimations(world.db, { consentVersion: NEXT_VERSION });
    expect(await changed.limits(ada.id)).toMatchObject({ isAvailable: true, hasConsent: false });
  });
});
