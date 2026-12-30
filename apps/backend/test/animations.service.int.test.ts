import { randomUUID } from 'node:crypto';

import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, inject, it } from 'vitest';

import { AnimationsService, type NewLoop } from '../src/animations/animations.service.js';
import { AnimationProviders } from '../src/animations/providers/animation-providers.js';
import { AnimationQueue, QUEUES } from '../src/animations/queue/animation-queue.js';
import type { Database } from '../src/database/database.tokens.js';
import * as schema from '../src/database/schema.js';
import { animation, user } from '../src/database/schema.js';

// Storing a loop together with its job, in the shared database: no worker runs there.

const noFetch: typeof fetch = () => Promise.reject(new Error('no request may be sent'));
const mock = new AnimationProviders(
  { ANIMATION_PROVIDER: 'mock', ANIMATION_FAL_MODEL: 'h3-max-turbo' },
  noFetch,
);
const real = new AnimationProviders(
  {
    ANIMATION_PROVIDER: 'real',
    ANIMATION_FAL_MODEL: 'h3-max-turbo',
    FAL_KEY: 'test-key-id:0123456789abcdef',
  },
  noFetch,
);

let pool: Pool;
let db: Database;
let ada: string;
let service: AnimationsService;

const loop = (change: Partial<NewLoop> = {}): NewLoop => ({
  userId: ada,
  sourceImage: 'photo.webp',
  preset: 'custom_prompt',
  prompt: 'my secret garden',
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
  service = new AnimationsService(mock, new AnimationQueue());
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
      const fresh = new AnimationsService(mock, new AnimationQueue());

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
      const creator = new AnimationsService(real, new AnimationQueue());

      const id = await create(loop({ preset, prompt: null }), creator);

      expect(await loops()).toMatchObject([{ id, provider, model, reservedCostUsd }]);
      expect(await jobOf(id)).toMatchObject({ name });
    },
  );
});
