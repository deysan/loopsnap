import { TimeoutError, withTimeout } from '../../common/with-timeout.js';
import {
  type AnimationJob,
  type AnimationProvider,
  AnimationProviderError,
  type AnimationResult,
} from './animation.provider.js';

/** For the last question. A clip that is ready must also be downloaded in this time. */
const LAST_ANSWER_MS = 15_000;

export interface WaitOptions {
  /** On the clock of `now`. The last question comes at the deadline, or at once when it is over. */
  deadline: number;
  /** How long the last answer may take. */
  lastAnswerMs?: number;
  /** How long to ask for the bill of a failed job, at most until the deadline. Without it, until then. */
  billWaitMs?: number;
  askEveryMs: number;
  now: () => number;
  sleep: (ms: number, signal?: AbortSignal) => Promise<unknown>;
  /** Asked before every question to the provider. `false` ends the waiting. */
  isWanted?: () => Promise<boolean>;
  /** Ends the waiting: `waitForResult` rejects with its reason. */
  signal?: AbortSignal;
}

/** A bill is null while it is unknown, which is not the same as 0. */
export type WaitOutcome =
  | { state: 'succeeded'; result: AnimationResult }
  | { state: 'failed'; reason: string; billedCostUsd: number | null }
  /** With a `failure` the job has failed, and only its bill never came. */
  | { state: 'timed_out'; failure?: string; billedCostUsd: number | null }
  | { state: 'unwanted' };

/**
 * Asks a provider about a job until there is a clip, a failure with its bill, or the deadline.
 * Asking is free, so a lost answer is asked for again. It asks at least once, also after the deadline:
 * the clip may have become ready while nobody waited for it, and it is paid for.
 */
export async function waitForResult(
  provider: AnimationProvider,
  job: AnimationJob,
  {
    deadline,
    lastAnswerMs = LAST_ANSWER_MS,
    billWaitMs = Infinity,
    askEveryMs,
    now,
    sleep,
    isWanted,
    signal,
  }: WaitOptions,
): Promise<WaitOutcome> {
  /** With a `failure` the job has failed, and until `end` only its bill is asked for. */
  const known: { failure?: string; end: number } = { end: deadline };
  let billedCostUsd: number | null = null;

  const ask = async (): Promise<WaitOutcome | undefined> => {
    if (known.failure === undefined) {
      const status = await provider.getStatus(job);
      if (status.state === 'queued' || status.state === 'processing') return undefined;
      if (status.state === 'completed') {
        return { state: 'succeeded', result: await provider.fetchResult(job) };
      }
      known.failure = status.state === 'failed' ? status.reason : 'canceled';
      known.end = Math.min(deadline, now() + billWaitMs);
      return undefined;
    }
    const bill = await billOfFailure(provider, job);
    return { state: 'failed', reason: known.failure, billedCostUsd: bill };
  };

  for (;;) {
    signal?.throwIfAborted();
    if (isWanted && !(await isWanted())) return { state: 'unwanted' };
    const hadFailed = known.failure !== undefined;
    const timeLeft = known.end - now();
    try {
      // An answer can take longer than the time that is left.
      const outcome = await withTimeout(
        orAborted(ask(), signal),
        timeLeft > 0 ? timeLeft : lastAnswerMs,
      );
      if (outcome) return outcome;
    } catch (error) {
      signal?.throwIfAborted();
      if (error instanceof AnimationProviderError) {
        const { kind, reason } = error;
        if (kind === 'failed')
          return { state: 'failed', reason, billedCostUsd: error.billedCostUsd };
        billedCostUsd = error.billedCostUsd ?? billedCostUsd;
      } else if (!(error instanceof TimeoutError)) {
        throw error;
      }
    }
    // Its first question about the bill comes at once, also after the deadline.
    if (!hadFailed && known.failure !== undefined) continue;
    if (timeLeft <= 0) return { state: 'timed_out', failure: known.failure, billedCostUsd };
    await sleep(Math.max(0, Math.min(askEveryMs, known.end - now())), signal);
  }
}

/** A failed job can have a bill, too, and only its result has it. */
async function billOfFailure(
  provider: AnimationProvider,
  job: AnimationJob,
): Promise<number | null> {
  try {
    return (await provider.fetchResult(job)).billedCostUsd;
  } catch (error) {
    if (!(error instanceof AnimationProviderError)) throw error;
    // Without a bill, a lost answer says nothing: ask again.
    if (error.kind !== 'failed' && error.billedCostUsd === null) throw error;
    return error.billedCostUsd;
  }
}

async function orAborted<T>(work: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return work;
  let onAbort = () => {};
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(new Error('aborted'));
    // No event comes any more for a signal that is already aborted.
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
    return await Promise.race([work, aborted]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}
