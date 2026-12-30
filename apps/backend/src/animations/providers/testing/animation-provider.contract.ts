import { inspect } from 'node:util';

import { afterEach, describe, expect, it } from 'vitest';

import {
  type AnimationJob,
  type AnimationJobStatus,
  type AnimationProvider,
  AnimationProviderError,
  type AnimationRequest,
  isMp4,
} from '../animation.provider.js';

/**
 * How the jobs of a provider end in one test.
 * - `works`: with a clip.
 * - `fails`: the provider says that it failed.
 * - `no-result`: "completed", but there is no clip.
 * - `runs`: not at all, until they are canceled.
 */
export type ContractScenario = 'works' | 'fails' | 'no-result' | 'runs';

export interface ContractSetup {
  provider: AnimationProvider;
  /** One that the provider takes, with a prompt that no error may repeat. */
  request: AnimationRequest & { prompt: string };
}

export interface ContractHarness {
  setup(scenario: ContractScenario): Promise<ContractSetup> | ContractSetup;
  cleanup?(): Promise<void>;
}

const isFinal = ({ state }: AnimationJobStatus) => state !== 'queued' && state !== 'processing';

/** Ends with the time limit of the test when the job never does. */
async function waitForEnd(
  provider: AnimationProvider,
  job: AnimationJob,
): Promise<AnimationJobStatus> {
  for (;;) {
    const status = await provider.getStatus(job);
    if (isFinal(status)) return status;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

async function errorOf(promise: Promise<unknown>): Promise<AnimationProviderError> {
  const error = await promise.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(AnimationProviderError);
  return error as AnimationProviderError;
}

/** What every `AnimationProvider` must do. Each adapter calls this from a test file of its own. */
export function describeAnimationProvider(
  name: string,
  harness: ContractHarness,
  timeout = 5_000,
): void {
  describe(`${name} keeps the contract of AnimationProvider`, { timeout }, () => {
    afterEach(() => harness.cleanup?.());

    it('makes a clip, and gives it again when asked twice', async () => {
      const { provider, request } = await harness.setup('works');

      const job = await provider.submit(request);
      expect(job.id).toMatch(/\S/);
      expect(job.model).toBe(request.model);
      expect(await waitForEnd(provider, job)).toEqual({ state: 'completed' });

      const first = await provider.fetchResult(job);
      expect(isMp4(first.video)).toBe(true);
      if (first.billedCostUsd !== null) expect(first.billedCostUsd).toBeGreaterThanOrEqual(0);
      // What may be started again must be free, every time.
      if (provider.canRestart) expect(first.billedCostUsd).toBe(0);
      expect(await provider.fetchResult(job)).toEqual(first);
    });

    it('makes two jobs from two equal requests', async () => {
      const { provider, request } = await harness.setup('works');

      const jobs = [await provider.submit(request), await provider.submit(request)];

      expect(jobs[0]?.id).not.toBe(jobs[1]?.id);
      for (const job of jobs) await waitForEnd(provider, job);
    });

    it('goes on with a job that was stored as JSON', async () => {
      const { provider, request } = await harness.setup('works');
      const job = await provider.submit(request);

      const stored = JSON.parse(JSON.stringify(job)) as AnimationJob;

      expect(await waitForEnd(provider, stored)).toEqual({ state: 'completed' });
      expect(isMp4((await provider.fetchResult(stored)).video)).toBe(true);
    });

    it('never gives an empty clip when the job is completed without a result', async () => {
      const { provider, request } = await harness.setup('no-result');
      const job = await provider.submit(request);
      expect(await waitForEnd(provider, job)).toEqual({ state: 'completed' });

      const error = await errorOf(provider.fetchResult(job));

      expect(['failed', 'unavailable']).toContain(error.kind);
      expect(inspect(error)).not.toContain(request.prompt);
    });

    it('says why a job failed', async () => {
      const { provider, request } = await harness.setup('fails');
      const job = await provider.submit(request);

      const status = await waitForEnd(provider, job);
      expect(status).toEqual({
        state: 'failed',
        reason: expect.stringMatching(/^[\w.]{1,60}$/) as string,
      });

      const error = await errorOf(provider.fetchResult(job));
      expect(error.kind).toBe('failed');
      expect(inspect([status, error])).not.toContain(request.prompt);
    });

    it('cancels a running job, which then has no clip', async () => {
      const { provider, request } = await harness.setup('runs');
      const job = await provider.submit(request);
      expect(isFinal(await provider.getStatus(job))).toBe(false);

      expect(['canceled', 'requested']).toContain(await provider.cancel(job));

      expect(await waitForEnd(provider, job)).toEqual({ state: 'canceled' });
      await errorOf(provider.fetchResult(job));
    });

    it('says that it is too late to cancel a finished job', async () => {
      const { provider, request } = await harness.setup('works');
      const job = await provider.submit(request);
      await waitForEnd(provider, job);

      expect(await provider.cancel(job)).toBe('finished');
    });
  });
}
