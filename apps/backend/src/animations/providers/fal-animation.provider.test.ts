import { inspect } from 'node:util';

import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type AnimationJob, AnimationProviderError } from './animation.provider.js';
import {
  CANCEL_TIMEOUT_MS,
  FalAnimationProvider,
  MAX_VIDEO_BYTES,
  REQUEST_TIMEOUT_MS,
} from './fal-animation.provider.js';
import { FAL_MODEL_IDS, FAL_MODELS } from './fal-models.js';
import { MOCK_CLIP } from './mock-clip.js';
import { describeAnimationProvider } from './testing/animation-provider.contract.js';
import { cut, FakeFal, type FalRequest, FILE_URL, json } from './testing/fake-fal.js';

const KEY = 'test-key-id:0123456789abcdef';
const PROMPT = 'my secret garden in the wind';
const OMNI = 'gemini-omni-flash-1.2';
const H3 = 'h3-max-turbo';

const draw = (width: number, height: number, background = '#336699') =>
  sharp({ create: { width, height, channels: 4, background } })
    .webp()
    .toBuffer();
const photo = await draw(60, 80);

const request = { image: photo, preset: 'custom_prompt' as const, prompt: PROMPT, model: OMNI };
const job: AnimationJob = { id: 'b1946ac9-2fa1-4c3e-9a55-0a3d9a4c7f10', model: OMNI };
const REQUEST_URL = `https://queue.fal.run/google/gemini-omni-flash/requests/${job.id}`;

let fal: FakeFal;
let provider: FalAnimationProvider;

beforeEach(async () => {
  fal = await FakeFal.start();
  provider = new FalAnimationProvider(KEY, fal.fetch);
});

afterEach(async () => {
  await fal.close();
});

/** The error of a call. It must never hold the key, the prompt or the text of an answer. */
async function errorOf(promise: Promise<unknown>): Promise<AnimationProviderError> {
  const error: unknown = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(AnimationProviderError);
  const text = inspect(error, { depth: 10 });
  for (const secret of [KEY, PROMPT, 'free text']) expect(text).not.toContain(secret);
  return error as AnimationProviderError;
}

const bodyOf = (sent: FalRequest | undefined) =>
  JSON.parse(sent?.body ?? '{}') as Record<string, unknown>;

/** The picture in a request. */
const pictureOf = (sent: FalRequest | undefined) =>
  Buffer.from(String(bodyOf(sent).image_url).replace('data:image/jpeg;base64,', ''), 'base64');

describeAnimationProvider('FalAnimationProvider', {
  setup: (scenario) => {
    if (scenario === 'no-result') fal.on('result', json(404, { detail: 'Request not found' }));
    if (scenario === 'fails') {
      fal.on('status', json(200, { status: 'COMPLETED', error: PROMPT, error_type: 'bad_input' }));
      fal.on('result', json(422, { detail: [{ type: 'bad_input', msg: PROMPT }] }));
    }
    if (scenario === 'runs') {
      fal.on('status', json(202, { status: 'IN_PROGRESS' }));
      fal.on('result', json(400, { detail: 'Request is still in progress' }));
      fal.on('cancel', (response, sent) => {
        const error = { error: 'canceled', error_type: 'client_cancelled' };
        fal.on('status', json(200, { status: 'COMPLETED', ...error }));
        json(202, { status: 'CANCELLATION_REQUESTED' })(response, sent);
      });
    }
    return { provider, request };
  },
});

describe('FalAnimationProvider.submit', () => {
  it('sends the input of Omni', async () => {
    fal.on('submit', json(200, { request_id: job.id }));

    expect(await provider.submit(request)).toEqual(job);

    expect(fal.requests).toHaveLength(1);
    const [sent] = fal.requests;
    expect(sent?.url).toBe('https://queue.fal.run/google/gemini-omni-flash/v1.2/image-to-video');
    const image = expect.stringMatching(/^data:image\/jpeg;base64,/) as string;
    expect(bodyOf(sent)).toEqual({
      prompt: PROMPT,
      image_url: image,
      end_image_url: image,
      aspect_ratio: '9:16',
      resolution: '720p',
      duration: 3,
    });
    expect(bodyOf(sent).end_image_url).toBe(bodyOf(sent).image_url);
  });

  it('sends the input of H3', async () => {
    await provider.submit({ ...request, model: H3 });

    const [sent] = fal.requests;
    expect(sent?.url).toBe('https://queue.fal.run/minimax/h3-max-turbo/image-to-video');
    const { image_url: image, end_image_url: end, ...rest } = bodyOf(sent);
    expect(end).toBe(image);
    expect(rest).toEqual({
      prompt: PROMPT,
      duration: 3,
      resolution: '768P',
      generate_audio: false,
      prompt_expansion_mode: 'disabled',
    });
  });

  it.each([
    ['wide', 80, 60, '16:9'],
    ['square', 60, 60, '9:16'],
    ['tall', 60, 80, '9:16'],
  ])('asks Omni for the nearest shape of a %s photo', async (_name, width, height, ratio) => {
    await provider.submit({ ...request, image: await draw(width, height) });

    const [sent] = fal.requests;
    expect(bodyOf(sent).aspect_ratio).toBe(ratio);
    // Filled up to that shape, for both frames.
    const { width: w, height: h } = await sharp(pictureOf(sent)).metadata();
    expect([w, h]).toEqual(ratio === '16:9' ? [1280, 720] : [720, 1280]);
    expect(bodyOf(sent).end_image_url).toBe(bodyOf(sent).image_url);
  });

  it.each([
    ['Omni a photo that has its shape', OMNI, 900, 1600, [720, 1280]],
    ['H3 a square photo', H3, 600, 600, [600, 600]],
  ])('sends %s as it is', async (_name, model, width, height, size) => {
    await provider.submit({ ...request, model, image: await draw(width, height) });

    const { width: w, height: h } = await sharp(pictureOf(fal.requests[0])).metadata();
    expect([w, h]).toEqual(size);
  });

  it.each(['subtle_motion', 'water_and_sky'] as const)(
    'asks for nothing new and a still camera with %s',
    async (preset) => {
      await provider.submit({ ...request, preset, prompt: null });

      expect(bodyOf(fal.requests[0]).prompt).toMatch(
        /\w\. Nothing new appears in the picture: no new people, animals or objects\. The camera does not move\.$/,
      );
    },
  );

  it("does not change the user's own text", async () => {
    const prompt = '  A bird flies in,\nand the camera follows it ';

    await provider.submit({ ...request, prompt });

    expect(bodyOf(fal.requests[0]).prompt).toBe(prompt);
  });

  it('sends the headers that keep the photo private and the price fixed', async () => {
    await provider.submit(request);

    expect(fal.requests[0]?.headers).toMatchObject({
      authorization: `Key ${KEY}`,
      'content-type': 'application/json',
      'x-fal-store-io': '0',
      'x-fal-object-lifecycle-preference': '{"expiration_duration_seconds":86400}',
      'x-fal-no-retry': '1',
      'x-app-fal-disable-fallback': 'true',
      'x-fal-request-start-timeout': '600',
    });
  });

  it('sends a small opaque JPEG without metadata', async () => {
    const image = await sharp(await draw(3000, 1500, '#00000000'))
      .withExif({ IFD0: { Copyright: 'Ada' } })
      .webp()
      .toBuffer();

    await provider.submit({ ...request, image });

    const picture = pictureOf(fal.requests[0]);
    const { format, width, height, exif } = await sharp(picture).metadata();
    expect({ format, width, height, exif }).toEqual({
      format: 'jpeg',
      width: 1280,
      height: 720,
      exif: undefined,
    });
    expect((await sharp(picture).stats()).channels.map(({ min }) => min)).toEqual([255, 255, 255]);
  });

  it.each([400, 401, 402, 403, 404, 422, 429])(
    'takes status %d for a sure refusal',
    async (status) => {
      fal.on('submit', json(status, { detail: `free text about ${PROMPT}` }));

      const error = await errorOf(provider.submit(request));

      expect(error).toMatchObject({
        kind: 'refused',
        reason: `status_${status}`,
        retryable: status === 429,
      });
      expect(fal.requests).toHaveLength(1);
    },
  );

  it('gives the code of a refusal, not its text', async () => {
    const detail = [{ type: 'content_policy_violation', msg: 'free text', input: PROMPT }];
    fal.on('submit', json(422, { detail }));

    expect((await errorOf(provider.submit(request))).reason).toBe('content_policy_violation');
  });

  it.each([
    ['status 500', json(500, { detail: 'free text' })],
    ['status 408', json(408, {})],
    ['a cut connection', cut],
    ['broken JSON', (response) => response.end('{"request_id":')],
    ['an answer without an id', json(200, { status: 'IN_QUEUE' })],
    ['an id that is none', json(200, { request_id: '../../other' })],
    ['a redirect', json(307, {}, { Location: 'https://queue.fal.run/other' })],
  ])('sends once and calls the answer lost after %s', async (_name, handler) => {
    fal.on('submit', handler);

    const error = await errorOf(provider.submit(request));

    expect(error).toMatchObject({ kind: 'unknown', retryable: false });
    expect(fal.requests).toHaveLength(1);
  });

  it.each([
    ['a style of ffmpeg', { preset: 'slow_zoom' as const }, 'unsupported_preset'],
    ['an unknown model', { model: 'kling' }, 'unknown_model'],
    ['no model', { model: null }, 'unknown_model'],
    ['a custom style without a text', { prompt: null }, 'no_prompt'],
    ['bytes that are no picture', { image: Buffer.from('text') }, 'bad_image'],
  ])('refuses %s without sending anything', async (_name, change, reason) => {
    const error = await errorOf(provider.submit({ ...request, ...change }));

    expect(error).toMatchObject({ kind: 'refused', reason, retryable: false });
    expect(fal.requests).toEqual([]);
  });
});

describe('FalAnimationProvider.getStatus', () => {
  it.each([
    [202, { status: 'IN_QUEUE', queue_position: 3 }, { state: 'queued' }],
    [202, { status: 'IN_PROGRESS', logs: null }, { state: 'processing' }],
    [200, { status: 'COMPLETED' }, { state: 'completed' }],
    [200, { status: 'COMPLETED', error: null }, { state: 'completed' }],
    [
      200,
      { status: 'COMPLETED', error: 'free text', error_type: 'request_timeout' },
      { state: 'failed', reason: 'request_timeout' },
    ],
    [200, { status: 'COMPLETED', error: 'free text' }, { state: 'failed', reason: 'no_reason' }],
    [
      200,
      { status: 'COMPLETED', error: 'free text', error_type: 'free text, not a code' },
      { state: 'failed', reason: 'no_reason' },
    ],
    [200, { status: 'COMPLETED', error_type: 'client_cancelled' }, { state: 'canceled' }],
  ])('reads %d %j', async (status, body, expected) => {
    fal.on('status', json(status, body));

    expect(await provider.getStatus(job)).toEqual(expected);
    expect(fal.requests[0]).toMatchObject({ method: 'GET', url: `${REQUEST_URL}/status` });
  });

  it.each([
    ['status 500', json(500, { status: 'COMPLETED' })],
    ['status 404', json(404, { detail: 'free text' })],
    ['an unknown state', json(200, { status: 'PAUSED' })],
    ['a cut connection', cut],
  ])('can be asked again after %s', async (_name, handler) => {
    fal.on('status', handler);

    expect((await errorOf(provider.getStatus(job))).kind).toBe('unavailable');
  });
});

describe('FalAnimationProvider.fetchResult', () => {
  const withUnits = (units: string) =>
    json(200, { video: { url: FILE_URL } }, { 'X-Fal-Billable-Units': units });

  it.each([
    // The two clips of the spike whose bills were compared with the dashboard of fal (T-B.1).
    [OMNI, '9.48933', 0.259059],
    [H3, '4.8', 0.12],
    // Not rounded by fal. The first is from the tests of the spike.
    [H3, '1.7999999999999998', 0.045],
    [H3, '5.920000000000001', 0.148],
    [OMNI, '0.30000000000000004', 0.00819],
    [OMNI, '0', null],
    [OMNI, '-1', null],
    [OMNI, 'NaN', null],
    [OMNI, '1e9', null],
    [OMNI, '9999999', null],
    [OMNI, '9.4, 9.4', null],
    [OMNI, 'nine', null],
    [OMNI, '1.', null],
    [OMNI, '1.7.9', null],
    [OMNI, `1.${'9'.repeat(21)}`, null],
  ])('computes the bill of %s for %j units', async (model, units, billedCostUsd) => {
    fal.on('result', withUnits(units));

    expect(await provider.fetchResult({ ...job, model })).toEqual({
      video: MOCK_CLIP,
      billedCostUsd,
    });
  });

  it('does not know the bill when fal does not say it', async () => {
    fal.on('result', json(200, { video: { url: FILE_URL } }));

    expect((await provider.fetchResult(job)).billedCostUsd).toBeNull();
  });

  it('can be asked again when the result is not there, also after "completed"', async () => {
    fal.on('result', json(404, { detail: 'Request not found' }));
    expect((await errorOf(provider.fetchResult(job))).kind).toBe('unavailable');

    fal.on('result', withUnits('4.8'));
    expect((await provider.fetchResult(job)).video).toEqual(MOCK_CLIP);
  });

  it.each([
    ['status 500', json(500, {})],
    ['a cut connection', cut],
    ['broken JSON', (response) => response.end('{')],
  ])('can be asked again after %s', async (_name, handler) => {
    fal.on('result', handler);

    expect((await errorOf(provider.fetchResult(job))).kind).toBe('unavailable');
  });

  it('fails with the bill when the model has refused the photo', async () => {
    const detail = [{ type: 'content_policy_violation', msg: 'free text', input: PROMPT }];
    fal.on('result', json(422, { detail }, { 'X-Fal-Billable-Units': '9.48933' }));

    expect(await errorOf(provider.fetchResult(job))).toMatchObject({
      kind: 'failed',
      reason: 'content_policy_violation',
      billedCostUsd: 0.259059,
    });
  });

  it.each([
    ['no file', {}, 'no_file'],
    ['an empty video', { video: null }, 'no_file'],
    ['a file elsewhere', { video: { url: 'https://example.com/a.mp4' } }, 'foreign_file'],
    ['a similar host', { video: { url: 'https://evilfal.media/a.mp4' } }, 'foreign_file'],
    ['a file over http', { video: { url: 'http://v3.fal.media/a.mp4' } }, 'foreign_file'],
  ])('fails when the result has %s, and loads nothing', async (_name, body, reason) => {
    fal.on('result', json(200, body, { 'X-Fal-Billable-Units': '9.48933' }));

    expect(await errorOf(provider.fetchResult(job))).toMatchObject({
      kind: 'failed',
      reason,
      billedCostUsd: 0.259059,
    });
    expect(fal.sent('file')).toEqual([]);
    expect(fal.strays).toEqual([]);
  });

  it('fails when the file is not a video', async () => {
    fal.on('file', (response) => response.end('<html>free text</html>'));

    expect(await errorOf(provider.fetchResult(job))).toMatchObject({
      kind: 'failed',
      reason: 'not_a_video',
      billedCostUsd: 0.259059,
    });
  });

  it('stops reading a file that is too large, although nothing announced its size', async () => {
    let sent = 0;
    const chunk = Buffer.alloc(1024 * 1024);
    fal.on('file', (response) => {
      // Endless, so the test only ends when the reader stops.
      const write = () => {
        while (!response.destroyed && response.write(chunk)) sent += chunk.length;
        sent += chunk.length;
      };
      response.on('drain', write);
      write();
    });

    const error = await errorOf(provider.fetchResult(job));

    expect(error).toMatchObject({ kind: 'failed', reason: 'too_large', billedCostUsd: 0.259059 });
    expect(sent).toBeLessThan(2 * MAX_VIDEO_BYTES);
  });

  it.each([
    ['is cut', cut],
    ['has status 503', json(503, {})],
    ['is a redirect', json(302, {}, { Location: 'https://example.com/a.mp4' })],
  ])('can be asked again when the download %s, and knows the bill', async (_name, handler) => {
    fal.on('file', handler);

    expect(await errorOf(provider.fetchResult(job))).toMatchObject({
      kind: 'unavailable',
      reason: 'download_failed',
      billedCostUsd: 0.259059,
    });
    expect(fal.strays).toEqual([]);
  });
});

describe('FalAnimationProvider.cancel', () => {
  it.each([
    [200, { status: 'OK' }, 'canceled'],
    [202, { status: 'CANCELLATION_REQUESTED' }, 'requested'],
    [400, { status: 'ALREADY_COMPLETED' }, 'finished'],
  ])('reads %d %j as %s', async (status, body, outcome) => {
    fal.on('cancel', json(status, body));

    expect(await provider.cancel(job)).toBe(outcome);
    expect(fal.requests[0]).toMatchObject({ method: 'PUT', url: `${REQUEST_URL}/cancel` });
  });

  it.each([
    ['status 404', json(404, { status: 'NOT_FOUND' })],
    ['another status 400', json(400, { detail: 'free text' })],
    ['status 500', json(500, {})],
    ['a cut connection', cut],
  ])('can be asked again after %s', async (_name, handler) => {
    fal.on('cancel', handler);

    expect((await errorOf(provider.cancel(job))).kind).toBe('unavailable');
  });
});

describe('the time limits', () => {
  /** The limits that were asked for. The one of a cancel is over at once, so nobody waits for it. */
  let limits: number[];

  beforeEach(() => {
    limits = [];
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      limits.push(ms);
      return timeout(ms === CANCEL_TIMEOUT_MS ? 100 : ms);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each<[string, Parameters<FakeFal['on']>[1]]>([
    ['without an answer', () => undefined],
    [
      'whose answer never ends',
      (response) => {
        response.writeHead(200, { 'Content-Type': 'application/json' });
        response.write('{"status":');
      },
    ],
  ])('end a cancel %s after 5 seconds', async (_name, handler) => {
    fal.on('cancel', handler);

    expect(await errorOf(provider.cancel(job))).toMatchObject({
      kind: 'unavailable',
      reason: 'no_answer',
    });
    expect(limits).toEqual([5_000]);
  });

  it('give every other request 60 seconds', async () => {
    const submitted = await provider.submit(request);
    await provider.getStatus(submitted);
    await provider.fetchResult(submitted);

    // The last one is the download.
    expect(limits).toEqual(Array.from({ length: 4 }, () => REQUEST_TIMEOUT_MS));
    expect(REQUEST_TIMEOUT_MS).toBe(60_000);
  });
});

describe('FalAnimationProvider', () => {
  it('sends the key to the queue of fal and not to the host of the file', async () => {
    const submitted = await provider.submit(request);
    await provider.getStatus(submitted);
    await provider.fetchResult(submitted);
    await provider.cancel(submitted);

    expect(fal.requests.map(({ route }) => route)).toEqual([
      ...['submit', 'status', 'result', 'file', 'cancel'],
    ]);
    for (const { route, url, headers } of fal.requests) {
      const isQueue = new URL(url).host === 'queue.fal.run';
      expect(isQueue).toBe(route !== 'file');
      expect(headers.authorization).toBe(isQueue ? `Key ${KEY}` : undefined);
    }
  });

  it.each(FAL_MODEL_IDS)('asks about a job at its own model, %s', async (model) => {
    const app = FAL_MODELS[model].endpoint.split('/').slice(0, 2).join('/');
    const own = { ...job, model };

    await provider.getStatus(own);
    await provider.fetchResult(own);
    await provider.cancel(own);

    const base = `https://queue.fal.run/${app}/requests/${job.id}`;
    expect(fal.requests.map(({ url }) => url)).toEqual([
      ...[`${base}/status`, base, FILE_URL, `${base}/cancel`],
    ]);
  });

  it.each([
    ['another model', { ...job, model: 'kling' }],
    ['no model', { ...job, model: null }],
    ['an id that would change the address', { ...job, id: '../../other' }],
  ])('asks nothing about a job with %s', async (_name, foreign) => {
    for (const method of ['getStatus', 'fetchResult', 'cancel'] as const) {
      expect((await errorOf(provider[method](foreign))).kind).toBe('unavailable');
    }
    expect(fal.requests).toEqual([]);
  });

  it('gives every request a time limit and refuses redirects', async () => {
    const fetch = vi.fn(fal.fetch);
    provider = new FalAnimationProvider(KEY, fetch);

    await provider.fetchResult(await provider.submit(request));

    expect(fetch).toHaveBeenCalledTimes(3);
    for (const [, init] of fetch.mock.calls) {
      expect(init?.redirect).toBe('error');
      expect(init?.signal).toBeInstanceOf(AbortSignal);
    }
  });
});
