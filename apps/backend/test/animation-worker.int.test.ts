import { setTimeout as delay } from 'node:timers/promises';

import { Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { sql } from 'drizzle-orm';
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

import { LoopMedia } from '../src/animations/media/loop-media.js';
import { AnimationProviders } from '../src/animations/providers/animation-providers.js';
import {
  MOCK_SLOW_MS,
  MockAnimationProvider,
} from '../src/animations/providers/mock-animation.provider.js';
import { FfmpegError } from '../src/animations/providers/run-ffmpeg.js';
import { AnimationQueue, createBoss, LOOPS } from '../src/animations/queue/animation-queue.js';
import { MockSafetyCheck } from '../src/animations/safety/mock-safety-check.js';
import { AnimationWorker } from '../src/animations/worker/animation-worker.js';
import { LoopRunner } from '../src/animations/worker/loop-runner.js';
import { LoopStore } from '../src/animations/worker/loop-store.js';
import { createPool } from '../src/database/database.pool.js';
import { DATABASE_POOL } from '../src/database/database.tokens.js';
import { animation } from '../src/database/schema.js';
import { STORAGE_PROVIDER } from '../src/storage/storage.provider.js';
import { WorkerModule } from '../src/worker.module.js';
import { createAnimations } from './support/animations.js';
import { LoopWorld, PHOTO, SECRET } from './support/loops.js';
import { plain } from './support/plain.js';

// Loops through the real queue: from `create` to their end. A database of its own, because a worker
// takes every job it finds.

const WAIT = { timeout: 20_000, interval: 50 };
const TIMEOUT_MS = 30_000;
type Runner = Pick<LoopRunner, 'run' | 'giveUp'>;

let world: LoopWorld;
let providers: AnimationProviders;
/** The provider of every worker here. Its clock can jump, so that nobody waits for `test:slow`. */
let mock: MockAnimationProvider;
let jump: number;
let workers: AnimationWorker[];
let logs: MockInstance[];

beforeAll(async () => {
  world = await LoopWorld.create();
});

beforeEach(() => {
  workers = [];
  jump = 0;
  mock = new MockAnimationProvider(() => Date.now() + jump);
  providers = new AnimationProviders(
    { ANIMATION_PROVIDER: 'mock', ANIMATION_FAL_MODEL: 'h3-max-turbo' },
    () => Promise.reject(new Error('no request may be sent')),
  );
  logs = (['log', 'warn', 'error'] as const).map((level) =>
    vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined),
  );
});

afterEach(async () => {
  await Promise.all(workers.map((worker) => worker.onModuleDestroy()));
  expectPrivate(await allJobs());
  await world.db.execute(sql`delete from pgboss.job`);
  await world.clear();
  await world.savePhoto();
  vi.restoreAllMocks();
});

afterAll(() => world.close());

/** Neither the log nor the tables of pg-boss may hold anything of the user. */
function expectPrivate(jobs: unknown[]): void {
  const text = JSON.stringify([jobs, logs.map((log) => log.mock.calls)]);
  for (const secret of [SECRET, 'Failing row', 'params']) expect(text).not.toContain(secret);
  expect(JSON.stringify(jobs)).not.toContain(PHOTO);
}

const allJobs = async () =>
  (await world.db.execute(sql`select * from pgboss.job order by created_on`)).rows;
async function jobOf(id: string) {
  const { rows } = await world.db.execute(sql`select * from pgboss.job where id = ${id}`);
  return rows[0];
}

const createRunner = () =>
  new LoopRunner({
    store: new LoopStore(world.db),
    files: world.createFiles(),
    storage: world.storage,
    providers: { get: () => mock },
    safetyCheck: new MockSafetyCheck(),
    timeLimitMs: 60_000,
  });

/** One worker process. It looks for dead ones every second, not every 15. */
async function startWorker(runner: Runner = createRunner()): Promise<AnimationWorker> {
  const worker = new AnimationWorker(world.db, runner, {
    superviseIntervalSeconds: 1,
    monitorIntervalSeconds: 1,
  });
  workers.push(worker);
  await worker.onApplicationBootstrap();
  return worker;
}

/** A new user's loop, with its job. */
async function createLoop(word = ''): Promise<string> {
  const service = createAnimations(world.db, { providers });
  const userId = await world.addUser();
  const id = await world.db.transaction((tx) =>
    service.create(tx, {
      userId,
      sourceImage: PHOTO,
      preset: 'custom_prompt',
      prompt: `${SECRET} ${word}`,
      createdAt: new Date(),
    }),
  );
  if (id === undefined) throw new Error('no loop was created');
  return id;
}

/** Without the pauses between two tries. */
const retryAtOnce = (id: string, retryLimit = 5) =>
  world.db.execute(
    sql`update pgboss.job set retry_delay = 0, retry_backoff = false, retry_limit = ${retryLimit} where id = ${id}`,
  );

const waitForStatus = (id: string, status: string) =>
  vi.waitFor(async () => expect(await world.loop(id)).toMatchObject({ status }), WAIT);

describe('the worker', { timeout: TIMEOUT_MS }, () => {
  it('makes a loop from its job to its files, and stops with its module', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [WorkerModule] })
      .overrideProvider(DATABASE_POOL)
      .useFactory({ factory: () => createPool(plain(world.url), new Logger('TestPool')) })
      .overrideProvider(STORAGE_PROVIDER)
      .useValue(world.storage)
      .overrideProvider(LoopMedia)
      .useValue(world.media)
      .compile();
    await moduleRef.init();
    try {
      const id = await createLoop();

      await waitForStatus(id, 'succeeded');

      expect(await world.files()).toHaveLength(3);
      await vi.waitFor(
        async () => expect(await jobOf(id)).toMatchObject({ state: 'completed' }),
        WAIT,
      );
    } finally {
      await moduleRef.close();
    }
  });

  it('takes over the loop of a worker that died', async () => {
    const id = await createLoop('test:slow');
    await retryAtOnce(id);
    // The dead worker had sent the request, and stored its answer.
    const [job] = await createBoss(world.db).fetch(LOOPS);
    expect(job?.id).toBe(id);
    const { id: providerJobId } = await mock.submit({
      image: Buffer.alloc(0),
      preset: 'custom_prompt',
      prompt: 'test:slow',
      model: null,
    });
    await world.db
      .update(animation)
      .set({ status: 'processing', startedAt: new Date(), providerJobId });
    await world.db.execute(
      sql`update pgboss.job set heartbeat_on = now() - interval '31 seconds' where id = ${id}`,
    );

    jump = MOCK_SLOW_MS;
    await startWorker();

    await waitForStatus(id, 'succeeded');
    expect(await world.loop(id)).toMatchObject({ providerJobId });
    expect(await jobOf(id)).toMatchObject({ retry_count: 1 });
  });

  it('gives up when the retries run out, and nothing was paid', async () => {
    const id = await createLoop();
    await retryAtOnce(id, 2);
    await world.storage.delete(PHOTO);

    await startWorker();

    await waitForStatus(id, 'failed');
    expect(await world.loop(id)).toMatchObject({ error: 'gave_up', reservedCostUsd: 0 });
    expect(await jobOf(id)).toMatchObject({ state: 'failed', retry_count: 2 });
  });

  it('makes one loop of ffmpeg at a time, and others beside it', async () => {
    const queue = new AnimationQueue();
    const add = async (provider: string) => {
      const id = await world.addLoop({ provider });
      await world.db.transaction((tx) => queue.add(tx, { id, provider }));
      return id;
    };
    const [one, two, other] = [await add('ffmpeg'), await add('ffmpeg'), await add('mock')];
    const events: string[] = [];
    let finish = () => {};
    const isOtherDone = new Promise<void>((resolve) => (finish = resolve));

    await startWorker({
      run: async (id) => {
        events.push(`start ${id}`);
        // The first one takes until the loop of the mock is done, and a bit longer.
        if (id === other) finish();
        else await isOtherDone.then(() => delay(500));
        events.push(`end ${id}`);
      },
      giveUp: () => Promise.reject(new Error('nothing may fail')),
    });
    await vi.waitFor(() => expect(events).toHaveLength(6), WAIT);

    const ofFfmpeg = events.filter((event) => !event.endsWith(other));
    const [first = '', second = ''] = ofFfmpeg[0]?.endsWith(one) ? [one, two] : [two, one];
    expect(ofFfmpeg).toEqual([
      `start ${first}`,
      `end ${first}`,
      `start ${second}`,
      `end ${second}`,
    ]);
    expect(events.indexOf(`end ${other}`)).toBeLessThan(events.indexOf(`end ${first}`));
  });

  it('puts its loops back when it stops, takes no new one, and the next worker goes on', async () => {
    const running = await Promise.all(Array.from({ length: 5 }, () => createLoop('test:slow')));
    for (const id of running) await retryAtOnce(id);
    const first = await startWorker();
    for (const id of running) {
      await vi.waitFor(
        async () => expect((await world.loop(id)).providerJobId).not.toBeNull(),
        WAIT,
      );
    }
    const waiting = await createLoop();

    const startedAt = Date.now();
    await first.onModuleDestroy();

    expect(Date.now() - startedAt).toBeLessThan(5_000);
    expect(await jobOf(waiting)).toMatchObject({ state: 'created' });
    const jobs = new Map<string, string | null>();
    for (const id of running) {
      expect(await jobOf(id)).toMatchObject({ state: 'retry', output: { message: 'stopped' } });
      const { status, providerJobId } = await world.loop(id);
      expect(status).toBe('processing');
      jobs.set(id, providerJobId);
    }

    jump = MOCK_SLOW_MS;
    await startWorker();

    for (const [id, providerJobId] of jobs) {
      await waitForStatus(id, 'succeeded');
      expect(await world.loop(id)).toMatchObject({ providerJobId });
    }
    await waitForStatus(waiting, 'succeeded');
  });

  it('waits for a request on its way when it stops, and keeps its job meanwhile', async () => {
    // Longer than the 10 seconds that pg-boss got at first, and than the heartbeat of this job.
    const SUBMIT_MS = 11_000;
    const submit = mock.submit.bind(mock);
    const sent = vi.spyOn(mock, 'submit').mockImplementation(async (request) => {
      await delay(SUBMIT_MS);
      return submit(request);
    });
    const id = await createLoop();
    await retryAtOnce(id);
    await world.db.execute(sql`update pgboss.job set heartbeat_seconds = 4 where id = ${id}`);
    const first = await startWorker();
    await vi.waitFor(() => expect(sent).toHaveBeenCalled(), WAIT);

    // The other worker looks for dead ones all the time.
    await startWorker();
    await first.onModuleDestroy();

    const { status, providerJobId } = await world.loop(id);
    expect(status).not.toBe('failed');
    expect(providerJobId).not.toBeNull();
    await waitForStatus(id, 'succeeded');
    expect(await world.loop(id)).toMatchObject({ providerJobId });
    expect(sent).toHaveBeenCalledTimes(1);
  });

  it('tells the queue only the code when ffmpeg fails, and tries again', async () => {
    const id = await createLoop();
    await retryAtOnce(id);
    const run = vi
      .fn<Runner['run']>()
      .mockRejectedValueOnce(new FfmpegError('ffmpeg_timeout', 'what ffmpeg wrote'))
      .mockImplementation(async () => {
        expect(await jobOf(id)).toMatchObject({ output: { message: 'ffmpeg_timeout' } });
      });

    await startWorker({ run, giveUp: () => Promise.reject(new Error('nothing may fail')) });

    await vi.waitFor(
      async () => expect(await jobOf(id)).toMatchObject({ state: 'completed', retry_count: 1 }),
      WAIT,
    );
    expect(JSON.stringify(await allJobs())).not.toContain('what ffmpeg wrote');
  });

  it('keeps the parameters and the row of a failed query out of the log and the queue', async () => {
    const id = await createLoop();
    await retryAtOnce(id, 0);
    const [value, check] = [vi.fn(), vi.fn()];
    // Fails with the prompt in its message, and then with the whole row in its detail.
    const insert = (change: object) =>
      world.db.insert(animation).values({
        userId: 'nobody',
        sourceImage: PHOTO,
        preset: 'custom_prompt',
        prompt: SECRET,
        provider: 'mock',
        reservedCostUsd: 0,
        ...change,
      });

    await startWorker({
      run: async () => {
        value();
        await insert({ id: 'no-uuid' });
      },
      giveUp: async () => {
        check();
        await insert({ preset: 'slow_zoom' });
      },
    });

    await vi.waitFor(() => expect(check).toHaveBeenCalled(), WAIT);
    await vi.waitFor(async () => {
      const outputs = (await allJobs()).map(({ output }) => output as { message?: string } | null);
      expect(outputs.map((output) => output?.message)).toEqual([
        'internal_error',
        'internal_error',
      ]);
    }, WAIT);
    expect(value).toHaveBeenCalledTimes(1);
    const text = JSON.stringify(logs.map((log) => log.mock.calls));
    expect(text).toContain('Failed query: 22P02');
    expect(text).toContain('Failed query: 23514 (animation_prompt_matches_preset)');
  });
});
