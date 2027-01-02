import { readdir } from 'node:fs/promises';
import type { ServerResponse } from 'node:http';
import { inspect } from 'node:util';

import { Logger } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import sharp from 'sharp';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  onTestFinished,
  vi,
} from 'vitest';

import type { NewAnimation } from '../src/animations/animations.schema.js';
import {
  ClipRefusedError,
  LoopMedia,
  type RefusedReason,
} from '../src/animations/media/loop-media.js';
import {
  type AnimationProvider,
  AnimationProviderError,
  isMp4,
} from '../src/animations/providers/animation.provider.js';
import {
  CANCEL_TIMEOUT_MS,
  FalAnimationProvider,
} from '../src/animations/providers/fal-animation.provider.js';
import { FfmpegAnimationProvider } from '../src/animations/providers/ffmpeg-animation.provider.js';
import { MOCK_CLIP } from '../src/animations/providers/mock-clip.js';
import {
  MOCK_BILL_USD,
  MockAnimationProvider,
} from '../src/animations/providers/mock-animation.provider.js';
import { cut, FakeFal, FILE_URL, json } from '../src/animations/providers/testing/fake-fal.js';
import { FfmpegError } from '../src/animations/providers/run-ffmpeg.js';
import { MockSafetyCheck } from '../src/animations/safety/mock-safety-check.js';
import {
  LATE_CANCEL_MS,
  LoopRunner,
  type LoopRunnerParts,
} from '../src/animations/worker/loop-runner.js';
import { LoopStore } from '../src/animations/worker/loop-store.js';
import { user } from '../src/database/schema.js';
import { containerRunner, pullFfmpeg } from './support/ffmpeg-container.js';
import { LoopWorld, SECRET } from './support/loops.js';

// Every rule of the worker for one loop, with a real database and real files, and without a queue.
// A crash is a run that never gets its answer, while a second runner gets the same loop.

const MODEL = 'h3-max-turbo';
const TIME_LIMIT_MS = 60_000;
const START = Date.parse('2026-12-30T10:00:00.000Z');
const FAL = { provider: 'fal', model: MODEL, reservedCostUsd: 0.16 } as const;
/** Easy to find in a log. */
const KEY = 'test-key-id:key-of-fal-0123456789';
const PROCESSING = { status: 'processing', startedAt: new Date(START) } as const;

let world: LoopWorld;
let fal: FakeFal;
let time: number;
let warned: MockInstance<Logger['warn']>;
let errors: MockInstance<Logger['error']>;
/** Every level, also those that nothing uses yet. */
let logs: MockInstance[];
/** The file that "ffmpeg" writes. Real work, so the clock waits for it. */
let writing: Promise<void>;

const never = new AbortController().signal;
/** Moves the clock instead of waiting. On a busy machine it would reach the time limit before the clip. */
const sleep = async (ms: number) => {
  await writing;
  time += ms;
  await new Promise((resolve) => setImmediate(resolve));
};

/** One worker process: it has its own providers. */
function createRunner(
  provider: AnimationProvider = new FalAnimationProvider(KEY, fal.fetch),
  parts: Partial<LoopRunnerParts> = {},
): LoopRunner {
  return new LoopRunner({
    store: new LoopStore(world.db),
    files: world.createFiles(),
    storage: world.storage,
    providers: {
      get: (name) => {
        if (name === provider.name) return provider;
        throw new Error(`No animation provider "${name}"`);
      },
    },
    safetyCheck: new MockSafetyCheck(),
    timeLimitMs: TIME_LIMIT_MS,
    now: () => time,
    sleep,
    ...parts,
  });
}

const createMock = () => new MockAnimationProvider(() => time);
const addFalLoop = (change: Partial<NewAnimation> = {}) => world.addLoop({ ...FAL, ...change });
const bill = (units: string) => ({ 'X-Fal-Billable-Units': units });
const clip = (units?: string) =>
  json(200, { video: { url: FILE_URL } }, units === undefined ? {} : bill(units));

/** The provider keeps the request, and does not answer before the test says so. */
function holdSubmit() {
  const held: ServerResponse[] = [];
  fal.on('submit', (response) => void held.push(response));
  const answerWith = (handler: ReturnType<typeof json>) => {
    const [response] = held;
    if (!response) throw new Error('no request is held');
    handler(response, {} as never);
  };
  return {
    arrived: () => vi.waitFor(() => expect(held).toHaveLength(1)),
    answerWith,
    answer: (id: string) => answerWith(json(200, { request_id: id })),
  };
}

beforeAll(async () => {
  world = await LoopWorld.create();
});

beforeEach(async () => {
  time = START;
  writing = Promise.resolve();
  fal = await FakeFal.start();
  fal.on('result', clip('4.8'));
  fal.on('cancel', json(200, {}));
  warned = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  errors = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  const others = (['log', 'debug', 'verbose', 'fatal'] as const).map((level) =>
    vi.spyOn(Logger.prototype, level).mockImplementation(() => undefined),
  );
  logs = [warned, errors, ...others];
});

/** Everything that was logged, with all that is inside an error. */
const logged = () =>
  inspect(
    logs.map((log) => log.mock.calls),
    { depth: 10, maxArrayLength: null, maxStringLength: null },
  );

afterEach(async () => {
  for (const secret of [SECRET, KEY]) expect(logged()).not.toContain(secret);
  expect(fal.strays).toEqual([]);
  await fal.close();
  await world.clear();
  vi.restoreAllMocks();
});

afterAll(() => world.close());

describe('a loop of fal', () => {
  it('is sent once, and ends with its files and its bill', async () => {
    const id = await addFalLoop();

    await createRunner().run(id, never);

    expect(fal.sent('submit')).toHaveLength(1);
    expect(await world.loop(id)).toMatchObject({
      status: 'succeeded',
      startedAt: new Date(START),
      mp4Key: `${id}.mp4`,
      gifKey: `${id}.gif`,
      posterKey: `${id}.jpg`,
      reservedCostUsd: 0.16,
      billedCostUsd: 0.12,
      error: null,
    });
    expect(await world.files()).toEqual([`${id}.gif`, `${id}.jpg`, `${id}.mp4`]);
    expect(await world.storage.read(`${id}.mp4`)).toEqual(MOCK_CLIP);
    expect(warned).not.toHaveBeenCalled();
  });

  it('does nothing for a loop that is over or gone', async () => {
    const files = { mp4Key: 'a.mp4', gifKey: 'a.gif', posterKey: 'a.jpg' };
    const finishedAt = new Date(START);
    const loops = [
      await addFalLoop({ ...PROCESSING, status: 'succeeded', finishedAt, ...files }),
      await addFalLoop({ status: 'failed', error: 'x', finishedAt }),
      await addFalLoop({ status: 'canceled', finishedAt }),
      '0198a000-0000-7000-8000-000000000000',
    ];

    for (const id of loops) await createRunner().run(id, never);

    expect(fal.requests).toEqual([]);
  });

  describe('is paid for once at most', () => {
    it('after a crash before the claim: the request is sent', async () => {
      const id = await addFalLoop();
      const stopped = AbortSignal.abort(new Error('stopped'));
      await expect(createRunner().run(id, stopped)).rejects.toThrow('stopped');
      expect(await world.loop(id)).toMatchObject({ status: 'queued', startedAt: null });

      await createRunner().run(id, never);

      expect(fal.sent('submit')).toHaveLength(1);
      expect(await world.loop(id)).toMatchObject({ status: 'succeeded' });
    });

    it('after a crash right after the claim: it is not sent, as nobody knows', async () => {
      const id = await addFalLoop(PROCESSING);

      await createRunner().run(id, never);

      expect(fal.requests).toEqual([]);
      expect(await world.loop(id)).toMatchObject({
        status: 'failed',
        error: 'submit_lost',
        reservedCostUsd: 0.16,
        billedCostUsd: null,
      });
    });

    it('after a crash during the request: it is not sent again, and a late job is canceled', async () => {
      const id = await addFalLoop();
      const submit = holdSubmit();
      const first = createRunner().run(id, never);
      await submit.arrived();

      await createRunner().run(id, never);

      const lost = { status: 'failed', error: 'submit_lost', reservedCostUsd: 0.16 };
      expect(await world.loop(id)).toMatchObject({ ...lost, providerJobId: null });

      submit.answer('late-job');
      await first;
      expect(await world.loop(id)).toMatchObject({ ...lost, providerJobId: 'late-job' });
      expect(fal.sent('submit')).toHaveLength(1);
      expect(fal.sent('cancel').map(({ url }) => url)).toEqual([
        expect.stringMatching(/late-job\/cancel$/),
      ]);
    });

    it('after a crash that came after the answer: the next worker goes on with the job', async () => {
      const id = await addFalLoop({ ...PROCESSING, providerJobId: 'stored-job' });

      await createRunner().run(id, never);

      expect(fal.sent('submit')).toEqual([]);
      expect(fal.sent('status')[0]?.url).toContain('/stored-job/');
      expect(await world.loop(id)).toMatchObject({ status: 'succeeded', billedCostUsd: 0.12 });
    });

    it('when two workers get the loop at once', async () => {
      const id = await addFalLoop();

      const runs = await Promise.allSettled([
        createRunner().run(id, never),
        createRunner().run(id, never),
      ]);

      expect(fal.sent('submit')).toHaveLength(1);
      // The slower one either tries again later or had nothing left to do.
      for (const run of runs) {
        if (run.status === 'rejected') {
          expect(run.reason).toMatchObject({ code: 'claimed_by_another' });
        }
      }
    });

    it.each([
      ['the answer is cut', cut, 'no_answer'],
      ['fal has an error', json(500, { detail: SECRET }), 'status_500'],
    ])('when %s', async (_name, handler, error) => {
      fal.on('submit', handler);
      const id = await addFalLoop();

      await createRunner().run(id, never);
      await createRunner().run(id, never);

      expect(fal.sent('submit')).toHaveLength(1);
      expect(await world.loop(id)).toMatchObject({
        status: 'failed',
        error,
        reservedCostUsd: 0.16,
        billedCostUsd: null,
      });
    });

    it('when the adapter has a bug', async () => {
      const provider = new FalAnimationProvider(KEY, fal.fetch);
      const submit = vi.spyOn(provider, 'submit').mockRejectedValue(new TypeError('a bug'));
      const id = await addFalLoop();

      await createRunner(provider).run(id, never);
      await createRunner(provider).run(id, never);

      expect(submit).toHaveBeenCalledTimes(1);
      expect(await world.loop(id)).toMatchObject({ error: 'submit_failed', reservedCostUsd: 0.16 });
    });

    it('when its job cannot be stored at first', async () => {
      const store = new LoopStore(world.db);
      const save = vi.spyOn(store, 'saveJob').mockRejectedValueOnce(new Error('no database'));
      const id = await addFalLoop();

      await createRunner(undefined, { store }).run(id, never);

      expect(save).toHaveBeenCalledTimes(2);
      expect(fal.sent('submit')).toHaveLength(1);
      expect(await world.loop(id)).toMatchObject({ status: 'succeeded' });
    });

    it('when its job can never be stored: it is canceled at the time limit', async () => {
      const store = new LoopStore(world.db);
      vi.spyOn(store, 'saveJob').mockRejectedValue(new Error('no database'));
      const id = await addFalLoop();

      const run = createRunner(undefined, { store }).run(id, never);
      await expect(run).rejects.toMatchObject({ code: 'job_not_stored' });
      await createRunner().run(id, never);

      expect(fal.sent('submit')).toHaveLength(1);
      expect(fal.sent('cancel')).toHaveLength(1);
      expect(await world.loop(id)).toMatchObject({ error: 'submit_lost', reservedCostUsd: 0.16 });
    });
  });

  describe('that fal refuses', () => {
    it('fails and gives its price back', async () => {
      fal.on('submit', json(422, { detail: [{ type: 'image_too_small', msg: SECRET }] }));
      const id = await addFalLoop();

      await createRunner().run(id, never);

      expect(await world.loop(id)).toMatchObject({
        status: 'failed',
        error: 'image_too_small',
        reservedCostUsd: 0,
        billedCostUsd: null,
      });
    });

    it('goes back into the queue when there are too many requests', async () => {
      const id = await addFalLoop();
      fal.on('submit', json(429, {}));
      await expect(createRunner().run(id, never)).rejects.toMatchObject({ code: 'status_429' });
      expect(await world.loop(id)).toMatchObject({
        status: 'queued',
        startedAt: null,
        reservedCostUsd: 0.16,
      });

      fal.on('submit', json(200, { request_id: 'request-2' }));
      time += 2 * TIME_LIMIT_MS;
      await createRunner().run(id, never);

      // The time limit starts again with the new request.
      expect(await world.loop(id)).toMatchObject({
        status: 'succeeded',
        providerJobId: 'request-2',
        startedAt: new Date(START + 2 * TIME_LIMIT_MS),
      });
    });
  });

  describe('with a bill', () => {
    const reportFailure = () =>
      fal.on('status', json(200, { status: 'COMPLETED', error: SECRET, error_type: 'bad_input' }));

    it('that is over the highest price: it is stored, and the human is warned', async () => {
      fal.on('result', clip('6.5'));
      const id = await addFalLoop();

      await createRunner().run(id, never);

      expect(await world.loop(id)).toMatchObject({ status: 'succeeded', billedCostUsd: 0.1625 });
      expect(warned.mock.calls).toEqual([
        [
          `Loop ${id} of ${MODEL} was billed $0.1625, over its highest price of $0.16: correct the prices in fal-models.ts`,
        ],
      ]);
    });

    it('of exactly the highest price: no warning', async () => {
      fal.on('result', clip('6.4'));
      const id = await addFalLoop();

      await createRunner().run(id, never);

      expect(await world.loop(id)).toMatchObject({ billedCostUsd: 0.16 });
      expect(warned).not.toHaveBeenCalled();
    });

    it('that is unknown', async () => {
      fal.on('result', clip());
      const id = await addFalLoop();

      await createRunner().run(id, never);

      expect(await world.loop(id)).toMatchObject({
        status: 'succeeded',
        reservedCostUsd: 0.16,
        billedCostUsd: null,
      });
    });

    it('although it failed, also when that answer was cut once', async () => {
      reportFailure();
      fal.on('result', (response, request) => {
        fal.on('result', json(422, {}, bill('4.8')));
        cut(response, request);
      });
      const id = await addFalLoop();

      await createRunner().run(id, never);

      expect(fal.sent('result')).toHaveLength(2);
      expect(await world.loop(id)).toMatchObject({
        status: 'failed',
        error: 'bad_input',
        reservedCostUsd: 0.16,
        billedCostUsd: 0.12,
      });
    });

    it.each([
      ['is cut', cut],
      ['is an error of fal', json(504, {})],
    ])(
      'that never comes for a failed job, as its answer %s: the price stays',
      async (_name, on) => {
        reportFailure();
        fal.on('result', on);
        const id = await addFalLoop();

        await createRunner(undefined, { timeLimitMs: 10 * TIME_LIMIT_MS }).run(id, never);

        // Not until the time limit: the user could make no other loop.
        expect(time).toBe(START + 30_000);
        expect(fal.sent('cancel')).toEqual([]);
        expect(await world.loop(id)).toMatchObject({
          status: 'failed',
          error: 'bad_input',
          reservedCostUsd: 0.16,
          billedCostUsd: null,
        });
      },
    );

    it('that was seen before the time ran out', async () => {
      fal.on('file', cut);
      const id = await addFalLoop();

      await createRunner().run(id, never);

      expect(await world.loop(id)).toMatchObject({ error: 'time_limit', billedCostUsd: 0.12 });
    });
  });

  describe('of a model that fails often', () => {
    const finish = (status: 'failed' | 'succeeded', second: number, model = MODEL) =>
      addFalLoop({
        ...PROCESSING,
        status,
        model,
        finishedAt: new Date(START - 60_000 + second * 1_000),
        ...(status === 'failed'
          ? { error: 'x' }
          : { mp4Key: 'a.mp4', gifKey: 'a.gif', posterKey: 'a.jpg' }),
      });
    const failOne = async () => {
      fal.on('submit', json(422, {}));
      warned.mockClear();
      await createRunner().run(await addFalLoop(), never);
      return warned.mock.calls
        .map(([line]) => String(line))
        .filter((line) => line.includes('of the last'));
    };

    it('warns the human at 3 of the last 5, and not before', async () => {
      await finish('failed', 1);
      await finish('failed', 2);
      for (const second of [3, 4, 5]) await finish('succeeded', second);
      await finish('failed', 6, 'gemini-omni-flash-1.2');

      // The two old failures are no longer among the last five.
      expect(await failOne()).toEqual([]);
      time += 1_000;
      expect(await failOne()).toEqual([]);
      time += 1_000;
      expect(await failOne()).toEqual([
        `3 of the last 5 loops of ${MODEL} failed: ANIMATION_FAL_MODEL switches to another model`,
      ]);
    });
  });
});

describe('a clip that is not good', () => {
  const refuse = (reason: RefusedReason) =>
    world.createFiles({
      ...world.media,
      make: () => Promise.reject(new ClipRefusedError(reason)),
    });

  it.each([
    ['with a bill', '4.8', 0.12],
    ['without a bill', undefined, null],
  ])('%s: the loop fails for good, and its price stays', async (_name, units, billedCostUsd) => {
    fal.on('result', clip(units));
    const id = await addFalLoop();

    // The run ends well, so the queue does not repeat it. A second one would change nothing.
    await createRunner(undefined, { files: refuse('hard_cut') }).run(id, never);
    const asked = fal.sent('result').length;
    await createRunner().run(id, never);

    expect(fal.sent('submit')).toHaveLength(1);
    expect(fal.sent('result')).toHaveLength(asked);
    expect(await world.loop(id)).toMatchObject({
      status: 'failed',
      error: 'hard_cut',
      reservedCostUsd: 0.16,
      billedCostUsd,
      mp4Key: null,
    });
    expect(await world.files()).toEqual([]);
  });

  it('counts for the warning about the model', async () => {
    const files = refuse('too_large');
    for (let i = 0; i < 3; i += 1) {
      time += 1_000;
      await createRunner(undefined, { files }).run(await addFalLoop(), never);
    }

    expect(warned.mock.calls.at(-1)?.[0]).toContain(`3 of the last 5 loops of ${MODEL} failed`);
  });

  it('is not blamed when ffmpeg fails: the next run fetches the clip again', async () => {
    const make = vi.fn(world.media.make).mockRejectedValueOnce(new FfmpegError('ffmpeg_failed'));
    const files = world.createFiles({ ...world.media, make });
    const id = await addFalLoop();

    const run = createRunner(undefined, { files }).run(id, never);
    await expect(run).rejects.toMatchObject({ reason: 'ffmpeg_failed' });
    expect(await world.loop(id)).toMatchObject({ status: 'processing' });
    await createRunner(undefined, { files }).run(id, never);

    expect(fal.sent('submit')).toHaveLength(1);
    expect(fal.sent('file')).toHaveLength(2);
    expect(await world.loop(id)).toMatchObject({ status: 'succeeded', billedCostUsd: 0.12 });
  });
});

describe('without ffmpeg', () => {
  it('nothing is sent, and the loop goes on when ffmpeg is back', async () => {
    const checkFfmpeg = vi
      .fn(world.media.checkFfmpeg)
      .mockRejectedValueOnce(new FfmpegError('ffmpeg_missing'));
    const runner = createRunner(undefined, {
      files: world.createFiles({ ...world.media, checkFfmpeg }),
    });
    const id = await addFalLoop();

    await expect(runner.run(id, never)).rejects.toMatchObject({ reason: 'ffmpeg_missing' });
    expect(fal.requests).toEqual([]);
    expect(await world.loop(id)).toMatchObject({ status: 'queued', startedAt: null });
    await runner.run(id, never);

    expect(fal.sent('submit')).toHaveLength(1);
    expect(await world.loop(id)).toMatchObject({ status: 'succeeded' });
  });
});

describe('while the files are made', () => {
  it('the user can cancel, and no files stay', async () => {
    const id = await addFalLoop();
    const files = world.createFiles({
      ...world.media,
      make: async (...args) => {
        await world.cancel(id);
        return world.media.make(...args);
      },
    });

    await createRunner(undefined, { files }).run(id, never);

    expect(await world.loop(id)).toMatchObject({ status: 'canceled', mp4Key: null });
    expect(await world.files()).toEqual([]);
  });

  it('the worker can stop, and the next one finishes the loop with the same job', async () => {
    const id = await addFalLoop();
    const stopping = new AbortController();
    // The real `LoopMedia`, with an ffmpeg that only ends when it is stopped.
    const media = new LoopMedia({
      root: world.scratch,
      run: (args, signal) =>
        new Promise((resolve, reject) => {
          if (args[0] === '-version') return resolve();
          signal.addEventListener('abort', () => reject(new FfmpegError('ffmpeg_failed')));
          stopping.abort(new Error('stopped'));
        }),
    });

    const run = createRunner(undefined, { files: world.createFiles(media) });
    await expect(run.run(id, stopping.signal)).rejects.toThrow('stopped');
    const { status, providerJobId } = await world.loop(id);
    expect(status).toBe('processing');
    expect(await readdir(world.scratch)).toEqual([]);
    await createRunner().run(id, never);

    expect(fal.sent('submit')).toHaveLength(1);
    expect(await world.loop(id)).toMatchObject({ status: 'succeeded', providerJobId });
  });
});

describe('with the real ffmpeg', () => {
  beforeAll(pullFfmpeg, 5 * 60_000);

  it('makes the three files in the shape of the photo', { timeout: 60_000 }, async () => {
    const media = new LoopMedia({ root: world.scratch, run: containerRunner(world.scratch) });
    const id = await addFalLoop();

    await createRunner(undefined, { files: world.createFiles(media) }).run(id, never);

    expect(await world.loop(id)).toMatchObject({ status: 'succeeded' });
    const read = (type: string) => world.storage.read(`${id}.${type}`);
    // The photo has 90 × 160.
    expect(await sharp(await read('jpg')).metadata()).toMatchObject({ width: 720, height: 1280 });
    expect(await sharp(await read('gif')).metadata()).toMatchObject({ width: 480, pages: 30 });
    const mp4 = await read('mp4');
    expect(isMp4(mp4)).toBe(true);
    expect(mp4).not.toEqual(MOCK_CLIP);
  });
});

describe('the time limit', () => {
  it.each(['test:hang', 'test:lost'])('ends a loop with %s', async (word) => {
    const provider = createMock();
    const cancel = vi.spyOn(provider, 'cancel');
    const id = await world.addLoop({ prompt: `${SECRET} ${word}` });

    await createRunner(provider).run(id, never);

    expect(time).toBe(START + TIME_LIMIT_MS);
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(await world.loop(id)).toMatchObject({
      status: 'failed',
      error: 'time_limit',
      finishedAt: new Date(START + TIME_LIMIT_MS),
      reservedCostUsd: 0.27,
      billedCostUsd: null,
    });
    expect(await world.files()).toEqual([]);
  });

  it('ends the loop also when fal does not answer the cancel, and the next run cancels again', async () => {
    fal.on('status', json(200, { status: 'IN_PROGRESS' })).on('cancel', cut);
    const id = await addFalLoop();

    await expect(createRunner().run(id, never)).rejects.toMatchObject({ kind: 'unavailable' });

    expect(fal.sent('cancel')).toHaveLength(1);
    const failed = { status: 'failed', error: 'time_limit', reservedCostUsd: 0.16 };
    expect(await world.loop(id)).toMatchObject(failed);

    fal.on('cancel', json(200, {}));
    await createRunner().run(id, never);

    expect(fal.sent('cancel')).toHaveLength(2);
    expect(fal.sent('submit')).toHaveLength(1);
    expect(await world.loop(id)).toMatchObject(failed);
  });

  it('cancels the job also when the query for the warning fails', async () => {
    fal.on('status', json(200, { status: 'IN_PROGRESS' }));
    const store = new LoopStore(world.db);
    vi.spyOn(store, 'countFailures').mockRejectedValue(new Error('no database'));
    const [slow, dead] = [
      await addFalLoop(),
      await addFalLoop({ ...PROCESSING, providerJobId: 'request-1' }),
    ];

    await createRunner(undefined, { store }).run(slow, never);
    await createRunner(undefined, { store }).giveUp(dead);

    expect(await world.loop(slow)).toMatchObject({ status: 'failed', error: 'time_limit' });
    expect(await world.loop(dead)).toMatchObject({ status: 'failed', error: 'gave_up' });
    expect(fal.sent('cancel')).toHaveLength(2);
    expect(errors).toHaveBeenCalledTimes(2);
  });

  it('is not extended by a restart', async () => {
    const provider = createMock();
    const job = await provider.submit({
      image: Buffer.alloc(0),
      preset: 'custom_prompt',
      prompt: 'test:hang',
      model: null,
    });
    const id = await world.addLoop({ ...PROCESSING, providerJobId: job.id });

    time = START + TIME_LIMIT_MS - 1_000;
    await createRunner(createMock()).run(id, never);

    expect(time).toBe(START + TIME_LIMIT_MS);
    expect(await world.loop(id)).toMatchObject({ status: 'failed', error: 'time_limit' });
  });

  it('does not throw away a clip that was ready while no worker ran', async () => {
    const id = await addFalLoop({ ...PROCESSING, providerJobId: 'request-1' });
    time = START + 6 * TIME_LIMIT_MS;

    await createRunner().run(id, never);

    expect(await world.loop(id)).toMatchObject({
      status: 'succeeded',
      startedAt: new Date(START),
      billedCostUsd: 0.12,
    });
    expect(await world.files()).toHaveLength(3);
    expect(fal.sent('submit')).toEqual([]);
  });

  it('is not extended for a job that still runs after it', async () => {
    fal.on('status', json(200, { status: 'IN_PROGRESS' }));
    const id = await addFalLoop({ ...PROCESSING, providerJobId: 'request-1' });
    time = START + 6 * TIME_LIMIT_MS;

    await createRunner().run(id, never);

    expect(time).toBe(START + 6 * TIME_LIMIT_MS);
    expect(fal.sent('status')).toHaveLength(1);
    expect(fal.sent('cancel')).toHaveLength(1);
    expect(await world.loop(id)).toMatchObject({ status: 'failed', error: 'time_limit' });
  });

  it.each(['test:slow', 'test:hiccup', ''])('leaves a loop with "%s" alone', async (word) => {
    const id = await world.addLoop({ prompt: `${SECRET} ${word}` });

    await createRunner(createMock()).run(id, never);

    expect(await world.loop(id)).toMatchObject({
      status: 'succeeded',
      billedCostUsd: MOCK_BILL_USD,
    });
  });
});

describe('a canceled loop', () => {
  it('is not sent when it was canceled before the claim', async () => {
    const id = await addFalLoop();
    const read = vi.spyOn(world.storage, 'read').mockImplementationOnce(async () => {
      await world.cancel(id);
      return Buffer.alloc(0);
    });

    await createRunner().run(id, never);

    expect(read).toHaveBeenCalledTimes(1);
    expect(fal.requests).toEqual([]);
    expect(await world.loop(id)).toMatchObject({ status: 'canceled', startedAt: null });
  });

  it('is canceled at the provider when the request was on its way', async () => {
    const id = await addFalLoop();
    const submit = holdSubmit();
    const run = createRunner().run(id, never);
    await submit.arrived();
    await world.cancel(id);
    submit.answer('request-1');
    await run;

    expect(fal.sent('cancel')).toHaveLength(1);
    expect(fal.sent('status')).toEqual([]);
    expect(await world.loop(id)).toMatchObject({
      status: 'canceled',
      providerJobId: 'request-1',
      reservedCostUsd: 0.16,
    });
  });

  it('is canceled at the provider while the worker waits, by the same process', async () => {
    const provider = createMock();
    const cancel = vi.spyOn(provider, 'cancel');
    const id = await world.addLoop({ prompt: `${SECRET} test:hang` });
    const cancelLater = async (ms: number) => {
      if (time - START > 5_000) await world.cancel(id);
      await sleep(ms);
    };

    await createRunner(provider, { sleep: cancelLater }).run(id, never);

    const { providerJobId, ...loop } = await world.loop(id);
    expect(cancel.mock.calls).toEqual([[{ id: providerJobId, model: null }]]);
    expect(loop).toMatchObject({ status: 'canceled', reservedCostUsd: 0.27, billedCostUsd: null });
  });

  it('leaves no files when it was canceled at the last moment', async () => {
    const files = world.createFiles();
    const save = files.save.bind(files);
    const id = await addFalLoop();
    vi.spyOn(files, 'save').mockImplementation(async (...args) => {
      const keys = await save(...args);
      await world.cancel(id);
      return keys;
    });

    await createRunner(undefined, { files }).run(id, never);

    expect(await world.loop(id)).toMatchObject({ status: 'canceled', mp4Key: null });
    expect(await world.files()).toEqual([]);
  });

  it('is canceled again by the next run when the provider did not answer', async () => {
    const id = await addFalLoop({
      ...PROCESSING,
      status: 'canceled',
      providerJobId: 'request-1',
      finishedAt: new Date(START),
    });

    fal.on('cancel', cut);
    await expect(createRunner().run(id, never)).rejects.toThrow(AnimationProviderError);
    fal.on('cancel', json(200, {}));
    await createRunner().run(id, never);

    expect(fal.sent('cancel')).toHaveLength(2);
  });
});

describe('a loop that ended while its request was on its way', () => {
  const refusal = json(422, { detail: [{ type: 'image_too_small', msg: SECRET }] });
  const tooMany = json(429, {});

  async function startRequest() {
    const id = await addFalLoop();
    const submit = holdSubmit();
    const run = createRunner().run(id, never);
    await submit.arrived();
    return { id, submit, run };
  }

  it('gives its price back when it was canceled and fal refuses for good', async () => {
    const { id, submit, run } = await startRequest();
    await world.cancel(id);
    const canceled = await world.loop(id);
    expect(canceled).toMatchObject({ status: 'canceled', reservedCostUsd: 0.16 });

    submit.answerWith(refusal);
    await run;

    // Nothing else changes: with its start, the loop still counts for the day of the user.
    expect(await world.loop(id)).toEqual({ ...canceled, reservedCostUsd: 0 });
  });

  it('gives its price back when it was canceled and fal has too many requests', async () => {
    const { id, submit, run } = await startRequest();
    await world.cancel(id);
    const canceled = await world.loop(id);

    submit.answerWith(tooMany);
    await expect(run).rejects.toMatchObject({ code: 'status_429' });

    expect(await world.loop(id)).toEqual({ ...canceled, reservedCostUsd: 0 });
    await createRunner().run(id, never);
    expect(fal.sent('submit')).toHaveLength(1);
  });

  it.each([
    ['refuses for good', refusal],
    ['has too many requests', tooMany],
  ])('gives its price back when another worker failed it and fal %s', async (_name, handler) => {
    const { id, submit, run } = await startRequest();
    await createRunner().run(id, never);
    const failed = await world.loop(id);
    expect(failed).toMatchObject({ error: 'submit_lost', reservedCostUsd: 0.16 });

    submit.answerWith(handler);
    await Promise.allSettled([run]);

    expect(await world.loop(id)).toEqual({ ...failed, reservedCostUsd: 0 });
  });

  it.each([
    ['the answer is cut', cut],
    ['fal has an error', json(500, { detail: SECRET })],
  ])('keeps its price when it was canceled and %s', async (_name, handler) => {
    const { id, submit, run } = await startRequest();
    await world.cancel(id);
    const canceled = await world.loop(id);

    submit.answerWith(handler);
    await run;

    expect(canceled.reservedCostUsd).toBe(0.16);
    expect(await world.loop(id)).toEqual(canceled);
  });
});

describe('a late job that must be canceled', () => {
  const deleteUserOf = async (id: string) => {
    const { userId } = await world.loop(id);
    await world.db.delete(user).where(eq(user.id, userId));
  };
  /** fal answers the cancel only at this try. */
  const answerCancelAt = (count: number) =>
    fal.on('cancel', (response, request) =>
      (fal.sent('cancel').length < count ? cut : json(200, {}))(response, request),
    );

  /** The first worker is taken for dead during its request, so a second one ends the loop. */
  async function endDuringRequest() {
    const id = await addFalLoop();
    const submit = holdSubmit();
    const first = createRunner().run(id, never);
    await submit.arrived();
    await createRunner().run(id, never);
    submit.answer('late-job');
    return { id, first };
  }

  it('is canceled in the same run when the loop has failed meanwhile', async () => {
    answerCancelAt(3);
    const { id, first } = await endDuringRequest();
    await first;

    expect(fal.sent('submit')).toHaveLength(1);
    expect(fal.sent('cancel').map(({ url }) => url)).toEqual(
      Array.from({ length: 3 }, () => expect.stringContaining('/late-job/') as string),
    );
    expect(await world.loop(id)).toMatchObject({ status: 'failed', error: 'submit_lost' });
  });

  it('is canceled by the next run, if one comes, when fal did not answer 5 times', async () => {
    fal.on('cancel', cut);
    const { id, first } = await endDuringRequest();
    await expect(first).rejects.toMatchObject({ kind: 'unavailable' });
    expect(fal.sent('cancel')).toHaveLength(5);

    fal.on('cancel', json(200, {}));
    await createRunner().run(id, never);

    expect(fal.sent('submit')).toHaveLength(1);
    expect(fal.sent('cancel')).toHaveLength(6);
    expect(fal.sent('cancel').at(-1)?.url).toContain('/late-job/');
    expect(await world.loop(id)).toMatchObject({ status: 'failed', error: 'submit_lost' });
  });

  it('is canceled in the same run when the user was deleted during the request', async () => {
    answerCancelAt(3);
    const id = await addFalLoop();
    const submit = holdSubmit();
    const run = createRunner().run(id, never);
    await submit.arrived();
    await deleteUserOf(id);
    submit.answer('request-1');
    await run;

    expect(fal.sent('cancel')).toHaveLength(3);
  });

  it('is canceled in the same run when the user was deleted while the worker waits', async () => {
    answerCancelAt(3);
    fal.on('status', json(200, { status: 'IN_PROGRESS' }));
    const id = await addFalLoop();
    const deleteLater = async (ms: number) => {
      if (time === START) await deleteUserOf(id);
      await sleep(ms);
    };

    await createRunner(undefined, { sleep: deleteLater }).run(id, never);

    expect(fal.sent('cancel')).toHaveLength(3);
  });

  it('is not canceled for ever', async () => {
    fal.on('cancel', cut);
    const id = await addFalLoop();
    const submit = holdSubmit();
    const run = createRunner().run(id, never);
    await submit.arrived();
    await deleteUserOf(id);
    submit.answer('request-1');

    await expect(run).rejects.toMatchObject({ kind: 'unavailable' });

    expect(fal.sent('cancel')).toHaveLength(5);
    // Nothing else moved the clock. The worker relies on this sum when it stops.
    expect(time - START + 5 * CANCEL_TIMEOUT_MS).toBe(LATE_CANCEL_MS);
  });

  it('is canceled in the same run when its id could not be stored', async () => {
    answerCancelAt(3);
    const store = new LoopStore(world.db);
    vi.spyOn(store, 'saveJob').mockRejectedValue(new Error('no database'));
    const id = await addFalLoop();

    const run = createRunner(undefined, { store }).run(id, never);
    await expect(run).rejects.toMatchObject({ code: 'job_not_stored' });

    expect(fal.sent('cancel')).toHaveLength(3);
  });
});

describe('the key of fal', () => {
  /** fal repeats the key in its answer, wherever a text or a code can be. */
  const repeatKey =
    (status: number, bodyOf: (key: string) => object): ReturnType<typeof json> =>
    (response, request) =>
      json(status, bodyOf(request.headers.authorization ?? 'no key'))(response, request);
  const problem = (key: string) => ({
    detail: [{ type: key, msg: key, input: key }],
    error: key,
    error_type: key,
  });

  it('is in no log line when fal repeats it in every answer', async () => {
    // A submit that fal refuses, one that it loses, and one without an answer.
    for (const handler of [repeatKey(422, problem), repeatKey(500, problem), cut]) {
      fal.on('submit', handler);
      const id = await addFalLoop();
      await createRunner().run(id, never);
      expect(await world.loop(id)).toMatchObject({ status: 'failed' });
    }

    // A job that fails, after two questions without a good answer.
    const answers = [
      repeatKey(500, problem),
      cut,
      repeatKey(200, (key) => ({ status: 'COMPLETED', ...problem(key) })),
    ];
    fal.on('submit', json(200, { request_id: 'request-1' }));
    fal.on('status', (response, request) => (answers.shift() ?? cut)(response, request));
    fal.on('result', repeatKey(422, problem));
    const failed = await addFalLoop();
    await createRunner().run(failed, never);
    expect(await world.loop(failed)).toMatchObject({ status: 'failed', error: 'no_reason' });

    // A result whose file is somewhere else.
    fal.on('status', json(200, { status: 'COMPLETED' }));
    fal.on(
      'result',
      repeatKey(200, (key) => ({
        video: { url: `https://example.com/${encodeURI(key)}` },
      })),
    );
    const foreign = await addFalLoop();
    await createRunner().run(foreign, never);
    expect(await world.loop(foreign)).toMatchObject({ error: 'foreign_file' });

    // A late job that cannot be canceled.
    fal.on('cancel', repeatKey(500, problem));
    const submit = holdSubmit();
    const canceled = await addFalLoop();
    const run = createRunner().run(canceled, never);
    await submit.arrived();
    await world.cancel(canceled);
    submit.answer('late-job');
    await expect(run).rejects.toMatchObject({ reason: 'status_500' });

    // Every route got the key, and every problem is in the log.
    for (const route of ['submit', 'status', 'result', 'cancel'] as const) {
      expect(fal.sent(route).map(({ headers }) => headers.authorization)).toContain(`Key ${KEY}`);
    }
    for (const id of [failed, foreign, canceled]) expect(logged()).toContain(id);
    expect(logged()).toContain('status_500');
    expect(logged()).not.toContain(KEY);
  });
});

describe('the files of a loop without a clip', () => {
  /** The clip is stored, and then the disk is full. */
  const fillDisk = () => {
    const save = world.storage.save.bind(world.storage);
    vi.spyOn(world.storage, 'save').mockImplementation((key, data, type) =>
      key.endsWith('.gif') ? Promise.reject(new Error('disk full')) : save(key, data, type),
    );
  };
  /** A loop whose clip is on the disk, and whose run ended with an error. */
  const addHalfStored = async () => {
    fillDisk();
    const id = await addFalLoop();
    await expect(createRunner().run(id, never)).rejects.toThrow('disk full');
    expect(await world.files()).toEqual([`${id}.mp4`]);
    return id;
  };

  it('are deleted when the retries run out', async () => {
    const id = await addHalfStored();

    await createRunner().giveUp(id);

    expect(await world.loop(id)).toMatchObject({ status: 'failed', error: 'gave_up' });
    expect(await world.files()).toEqual([]);
  });

  it('are deleted at the time limit, also when fal does not answer the cancel', async () => {
    const id = await addHalfStored();
    fal.on('status', json(200, { status: 'IN_PROGRESS' })).on('cancel', cut);

    await expect(createRunner().run(id, never)).rejects.toMatchObject({ kind: 'unavailable' });

    expect(await world.loop(id)).toMatchObject({ status: 'failed', error: 'time_limit' });
    expect(await world.files()).toEqual([]);
  });

  it('are deleted when fal says after all that it has failed', async () => {
    const id = await addHalfStored();
    fal.on('result', json(422, {}));

    await createRunner().run(id, never);

    expect(await world.loop(id)).toMatchObject({ status: 'failed' });
    expect(await world.files()).toEqual([]);
  });

  it('are deleted when the user canceled between two runs', async () => {
    const id = await addHalfStored();
    await world.cancel(id);

    await createRunner().run(id, never);

    expect(await world.files()).toEqual([]);
    expect(fal.sent('cancel')).toHaveLength(1);
  });

  it('are deleted when the user canceled while the next worker waits', async () => {
    const id = await addHalfStored();
    fal.on('status', json(200, { status: 'IN_PROGRESS' }));
    const cancelLater = async (ms: number) => {
      await world.cancel(id);
      await sleep(ms);
    };

    await createRunner(undefined, { sleep: cancelLater }).run(id, never);

    expect(await world.files()).toEqual([]);
  });

  it('are deleted by the next run when that failed', async () => {
    const id = await addHalfStored();
    await world.cancel(id);
    const remove = vi.spyOn(world.storage, 'delete').mockRejectedValueOnce(new Error('busy'));

    await expect(createRunner().run(id, never)).rejects.toThrow('busy');
    await createRunner().run(id, never);

    expect(remove).toHaveBeenCalled();
    expect(await world.files()).toEqual([]);
  });
});

describe('two workers with the same job of a provider', () => {
  it('do not delete the files of each other', async () => {
    const files = world.createFiles();
    const save = files.save.bind(files);
    const id = await addFalLoop({ ...PROCESSING, providerJobId: 'request-1' });
    // The other worker is faster: it finishes the loop while this one stores its files.
    vi.spyOn(files, 'save').mockImplementationOnce(async (...args) => {
      await createRunner().run(id, never);
      return save(...args);
    });

    await createRunner(undefined, { files }).run(id, never);

    expect(await world.loop(id)).toMatchObject({ status: 'succeeded' });
    expect(await world.files()).toHaveLength(3);
  });

  it.each([
    ['reaches the time limit', json(200, { status: 'IN_PROGRESS' })],
    ['hears of a failure', json(200, { status: 'COMPLETED', error_type: 'bad_input' })],
  ])('keep the files of a loop that succeeded when the slower one %s', async (_name, status) => {
    const id = await addFalLoop({ ...PROCESSING, providerJobId: 'request-1' });
    const store = new LoopStore(world.db);
    const fail = store.fail.bind(store);
    // The other worker finishes the loop just before this one writes its failure.
    const finished = vi.spyOn(store, 'fail').mockImplementationOnce(async (...args) => {
      fal.on('status', json(200, { status: 'COMPLETED' }));
      time = START;
      await createRunner().run(id, never);
      return fail(...args);
    });
    fal.on('status', status);

    await createRunner(undefined, { store }).run(id, never);

    expect(finished).toHaveBeenCalledTimes(1);
    expect(await world.loop(id)).toMatchObject({ status: 'succeeded', error: null });
    expect(await world.files()).toHaveLength(3);
  });
});

describe('a loop of ffmpeg', () => {
  const FFMPEG = {
    provider: 'ffmpeg',
    preset: 'slow_zoom',
    prompt: null,
    reservedCostUsd: 0,
  } as const;
  /** "ffmpeg" that writes the clip of the mock. The real one is in ffmpeg-animation.int.test.ts. */
  const createFfmpeg = () => {
    const provider = new FfmpegAnimationProvider({
      root: world.scratch,
      run: (args) => (writing = world.writeClip(args.at(-1) ?? '')),
      now: () => time,
    });
    onTestFinished(() => provider.close());
    return { provider, submit: vi.spyOn(provider, 'submit') };
  };

  it.each([
    ['before its job was stored', null],
    ['while ffmpeg was at work', 'job-of-a-dead-process'],
  ])('is made again after a crash %s', async (_name, providerJobId) => {
    const { provider, submit } = createFfmpeg();
    const id = await world.addLoop({ ...FFMPEG, ...PROCESSING, providerJobId });

    await createRunner(provider).run(id, never);

    expect(submit).toHaveBeenCalledTimes(1);
    expect(await world.loop(id)).toMatchObject({ status: 'succeeded', billedCostUsd: 0 });
  });

  it('leaves no files of an earlier run when it cannot be made again', async () => {
    const { provider, submit } = createFfmpeg();
    submit.mockRejectedValue(new AnimationProviderError('refused', 'bad_image'));
    const id = await world.addLoop({ ...FFMPEG, ...PROCESSING, providerJobId: 'lost-job' });
    await world.storage.save(`${id}.mp4`, MOCK_CLIP, 'video/mp4');

    await createRunner(provider).run(id, never);

    expect(await world.loop(id)).toMatchObject({ status: 'failed', error: 'bad_image' });
    expect(await world.files()).toEqual([]);
  });

  it('is made again only once in each run', async () => {
    const { provider, submit } = createFfmpeg();
    vi.spyOn(provider, 'getStatus').mockResolvedValue({ state: 'failed', reason: 'job_lost' });
    const id = await world.addLoop(FFMPEG);

    await expect(createRunner(provider).run(id, never)).rejects.toMatchObject({ code: 'job_lost' });

    expect(submit).toHaveBeenCalledTimes(2);
    expect(await world.loop(id)).toMatchObject({ status: 'processing' });
  });

  it('goes back into the queue when the worker is stopping', async () => {
    const { provider } = createFfmpeg();
    await provider.close();
    const stopping = new AbortController();
    const store = new LoopStore(world.db);
    const claim = store.claim.bind(store);
    vi.spyOn(store, 'claim').mockImplementation((...args) => {
      stopping.abort(new Error('stopped'));
      return claim(...args);
    });
    const id = await world.addLoop(FFMPEG);

    const run = createRunner(provider, { store }).run(id, stopping.signal);

    await expect(run).rejects.toMatchObject({ code: 'stopped' });
    expect(await world.loop(id)).toMatchObject({ status: 'queued', startedAt: null });
  });
});

describe('stopping', () => {
  it('ends the waiting and leaves the loop for the next worker', async () => {
    const id = await world.addLoop({ prompt: `${SECRET} test:slow` });
    const stopping = new AbortController();
    const stopLater = async (ms: number) => {
      if (time - START > 2_000) stopping.abort(new Error('stopped'));
      await sleep(ms);
    };

    const run = createRunner(createMock(), { sleep: stopLater }).run(id, stopping.signal);
    await expect(run).rejects.toThrow('stopped');
    const { status, providerJobId } = await world.loop(id);
    expect(status).toBe('processing');

    await createRunner(createMock()).run(id, never);
    expect(await world.loop(id)).toMatchObject({ status: 'succeeded', providerJobId });
  });

  it('does not end a request on its way', async () => {
    const id = await addFalLoop();
    const submit = holdSubmit();
    const stopping = new AbortController();
    const run = createRunner().run(id, stopping.signal);
    await submit.arrived();

    stopping.abort(new Error('stopped'));
    submit.answer('request-1');

    await expect(run).rejects.toThrow('stopped');
    expect(await world.loop(id)).toMatchObject({
      status: 'processing',
      providerJobId: 'request-1',
    });
  });
});

describe('giveUp', () => {
  it('fails a loop that was never sent, and gives its price back', async () => {
    const id = await addFalLoop();

    await createRunner().giveUp(id);

    expect(await world.loop(id)).toMatchObject({
      status: 'failed',
      error: 'gave_up',
      reservedCostUsd: 0,
    });
    expect(fal.requests).toEqual([]);
  });

  it('fails a loop that was sent, cancels its job and keeps its price', async () => {
    const id = await addFalLoop({ ...PROCESSING, providerJobId: 'request-1' });
    const lost = await addFalLoop(PROCESSING);

    for (const one of [id, lost]) await createRunner().giveUp(one);

    for (const one of [id, lost]) {
      expect(await world.loop(one)).toMatchObject({
        status: 'failed',
        error: 'gave_up',
        reservedCostUsd: 0.16,
        billedCostUsd: null,
      });
    }
    expect(fal.sent('cancel')).toHaveLength(1);
  });

  it('works without the provider', async () => {
    const id = await addFalLoop({ ...PROCESSING, providerJobId: 'request-1' });

    await createRunner(createMock()).giveUp(id);

    expect(await world.loop(id)).toMatchObject({ status: 'failed', error: 'gave_up' });
  });

  it('fails the loop also when fal does not answer the cancel, and cancels again', async () => {
    fal.on('cancel', cut);
    const id = await addFalLoop({ ...PROCESSING, providerJobId: 'request-1' });

    await expect(createRunner().giveUp(id)).rejects.toMatchObject({ kind: 'unavailable' });
    expect(await world.loop(id)).toMatchObject({ status: 'failed', error: 'gave_up' });
    fal.on('cancel', json(200, {}));
    await createRunner().giveUp(id);

    expect(fal.sent('cancel')).toHaveLength(2);
  });

  it('does not cancel the job of a loop that succeeded', async () => {
    const id = await addFalLoop();
    await createRunner().run(id, never);

    await createRunner().giveUp(id);

    expect(fal.sent('cancel')).toEqual([]);
    expect(await world.files()).toHaveLength(3);
  });

  it('leaves a loop alone that is over', async () => {
    const finishedAt = new Date(START);
    const id = await addFalLoop({ status: 'canceled', finishedAt });

    await createRunner().giveUp(id);
    await createRunner().giveUp('0198a000-0000-7000-8000-000000000000');

    expect(await world.loop(id)).toMatchObject({ status: 'canceled' });
  });
});
