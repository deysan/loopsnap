import { ConflictException } from '@nestjs/common';
import { MOTION_CONSENT } from '@repo/trpc/schemas';
import { asc, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { MotionConsents } from '../src/animations/motion-consent.js';
import { motionConsent } from '../src/database/schema.js';
import { LoopWorld } from './support/loops.js';

const START = new Date('2026-12-30T10:00:00.000Z');
const LATER = new Date('2026-12-31T10:00:00.000Z');
const { version } = MOTION_CONSENT;

let world: LoopWorld;
let ada: string;

const setClock = (now: Date) => vi.useFakeTimers({ toFake: ['Date'], now });
const stored = () =>
  world.db
    .select({ version: motionConsent.version, agreedAt: motionConsent.agreedAt })
    .from(motionConsent)
    .where(eq(motionConsent.userId, ada))
    .orderBy(asc(motionConsent.version));

beforeAll(async () => {
  world = await LoopWorld.create();
});

beforeEach(async () => {
  setClock(START);
  ada = await world.addUser();
});

afterEach(async () => {
  vi.useRealTimers();
  await world.clear();
});

afterAll(() => world.close());

describe('MotionConsents', () => {
  it('keeps the first date when the user agrees twice', async () => {
    const consents = new MotionConsents(world.db);
    expect(await consents.isGiven(world.db, ada)).toBe(false);

    expect(await consents.give(ada, version)).toEqual({ version });
    setClock(LATER);
    expect(await consents.give(ada, version)).toEqual({ version });

    expect(await stored()).toEqual([{ version, agreedAt: START }]);
    expect(await consents.isGiven(world.db, ada)).toBe(true);
    expect(await consents.isGiven(world.db, await world.addUser())).toBe(false);
  });

  it.each([version + 1, 999])('refuses the unknown version %d', async (unknown) => {
    await expect(new MotionConsents(world.db).give(ada, unknown)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(await stored()).toEqual([]);
  });

  it('asks a user again who agreed before OpenAI was named (AB.37)', async () => {
    await world.db.insert(motionConsent).values({ userId: ada, version: 1, agreedAt: START });
    const consents = new MotionConsents(world.db);

    expect(await consents.isGiven(world.db, ada)).toBe(false);
    await expect(consents.give(ada, 1)).rejects.toBeInstanceOf(ConflictException);
  });

  it('forgets every version when the consent is taken back, for this user only', async () => {
    const consents = new MotionConsents(world.db);
    const grace = await world.addUser();
    await world.db.insert(motionConsent).values({ userId: ada, version: 1, agreedAt: START });
    await consents.give(ada, version);
    await consents.give(grace, version);

    await world.db.transaction((tx) => consents.withdraw(tx, ada));

    expect(await stored()).toEqual([]);
    expect(await consents.isGiven(world.db, grace)).toBe(true);
    setClock(LATER);
    await consents.give(ada, version);
    expect(await stored()).toEqual([{ version, agreedAt: LATER }]);
  });

  it('asks again when the companies change', async () => {
    await new MotionConsents(world.db).give(ada, version);
    const changed = new MotionConsents(world.db, version + 1);
    setClock(LATER);

    expect(await changed.isGiven(world.db, ada)).toBe(false);
    await expect(changed.give(ada, version)).rejects.toBeInstanceOf(ConflictException);
    expect(await changed.isGiven(world.db, ada)).toBe(false);

    await changed.give(ada, version + 1);
    expect(await changed.isGiven(world.db, ada)).toBe(true);
    expect(await stored()).toEqual([
      { version, agreedAt: START },
      { version: version + 1, agreedAt: LATER },
    ]);
  });
});
