import { randomUUID } from 'node:crypto';

import { isFalPreset } from './animation-presets.js';
import {
  type AnimationJob,
  type AnimationJobStatus,
  type AnimationProvider,
  AnimationProviderError,
  type AnimationRequest,
  type AnimationResult,
  type CancelOutcome,
} from './animation.provider.js';
import { MOCK_CLIP } from './mock-clip.js';

/** How long `test:slow` takes. */
export const MOCK_SLOW_MS = 10_000;
/** What the mock claims to bill for a style that costs money with the real providers. */
export const MOCK_BILL_USD = 0.25;

/**
 * Words in the prompt of `custom_prompt` that change what happens (`e2e/acceptance/epic-b.md`).
 * `test:lost` is not in that file: completed, but the result never arrives, as fal once did (T-B.1).
 */
const WORD = /(?<![\w:-])test:(slow|fail|hiccup|hang|lost)(?![\w:-])/;
/** `test:fail-once` depends on the user, so `AnimationsService.create` looks for it, not the mock. */
const FAIL_ONCE = /(?<![\w:-])test:fail-once(?![\w:-])/;
/** The model of a loop that the mock lets fail, whatever its prompt says. */
export const MOCK_FAIL_MODEL = 'test_fail';

/** Whether the first loop of a user with this prompt fails at the mock. */
export const failsOnce = (prompt: string): boolean => FAIL_ONCE.test(prompt);

const JOB_ID = /^mock_(ok|slow|fail|hiccup|hang|lost)_(paid|free)_(\d{1,15})_[\da-f-]{36}$/;

interface MockJob {
  word: string;
  isPaid: boolean;
  startedAt: number;
}

/**
 * Makes the same small clip from every photo, at once, for nothing: for tests, CI and development.
 * What a job does is part of its id, so another process sees the same job, for example after a restart.
 * But only the process that canceled a job knows about that: for any other one the job goes on.
 */
export class MockAnimationProvider implements AnimationProvider {
  readonly name = 'mock';
  /** It is free, but it stands for a provider that is not, so tests with it see the rules for money. */
  readonly canRestart = false;
  /** Its clip closes, but it has a shape of its own. So tests with it take the whole way of a paid clip. */
  readonly makesLoops = false;
  private readonly canceled = new Set<string>();
  private readonly hiccuped = new Set<string>();

  constructor(private readonly now: () => number = Date.now) {}

  submit({ preset, prompt, model }: AnimationRequest): Promise<AnimationJob> {
    const ownWord = preset === 'custom_prompt' ? WORD.exec(prompt ?? '')?.[1] : undefined;
    const word = model === MOCK_FAIL_MODEL ? 'fail' : ownWord;
    const price = isFalPreset(preset) ? 'paid' : 'free';
    const id = ['mock', word ?? 'ok', price, this.now(), randomUUID()].join('_');
    return Promise.resolve({ id, model });
  }

  // What a promise's own function throws becomes its rejection.
  getStatus({ id }: AnimationJob): Promise<AnimationJobStatus> {
    return new Promise((resolve) => resolve(this.askStatus(id)));
  }

  fetchResult({ id }: AnimationJob): Promise<AnimationResult> {
    return new Promise((resolve) => resolve(this.resultOf(id)));
  }

  cancel({ id }: AnimationJob): Promise<CancelOutcome> {
    const { state } = this.statusOf(id);
    if (state === 'completed' || state === 'failed') return Promise.resolve('finished');
    this.canceled.add(id);
    return Promise.resolve('canceled');
  }

  private askStatus(id: string): AnimationJobStatus {
    if (parseId(id)?.word === 'hiccup' && !this.hiccuped.has(id)) {
      this.hiccuped.add(id);
      throw new AnimationProviderError('unavailable', 'test_hiccup');
    }
    return this.statusOf(id);
  }

  private resultOf(id: string): AnimationResult {
    const status = this.statusOf(id);
    if (status.state === 'failed') throw new AnimationProviderError('failed', status.reason);
    if (status.state === 'canceled') throw new AnimationProviderError('failed', 'canceled');
    if (status.state !== 'completed') throw new AnimationProviderError('unavailable', 'not_ready');
    const job = parseId(id);
    if (job?.word === 'lost') throw new AnimationProviderError('unavailable', 'test_lost');
    return { video: Buffer.from(MOCK_CLIP), billedCostUsd: job?.isPaid ? MOCK_BILL_USD : 0 };
  }

  private statusOf(id: string): AnimationJobStatus {
    const job = parseId(id);
    if (!job) return { state: 'failed', reason: 'unknown_job' };
    if (this.canceled.has(id)) return { state: 'canceled' };
    if (job.word === 'fail') return { state: 'failed', reason: 'test_fail' };
    const isRunning =
      job.word === 'hang' || (job.word === 'slow' && this.now() - job.startedAt < MOCK_SLOW_MS);
    return { state: isRunning ? 'processing' : 'completed' };
  }
}

function parseId(id: string): MockJob | undefined {
  const [, word, price, startedAt] = JOB_ID.exec(id) ?? [];
  if (word === undefined) return undefined;
  return { word, isPaid: price === 'paid', startedAt: Number(startedAt) };
}
