import { describe, expect, it, vi } from 'vitest';

import {
  type AnimationJobStatus,
  type AnimationProvider,
  AnimationProviderError,
  type AnimationResult,
} from './animation.provider.js';
import { waitForResult, type WaitOptions } from './wait-for-result.js';

const JOB = { id: 'job-1', model: null };
const RESULT: AnimationResult = { video: Buffer.from('clip'), billedCostUsd: 0.25 };

const unavailable = (billedCostUsd: number | null = null) =>
  new AnimationProviderError('unavailable', 'no_answer', { billedCostUsd });
const failed = (billedCostUsd: number | null = null) =>
  new AnimationProviderError('failed', 'no_file', { billedCostUsd });

/** Gives the answers one after the other, and the last one again and again. An error is thrown. */
function answers<T>(...list: (T | Error)[]) {
  let next = 0;
  return vi.fn(() => {
    const answer = list[Math.min(next, list.length - 1)] as T | Error;
    next += 1;
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  });
}

function setup(
  statuses: (AnimationJobStatus | Error)[],
  results: (AnimationResult | Error)[] = [RESULT],
) {
  const getStatus = answers(...statuses);
  const fetchResult = answers(...results);
  const provider = { getStatus, fetchResult } as Partial<AnimationProvider> as AnimationProvider;
  let time = 1_000;
  const sleep = vi.fn((ms: number) => Promise.resolve((time += ms)));
  const wait = (options: Partial<WaitOptions> = {}) =>
    waitForResult(provider, JOB, {
      deadline: 11_000,
      askEveryMs: 3_000,
      now: () => time,
      sleep,
      ...options,
    });
  return { provider, getStatus, fetchResult, sleep, wait, now: () => time };
}

describe('waitForResult', () => {
  it('asks until the job is completed, and gives its clip', async () => {
    const { getStatus, sleep, wait } = setup([
      { state: 'queued' },
      { state: 'processing' },
      { state: 'completed' },
    ]);

    expect(await wait()).toEqual({ state: 'succeeded', result: RESULT });
    expect(getStatus).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([3_000, 3_000]);
  });

  it('asks again when an answer was lost', async () => {
    const { wait } = setup([unavailable(), { state: 'completed' }], [unavailable(), RESULT]);

    expect(await wait()).toEqual({ state: 'succeeded', result: RESULT });
  });

  it('ends at the deadline, also when "completed" has no result, and keeps a bill it saw', async () => {
    const lost = setup([{ state: 'completed' }], [unavailable(0.2), unavailable()]);
    expect(await lost.wait()).toEqual({ state: 'timed_out', billedCostUsd: 0.2 });
    // The last pause is shorter.
    expect(lost.now()).toBe(11_000);

    const hanging = setup([{ state: 'processing' }]);
    expect(await hanging.wait()).toEqual({ state: 'timed_out', billedCostUsd: null });
  });

  it('asks once when it starts after the deadline, as the clip may be ready', async () => {
    const ready = setup([{ state: 'completed' }]);
    expect(await ready.wait({ deadline: 500 })).toEqual({ state: 'succeeded', result: RESULT });

    const running = setup([{ state: 'processing' }]);
    expect(await running.wait({ deadline: 500 })).toEqual({
      state: 'timed_out',
      billedCostUsd: null,
    });
    expect(running.getStatus).toHaveBeenCalledTimes(1);
    expect(running.sleep).not.toHaveBeenCalled();
  });

  it('asks a last time at the deadline', async () => {
    const processing = { state: 'processing' } as const;
    // At 1, 4, 7, 10 and 11 seconds.
    const { getStatus, wait } = setup([
      ...Array.from({ length: 4 }, () => processing),
      { state: 'completed' },
    ]);

    expect(await wait()).toEqual({ state: 'succeeded', result: RESULT });
    expect(getStatus).toHaveBeenCalledTimes(5);
  });

  it('waits only a short time for the last answer', async () => {
    const { provider, wait } = setup([]);
    const getStatus = vi.fn(() => new Promise<never>(() => undefined));
    provider.getStatus = getStatus;

    const outcome = await wait({ deadline: 500, lastAnswerMs: 30 });

    expect(outcome).toEqual({ state: 'timed_out', billedCostUsd: null });
    expect(getStatus).toHaveBeenCalledTimes(1);
  });

  it('does not wait longer for an answer than until the deadline', async () => {
    const { provider, wait } = setup([]);
    provider.getStatus = () => new Promise(() => undefined);

    const outcome = await wait({
      now: Date.now,
      deadline: Date.now() + 30,
      lastAnswerMs: 30,
    });

    expect(outcome).toEqual({ state: 'timed_out', billedCostUsd: null });
  });

  it.each([
    ['in the answer to its result', [failed(0.1)], 0.1, 1],
    ['after a lost answer', [unavailable(), failed(0.1)], 0.1, 2],
    ['with a result after all', [RESULT], 0.25, 1],
    ['never, as its result says', [failed()], null, 1],
  ])('finds the bill of a failed job %s', async (_name, results, billedCostUsd, asked) => {
    const { getStatus, fetchResult, wait } = setup(
      [{ state: 'failed', reason: 'bad_input' }],
      results,
    );

    expect(await wait()).toEqual({ state: 'failed', reason: 'bad_input', billedCostUsd });
    expect(getStatus).toHaveBeenCalledTimes(1);
    expect(fetchResult).toHaveBeenCalledTimes(asked);
  });

  it('says that the job has failed when only its bill never came', async () => {
    const { wait } = setup([{ state: 'canceled' }], [unavailable()]);

    expect(await wait()).toEqual({ state: 'timed_out', failure: 'canceled', billedCostUsd: null });
  });

  it('asks for the bill of a failed job only as long as it may', async () => {
    const lost = setup([{ state: 'processing' }, { state: 'canceled' }], [unavailable()]);
    expect(await lost.wait({ deadline: 900_000, billWaitMs: 30_000 })).toEqual({
      state: 'timed_out',
      failure: 'canceled',
      billedCostUsd: null,
    });
    // It started at 1 second, and heard of the failure at 4 seconds.
    expect(lost.now()).toBe(34_000);

    const late = setup([{ state: 'canceled' }], [unavailable(), unavailable(), failed(0.1)]);
    expect(await late.wait({ deadline: 900_000, billWaitMs: 30_000 })).toEqual({
      state: 'failed',
      reason: 'canceled',
      billedCostUsd: 0.1,
    });
  });

  it('does not wait longer than that for an answer with the bill', async () => {
    const { provider, wait } = setup([{ state: 'canceled' }]);
    provider.fetchResult = () => new Promise(() => undefined);

    const outcome = await wait({
      now: Date.now,
      deadline: Date.now() + 60_000,
      billWaitMs: 30,
      lastAnswerMs: 30,
    });

    expect(outcome).toEqual({ state: 'timed_out', failure: 'canceled', billedCostUsd: null });
  });

  it('never waits for the bill until after the deadline', async () => {
    const { wait, now } = setup([{ state: 'canceled' }], [unavailable()]);

    await wait({ billWaitMs: 30_000 });

    expect(now()).toBe(11_000);
  });

  it('fails when the result says so', async () => {
    const { wait } = setup([{ state: 'completed' }], [failed(0.25)]);

    expect(await wait()).toEqual({ state: 'failed', reason: 'no_file', billedCostUsd: 0.25 });
  });

  it('ends when nobody wants the clip any more, before it asks', async () => {
    const { getStatus, wait } = setup([{ state: 'processing' }]);
    const isWanted = answers(true, false);

    expect(await wait({ isWanted })).toEqual({ state: 'unwanted' });
    expect(getStatus).toHaveBeenCalledTimes(1);
  });

  it('ends at once when it is aborted, also in the middle of a question', async () => {
    const { provider, wait } = setup([]);
    const controller = new AbortController();
    provider.getStatus = () => {
      setImmediate(() => controller.abort(new Error('stopped')));
      return new Promise(() => undefined);
    };

    await expect(wait({ signal: controller.signal })).rejects.toThrow('stopped');
    await expect(wait({ signal: controller.signal })).rejects.toThrow('stopped');
  });

  it('ends at once when it was aborted just before the question', { timeout: 1_000 }, async () => {
    const { provider, wait } = setup([]);
    const controller = new AbortController();
    provider.getStatus = () => new Promise(() => undefined);
    const isWanted = () => {
      controller.abort(new Error('stopped'));
      return Promise.resolve(true);
    };

    await expect(wait({ signal: controller.signal, isWanted })).rejects.toThrow('stopped');
  });

  it('passes an unknown error on', async () => {
    const { wait } = setup([new TypeError('a bug')]);

    await expect(wait()).rejects.toThrow('a bug');
  });
});
