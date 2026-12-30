import type { AnimationPreset } from '@repo/trpc/schemas';

export type AnimationProviderName = 'mock' | 'ffmpeg' | 'fal';

/** What a loop is made from. */
export interface AnimationRequest {
  /** The stored photo, in any format that sharp reads. */
  image: Buffer;
  preset: AnimationPreset;
  /** The user's own text, only with `custom_prompt`. Private: it must not get into errors or logs. */
  prompt: string | null;
  /**
   * The model the price was reserved for. Part of the request, not read from the setting, because the
   * setting can change while a loop waits in the queue. Null for a provider without models.
   */
  model: string | null;
}

/**
 * A job that a provider has taken: the columns `provider_job_id` and `model` of `animation`. Together
 * with the name of the provider this is all another process needs to go on with it, with two exceptions:
 * only the process that submitted a job of ffmpeg knows it, and only the process that canceled a job of
 * the mock knows about the cancel.
 */
export interface AnimationJob {
  id: string;
  model: string | null;
}

/**
 * `completed` means that the provider has stopped working, not that there is a clip: only
 * `fetchResult` proves that.
 */
export type AnimationJobStatus =
  | { state: 'queued' | 'processing' | 'completed' | 'canceled' }
  | { state: 'failed'; reason: string };

export interface AnimationResult {
  /** An MP4 file. */
  video: Buffer;
  /** Null: unknown, which is not the same as 0. */
  billedCostUsd: number | null;
}

/**
 * - `canceled`: the job does not run.
 * - `requested`: it may still finish.
 * - `finished`: too late.
 *
 * None of them says that nothing is billed.
 */
export type CancelOutcome = 'canceled' | 'requested' | 'finished';

/**
 * Who makes the clips (strategy pattern, like `StorageProvider`). Every adapter passes the same tests:
 * `testing/animation-provider.contract.ts`. All methods fail with an `AnimationProviderError`.
 */
export interface AnimationProvider {
  readonly name: AnimationProviderName;
  /**
   * Whether the same loop may be submitted again when its job was lost. Only for a provider that costs
   * nothing: a lost paid request may still run and be billed.
   */
  readonly canRestart: boolean;
  /**
   * Whether every clip closes by itself and has the shape of the photo. The clips of the others are cut
   * to that shape, checked for a hard cut, and their end is blended into their start.
   */
  readonly makesLoops: boolean;
  /** Hands the job over, exactly once. Fails as `refused` or `unknown`. */
  submit(request: AnimationRequest): Promise<AnimationJob>;
  /** Free, so it can be asked again. Fails as `unavailable`. */
  getStatus(job: AnimationJob): Promise<AnimationJobStatus>;
  /** Free, so it can be asked again. Fails as `unavailable` or `failed`, also after `completed`. */
  fetchResult(job: AnimationJob): Promise<AnimationResult>;
  /** Fails as `unavailable`. */
  cancel(job: AnimationJob): Promise<CancelOutcome>;
}

/**
 * - `refused` (`submit`): the provider surely did not take the request.
 * - `unknown` (`submit`): the answer was lost. Never send it again: it may run and be billed.
 * - `unavailable` (the others): ask again later. Only the caller's own time limit ends this.
 * - `failed` (`fetchResult`): there will be no clip.
 */
export type AnimationErrorKind = 'refused' | 'unknown' | 'unavailable' | 'failed';

const REASON = /^[\w.]{1,60}$/;

/** A reason that is safe to log and to store, or undefined for anything that looks like free text. */
export function safeReason(value: unknown): string | undefined {
  return typeof value === 'string' && REASON.test(value) ? value : undefined;
}

export class AnimationProviderError extends Error {
  /** A code for developers, never the text of an answer: that can quote the user's prompt. */
  readonly reason: string;
  /** Whether the same request may be sent again later. Only a refused one ever is. */
  readonly retryable: boolean;
  /** What the job cost although there is no clip. Null when that is unknown. */
  readonly billedCostUsd: number | null;

  constructor(
    readonly kind: AnimationErrorKind,
    reason: string,
    options: { retryable?: boolean; billedCostUsd?: number | null } = {},
  ) {
    const code = safeReason(reason) ?? 'no_reason';
    super(`Animation provider: ${kind} (${code})`);
    this.name = 'AnimationProviderError';
    this.reason = code;
    this.retryable = kind === 'refused' && (options.retryable ?? false);
    this.billedCostUsd = options.billedCostUsd ?? null;
  }
}

/** Every MP4 file starts with a box of the type `ftyp`. */
export function isMp4(file: Buffer): boolean {
  return file.length > 8 && file.toString('latin1', 4, 8) === 'ftyp';
}
