import { randomUUID } from 'node:crypto';

import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';

import type { AnimationsService, NewLoop } from '../src/animations/animations.service.js';
import { MOCK_FAIL_MODEL } from '../src/animations/providers/mock-animation.provider.js';
import { QUEUES } from '../src/animations/queue/animation-queue.js';
import type { Database } from '../src/database/database.tokens.js';
import * as schema from '../src/database/schema.js';
import { animation, user } from '../src/database/schema.js';
import { createAnimations, realProviders } from './support/animations.js';

// Storing a loop together with its job, in the shared database: no worker runs there.

let pool: Pool;
let db: Database;
let ada: string;
let service: AnimationsService;

const loop = (change: Partial<NewLoop> = {}): NewLoop => ({
  userId: ada,
  sourceImage: 'photo.webp',
  preset: 'custom_prompt',
  prompt: 'my secret garden',
  createdAt: new Date(),
  ...change,
});
const create = (input: NewLoop = loop(), creator = service) =>
  db.transaction((tx) => creator.create(tx, input));

const loops = () =>
  db
    .select()
    .from(animation)
    .where(sql`${animation.userId} = ${ada}`);
async function jobOf(id: string | undefined) {
  const { rows } = await db.execute(sql`select * from pgboss.job where id = ${id}`);
  return rows[0];
}

beforeAll(() => {
  pool = new Pool({ connectionString: inject('databaseUrl') });
  db = drizzle(pool, { schema });
  service = createAnimations(db);
});

beforeEach(async () => {
  ada = randomUUID();
  await db.insert(user).values({ id: ada, name: 'Ada', email: `ada+${ada}@example.com` });
});

afterEach(async () => {
  await db.execute(
    sql`delete from pgboss.job where id in (select id from animation where user_id = ${ada})`,
  );
  await db.delete(user).where(sql`${user.id} = ${ada}`);
});

afterAll(() => pool.end());

describe('AnimationsService.create', () => {
  it('stores the loop and its job, which holds only the id', async () => {
    const id = await create();

    expect(await loops()).toMatchObject([
      {
        id,
        status: 'queued',
        preset: 'custom_prompt',
        prompt: 'my secret garden',
        provider: 'mock',
        model: null,
        reservedCostUsd: 0.27,
        billedCostUsd: null,
        startedAt: null,
      },
    ]);
    const job = await jobOf(id);
    expect(job).toMatchObject({ id, name: 'animation', state: 'created' });
    expect(job?.data).toEqual({ animationId: id });
    expect(JSON.stringify(job)).not.toMatch(/secret|photo/);
  });

  it('gives the job the options of its queue, also when no worker has ever run', async () => {
    const options = QUEUES.animation;

    expect(await jobOf(await create())).toMatchObject({
      retry_limit: options.retryLimit,
      retry_delay: options.retryDelay,
      retry_backoff: true,
      retry_delay_max: options.retryDelayMax,
      expire_seconds: options.expireInSeconds,
      heartbeat_seconds: options.heartbeatSeconds,
      dead_letter: options.deadLetter,
    });
  });

  it('stores neither when the transaction is rolled back', async () => {
    let id: string | undefined;
    const failing = db.transaction(async (tx) => {
      id = await service.create(tx, loop());
      throw new Error('too late');
    });
    await expect(failing).rejects.toThrow('too late');

    expect(id).toBeDefined();
    expect(await loops()).toEqual([]);
    expect(await jobOf(id)).toBeUndefined();
  });

  it('needs no second connection, also in an API that has just started', async () => {
    const onlyOne = new Pool({
      connectionString: inject('databaseUrl'),
      max: 1,
      connectionTimeoutMillis: 1_000,
    });
    try {
      const small = drizzle(onlyOne, { schema });
      const fresh = createAnimations(small);

      const id = await small.transaction((tx) => fresh.create(tx, loop()));

      expect(await jobOf(id)).toMatchObject({ id, state: 'created' });
    } finally {
      await onlyOne.end();
    }
  });

  it('refuses a second open loop, also when both arrive at once', async () => {
    const ids = await Promise.all([create(), create(), create()]);

    const [created, ...others] = ids.filter((id) => id !== undefined);
    expect(others).toEqual([]);
    expect(await loops()).toMatchObject([{ id: created }]);

    await db
      .update(animation)
      .set({ status: 'canceled', finishedAt: new Date() })
      .where(sql`${animation.id} = ${created}`);
    expect(await create()).toBeDefined();
  });

  it.each([
    ['fal', 'water_and_sky', 'animation', 'h3-max-turbo', 0.16],
    ['ffmpeg', 'parallax', 'animation-ffmpeg', null, 0],
  ] as const)(
    'puts a loop of %s into its queue, with its price',
    async (provider, preset, name, model, reservedCostUsd) => {
      const creator = createAnimations(db, { providers: realProviders() });

      const id = await create(loop({ preset, prompt: null }), creator);

      expect(await loops()).toMatchObject([{ id, provider, model, reservedCostUsd }]);
      expect(await jobOf(id)).toMatchObject({ name });
    },
  );

  describe('with test:fail-once in the prompt', () => {
    const prompt = 'Wind test:fail-once';
    const createAndEnd = async (input: NewLoop, creator = service) => {
      const id = await create(input, creator);
      const [stored] = await db
        .update(animation)
        .set({ status: 'canceled', finishedAt: new Date() })
        .where(sql`${animation.id} = ${id}`)
        .returning();
      return stored?.model;
    };

    it('lets only the first loop of the user with this prompt fail', async () => {
      const other = 'Rain test:fail-once';
      const grace = randomUUID();
      await db.insert(user).values({ id: grace, name: 'Grace', email: `${grace}@example.com` });

      expect(await createAndEnd(loop({ prompt }))).toBe(MOCK_FAIL_MODEL);
      expect(await createAndEnd(loop({ prompt }))).toBeNull();
      expect(await createAndEnd(loop({ prompt }))).toBeNull();
      expect(await createAndEnd(loop({ prompt: other }))).toBe(MOCK_FAIL_MODEL);
      expect(await createAndEnd(loop({ prompt, userId: grace }))).toBe(MOCK_FAIL_MODEL);

      await db.execute(
        sql`delete from pgboss.job where id in (select id from animation where user_id = ${grace})`,
      );
      await db.delete(user).where(sql`${user.id} = ${grace}`);
    });

    it('means nothing to the real providers', async () => {
      const creator = createAnimations(db, { providers: realProviders() });

      expect(await createAndEnd(loop({ prompt }), creator)).toBe('h3-max-turbo');
    });
  });
});
