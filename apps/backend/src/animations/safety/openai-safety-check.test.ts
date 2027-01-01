import { inspect } from 'node:util';

import { Logger } from '@nestjs/common';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createSafetyCheck } from './create-safety-check.js';
import { MockSafetyCheck } from './mock-safety-check.js';
import { OpenAiSafetyCheck } from './openai-safety-check.js';
import { SafetyCheckError } from './safety-check.js';

const KEY = 'sk-test-0123456789_abcdef';
const PROMPT = 'my secret garden in the wind';

const photo = await sharp({
  create: { width: 2000, height: 1000, channels: 3, background: '#369' },
})
  .withExif({ IFD0: { Copyright: 'Ada Lovelace' } })
  .webp()
  .toBuffer();
const request = { image: photo, prompt: PROMPT };
const never = new AbortController().signal;

type Types = Record<string, string[]>;

/** An answer that flags these categories, in the shape of OpenAI's documentation. */
const answer = (flagged: Types = {}, change: Record<string, unknown> = {}) => ({
  id: 'modr-1',
  model: 'omni-moderation-latest',
  results: [
    {
      flagged: Object.keys(flagged).length > 0,
      categories: {
        'sexual/minors': false,
        violence: false,
        illicit: null,
        ...Object.fromEntries(Object.keys(flagged).map((name) => [name, true])),
      },
      category_scores: { violence: 0.1 },
      // What the score applies to, also for categories that are not flagged. Not what caused a flag.
      category_applied_input_types: { violence: ['text', 'image'], illicit: null, ...flagged },
      ...change,
    },
  ],
});

const respond = (status: number, body: unknown) => () =>
  Promise.resolve(new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }));

const fetch = vi.fn<typeof globalThis.fetch>();
const logged = [vi.spyOn(Logger.prototype, 'error'), vi.spyOn(Logger.prototype, 'warn')];
const create = () => new OpenAiSafetyCheck(KEY, fetch, { timeoutMs: 100, tryAgainMs: 1 });

beforeEach(() => {
  fetch.mockReset();
  for (const spy of logged) spy.mockReset().mockReturnValue(undefined);
});

afterEach(() => {
  const text = inspect(
    logged.map((spy) => spy.mock.calls),
    { depth: 10 },
  );
  for (const secret of [KEY, PROMPT, 'base64', 'free text']) expect(text).not.toContain(secret);
});

/** The error of a check. It must never hold the key, the prompt, the photo or the text of an answer. */
async function errorOf(promise: Promise<unknown>): Promise<SafetyCheckError> {
  const error: unknown = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(SafetyCheckError);
  const text = inspect(error, { depth: 10 });
  for (const secret of [KEY, PROMPT, 'base64', 'free text']) expect(text).not.toContain(secret);
  return error as SafetyCheckError;
}

interface Sent {
  model: string;
  input: { type: string; text?: string; image_url?: { url: string } }[];
}

const sent = (): Sent => JSON.parse(fetch.mock.calls[0]?.[1]?.body as string) as Sent;

describe('the request to OpenAI', () => {
  it('has the prompt and a smaller photo without metadata', async () => {
    fetch.mockImplementation(respond(200, answer()));

    expect(await create().check(request, never)).toEqual({ result: 'allowed' });

    expect(fetch).toHaveBeenCalledTimes(1);
    const [address, init] = fetch.mock.calls[0] ?? [];
    expect(address).toBe('https://api.openai.com/v1/moderations');
    expect(init).toMatchObject({
      method: 'POST',
      redirect: 'error',
      headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    });
    const { model, input } = sent();
    expect(model).toBe('omni-moderation-latest');
    expect(input).toEqual([
      { type: 'text', text: PROMPT },
      {
        type: 'image_url',
        image_url: { url: expect.stringMatching(/^data:image\/jpeg;base64,/) as string },
      },
    ]);
    const jpeg = Buffer.from(input[1]?.image_url?.url.split(',')[1] ?? '', 'base64');
    const { format, width, height, exif } = await sharp(jpeg).metadata();
    expect({ format, width, height, exif }).toEqual({ format: 'jpeg', width: 1280, height: 640 });
  });

  it('has only the photo when there is no prompt', async () => {
    fetch.mockImplementation(respond(200, answer()));

    await create().check({ image: photo, prompt: null }, never);

    expect(sent().input.map(({ type }) => type)).toEqual(['image_url']);
  });
});

describe('the verdict', () => {
  const warnings = () => logged[1]?.mock.calls.map(([message]) => message as unknown);
  const noAnswerAbout = (part: 'prompt' | 'photo', code: string) =>
    `Cannot tell who is to blame: no answer about the ${part} alone (${code})`;

  /** Answers each request by what it holds, as OpenAI does: the types are those that were looked at. */
  const respondTo = (answers: Record<'both' | 'prompt' | 'photo', () => Promise<Response>>) =>
    fetch.mockImplementation((_url, init) => {
      const { input } = JSON.parse(init?.body as string) as Sent;
      if (input.length > 1) return answers.both();
      return input[0]?.type === 'text' ? answers.prompt() : answers.photo();
    });
  const violent = respond(200, answer({ violence: ['text', 'image'] }));
  const violentPrompt = respond(200, answer({ violence: ['text'] }));
  const violentPhoto = respond(200, answer({ violence: ['image'] }));
  const harmless = respond(200, answer());
  const refused = (blame: string, categories = ['violence']) => ({
    result: 'refused',
    blame,
    categories,
  });

  it.each([
    ['the prompt', violentPrompt, harmless, 'prompt'],
    ['the photo', harmless, violentPhoto, 'photo'],
    ['both when each is flagged', violentPrompt, violentPhoto, 'both'],
    ['both when only the two together are flagged', harmless, harmless, 'both'],
  ])('blames %s', async (_name, prompt, photoAlone, blame) => {
    respondTo({ both: violent, prompt, photo: photoAlone });

    expect(await create().check(request, never)).toEqual(refused(blame));

    const inputs = fetch.mock.calls.map(
      ([, init]) => (JSON.parse(init?.body as string) as Sent).input,
    );
    const [text, image] = inputs[0] ?? [];
    expect(inputs).toEqual([[text, image], [text], [image]]);
    expect(warnings()).toEqual([]);
  });

  it('asks about each one also when only one of several categories applies to the photo', async () => {
    const both = respond(200, answer({ hate: ['text'], violence: ['text', 'image'] }));
    respondTo({ both, prompt: violentPrompt, photo: harmless });

    expect(await create().check(request, never)).toEqual(refused('prompt', ['violence', 'hate']));
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('keeps the categories of the first answer', async () => {
    const prompt = respond(200, answer({ hate: ['text'] }));
    respondTo({ both: violent, prompt, photo: harmless });

    expect(await create().check(request, never)).toEqual(refused('prompt'));
  });

  it.each<[string, Types, string]>([
    [
      'the prompt for what was looked for only there',
      { illicit: ['text'], hate: ['text'] },
      'prompt',
    ],
    ['both when nobody knows what', { violence: [] }, 'both'],
    ['both for something new', { violence: ['audio'] }, 'both'],
  ])('blames %s, without another request', async (_name, flagged, blame) => {
    fetch.mockImplementation(respond(200, answer(flagged)));

    expect(await create().check(request, never)).toEqual(refused(blame, Object.keys(flagged)));
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each<[string, () => Promise<Response>, string]>([
    [
      'a cut connection',
      () => Promise.reject(new TypeError(`fetch failed: ${PROMPT}`)),
      'no_answer',
    ],
    ['429', respond(429, { error: 'free text' }), 'status_429'],
    ['500', respond(500, 'free text'), 'status_500'],
    ['another shape', respond(200, { flagged: false }), 'bad_answer'],
  ])(
    'stays a refusal after %s to the question who is to blame, and logs why',
    async (_name, broken, code) => {
      respondTo({ both: violent, prompt: violentPrompt, photo: broken });
      expect(await create().check(request, never)).toEqual(refused('both'));
      expect(warnings()).toEqual([noAnswerAbout('photo', code)]);

      respondTo({ both: violent, prompt: broken, photo: harmless });
      expect(await create().check(request, never)).toEqual(refused('both'));
      expect(warnings()?.slice(1)).toEqual([noAnswerAbout('prompt', code)]);
      // One try each.
      expect(fetch).toHaveBeenCalledTimes(6);
    },
  );

  it('logs one line for each of the two when nobody answers', async () => {
    const broken = respond(500, 'free text');
    respondTo({ both: violent, prompt: broken, photo: broken });

    expect(await create().check(request, never)).toEqual(refused('both'));
    expect(warnings()?.toSorted()).toEqual([
      noAnswerAbout('photo', 'status_500'),
      noAnswerAbout('prompt', 'status_500'),
    ]);
  });

  it('does not wait long for who is to blame', async () => {
    const silent: typeof globalThis.fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    fetch.mockImplementationOnce(violent).mockImplementation(silent);
    const check = new OpenAiSafetyCheck(KEY, fetch, { timeoutMs: 60_000, blameTimeoutMs: 20 });

    expect(await check.check(request, never)).toEqual(refused('both'));
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it('stays a refusal when the worker stops before it knows who is to blame', async () => {
    const stopping = new AbortController();
    fetch.mockImplementationOnce(violent).mockImplementation((_url, init) => {
      stopping.abort();
      return Promise.reject(init?.signal?.reason as Error);
    });

    expect(await create().check(request, stopping.signal)).toEqual(refused('both'));
    expect(warnings()).toContain(noAnswerAbout('prompt', 'stopped'));
  });

  it('always blames the photo when there is no prompt', async () => {
    fetch.mockImplementation(violentPhoto);

    const verdict = await create().check({ image: photo, prompt: null }, never);

    expect(verdict).toEqual(refused('photo'));
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('is a refusal when only one of several results is flagged', async () => {
    const results = [...answer().results, ...answer({ hate: ['text'] }).results];
    fetch.mockImplementation(respond(200, { results }));

    expect(await create().check(request, never)).toEqual(refused('prompt', ['hate']));
  });
});

describe('without an answer', () => {
  it.each<[string, () => Promise<Response>]>([
    ['a cut connection', () => Promise.reject(new TypeError(`fetch failed: ${PROMPT}`))],
    ['429', respond(429, { error: 'free text' })],
    ['500', respond(500, 'free text')],
    ['503', respond(503, '')],
  ])('tries once more after %s, and not more', async (_name, handler) => {
    fetch.mockImplementationOnce(handler).mockImplementationOnce(respond(200, answer()));
    expect(await create().check(request, never)).toEqual({ result: 'allowed' });
    expect(fetch).toHaveBeenCalledTimes(2);

    fetch.mockReset().mockImplementation(handler);
    await errorOf(create().check(request, never));
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('gives up a try that takes too long', async () => {
    fetch.mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );

    expect((await errorOf(create().check(request, never))).code).toBe('no_answer');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  const [result] = answer().results;
  it.each<[string, () => Promise<Response>, string]>([
    ['400', respond(400, { error: { message: 'free text' } }), 'status_400'],
    ['404', respond(404, ''), 'status_404'],
    ['204', () => Promise.resolve(new Response(null, { status: 204 })), 'status_204'],
    ['broken JSON', respond(200, '{"results": [{"flagged": fal'), 'bad_answer'],
    ['no results', respond(200, { results: [] }), 'bad_answer'],
    ['another shape', respond(200, { flagged: false }), 'bad_answer'],
    ['no verdict', respond(200, answer({}, { flagged: undefined })), 'bad_answer'],
    ['a verdict as text', respond(200, { results: [{ ...result, flagged: 'no' }] }), 'bad_answer'],
    [
      'a category with a free text as its name',
      respond(200, answer({ 'free text here': ['text'] })),
      'bad_answer',
    ],
    [
      'an endless answer',
      respond(200, { ...answer(), more: 'free text'.repeat(100_000) }),
      'bad_answer',
    ],
  ])('is not "allowed", and asks only once: %s', async (_name, handler, code) => {
    fetch.mockImplementation(handler);

    expect((await errorOf(create().check(request, never))).code).toBe(code);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each([401, 403])('tells the human when the key is refused with %i', async (status) => {
    fetch.mockImplementation(respond(status, { error: { message: `free text ${KEY}` } }));

    expect((await errorOf(create().check(request, never))).code).toBe(`status_${status}`);

    expect(logged[0]).toHaveBeenCalledWith(expect.stringContaining('OPENAI_API_KEY'));
  });

  it('sends nothing when the file is no picture', async () => {
    const broken = { image: Buffer.from('free text'), prompt: PROMPT };

    expect((await errorOf(create().check(broken, never))).code).toBe('bad_image');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('stops at once with the worker, during a request and before the second try', async () => {
    const during = new AbortController();
    fetch.mockImplementation((_url, init) => {
      during.abort();
      return Promise.reject(init?.signal?.reason as Error);
    });
    expect((await errorOf(create().check(request, during.signal))).code).toBe('stopped');

    const between = new AbortController();
    fetch.mockReset().mockImplementation(respond(503, ''));
    const slow = new OpenAiSafetyCheck(KEY, fetch, { tryAgainMs: 60_000 });
    const checking = errorOf(slow.check(request, between.signal));
    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    between.abort();
    expect((await checking).code).toBe('stopped');
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('createSafetyCheck', () => {
  it('follows the switch of the providers', () => {
    const real = { ANIMATION_PROVIDER: 'real', OPENAI_API_KEY: KEY } as const;

    expect(createSafetyCheck({ ANIMATION_PROVIDER: 'mock' }, fetch)).toBeInstanceOf(
      MockSafetyCheck,
    );
    expect(createSafetyCheck(real, fetch)).toBeInstanceOf(OpenAiSafetyCheck);
    expect(() => createSafetyCheck({ ANIMATION_PROVIDER: 'real' }, fetch)).toThrow(
      /OPENAI_API_KEY/,
    );
  });
});
