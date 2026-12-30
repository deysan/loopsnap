import sharp from 'sharp';
import { z } from 'zod';

import { isFalPreset } from './animation-presets.js';
import {
  type AnimationJob,
  type AnimationJobStatus,
  type AnimationProvider,
  AnimationProviderError,
  type AnimationRequest,
  type AnimationResult,
  type CancelOutcome,
  isMp4,
  safeReason,
} from './animation.provider.js';
import { type FalModel, falModel, falPrompt } from './fal-models.js';
import { fillFrame } from './fill-frame.js';
import { openPhoto } from './photo.js';

export type Fetch = typeof globalThis.fetch;

// Constants, not settings: the key must not go anywhere else.
const QUEUE = 'https://queue.fal.run';
/** Where fal stores results. */
const FILE_HOST = /(^|\.)fal\.media$/;

/** Also for `submit`: the worker must be able to wait that long when it stops. */
export const REQUEST_TIMEOUT_MS = 60_000;
const MAX_ANSWER_BYTES = 1024 * 1024;
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
/** Longest edge of the photo we send. The clips are 720p, so more is only a bigger request. */
const MAX_PHOTO_EDGE = 1280;

/** With these, fal has surely not taken the request. Others, such as 408, prove nothing. */
const REFUSALS = new Set([400, 401, 402, 403, 404, 422, 429]);

const REQUEST_ID = /^[\w-]{1,100}$/;
/**
 * What the header with the billed units may look like. fal computes with floating-point numbers and
 * does not round them: `1.7999999999999998`.
 */
const BILLED_UNITS = /^\d{1,5}(\.\d{1,20})?$/;

const submittedSchema = z.object({ request_id: z.string().regex(REQUEST_ID) });
const statusSchema = z.object({
  status: z.enum(['IN_QUEUE', 'IN_PROGRESS', 'COMPLETED']),
  error: z.unknown().optional(),
  error_type: z.unknown().optional(),
});
const resultSchema = z.object({ video: z.object({ url: z.url() }) });
const cancelSchema = z.object({ status: z.literal('ALREADY_COMPLETED') });
/** Two shapes of a problem: a list of details from the model, or one type from the queue. */
const problemSchema = z.union([
  z.object({ detail: z.tuple([z.object({ type: z.string() })], z.unknown()) }),
  z.object({ error_type: z.string() }),
]);

interface Answer {
  status: number;
  headers: Headers;
  /** Undefined when it is not JSON. */
  body: unknown;
}

/**
 * Makes clips with the models of fal.ai (ADR 0011), through its queue:
 * https://fal.ai/docs/documentation/model-apis/inference/queue
 *
 * Without the SDK of fal: it repeats requests by itself, and here each one costs money. The text of an
 * answer never gets into an error, because it can quote the user's prompt.
 */
export class FalAnimationProvider implements AnimationProvider {
  readonly name = 'fal';
  readonly canRestart = false;
  readonly makesLoops = false;

  /** `fetch` is a parameter without a default, so that no test reaches fal by accident. */
  constructor(
    private readonly key: string,
    private readonly fetch: Fetch,
  ) {}

  async submit(request: AnimationRequest): Promise<AnimationJob> {
    const model = falModel(request.model);
    if (!model) throw new AnimationProviderError('refused', 'unknown_model');
    const body = JSON.stringify(await inputOf(request, model));

    let answer: Answer;
    try {
      answer = await this.call(`${QUEUE}/${model.endpoint}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Fal-Store-IO': '0', // keep no copy of the request
          'X-Fal-Object-Lifecycle-Preference': JSON.stringify({
            expiration_duration_seconds: 86_400,
          }),
          'X-Fal-No-Retry': '1',
          'x-app-fal-disable-fallback': 'true', // no other model, which could have another price
          'X-Fal-Request-Start-Timeout': '600',
        },
        body,
      });
    } catch {
      throw new AnimationProviderError('unknown', 'no_answer');
    }

    const { status } = answer;
    if (REFUSALS.has(status)) {
      throw new AnimationProviderError('refused', reasonOf(answer), { retryable: status === 429 });
    }
    const submitted = submittedSchema.safeParse(answer.body);
    if (status < 200 || status >= 300 || !submitted.success) {
      throw new AnimationProviderError('unknown', `status_${status}`);
    }
    return { id: submitted.data.request_id, model: request.model };
  }

  async getStatus(job: AnimationJob): Promise<AnimationJobStatus> {
    const answer = await this.ask(`${requestUrl(job)}/status`);
    const parsed = statusSchema.safeParse(answer.body);
    if (!isSuccess(answer) || !parsed.success) throw unavailable(`status_${answer.status}`);

    const { status, error, error_type: type } = parsed.data;
    if (status === 'IN_QUEUE') return { state: 'queued' };
    if (status === 'IN_PROGRESS') return { state: 'processing' };
    if (type === 'client_cancelled') return { state: 'canceled' };
    if (error || type) return { state: 'failed', reason: safeReason(type) ?? 'no_reason' };
    return { state: 'completed' };
  }

  async fetchResult(job: AnimationJob): Promise<AnimationResult> {
    const model = falModel(job.model);
    const answer = await this.ask(requestUrl(job));
    const billedCostUsd = model ? billOf(answer.headers, model) : null;
    const failed = (reason: string) =>
      new AnimationProviderError('failed', reason, { billedCostUsd });

    if (answer.status === 422) throw failed(reasonOf(answer));
    // Also "Request not found" after "completed": fal once lost a result like this (T-B.1).
    if (answer.status !== 200 || answer.body === undefined) {
      throw unavailable(`status_${answer.status}`, billedCostUsd);
    }
    const result = resultSchema.safeParse(answer.body);
    if (!result.success) throw failed('no_file');
    const url = new URL(result.data.video.url);
    if (url.protocol !== 'https:' || !FILE_HOST.test(url.hostname)) throw failed('foreign_file');

    let video: Buffer | 'too_large';
    try {
      // Without the key: whoever knows the address can load the file.
      const response = await this.fetch(url, limits());
      if (response.status !== 200) {
        await response.body?.cancel();
        throw new Error(`status ${response.status}`);
      }
      video = await readAtMost(response, MAX_VIDEO_BYTES);
    } catch {
      throw unavailable('download_failed', billedCostUsd);
    }
    if (video === 'too_large') throw failed('too_large');
    if (!isMp4(video)) throw failed('not_a_video');
    return { video, billedCostUsd };
  }

  async cancel(job: AnimationJob): Promise<CancelOutcome> {
    const answer = await this.ask(`${requestUrl(job)}/cancel`, 'PUT');
    if (answer.status === 200) return 'canceled';
    if (answer.status === 202) return 'requested';
    if (answer.status === 400 && cancelSchema.safeParse(answer.body).success) return 'finished';
    throw unavailable(`status_${answer.status}`);
  }

  /** A question about a job. It costs nothing, so without an answer it can be asked again. */
  private async ask(url: string, method = 'GET'): Promise<Answer> {
    try {
      return await this.call(url, { method });
    } catch {
      throw unavailable('no_answer');
    }
  }

  private async call(url: string, init: RequestInit): Promise<Answer> {
    const response = await this.fetch(url, {
      ...init,
      ...limits(),
      headers: { ...init.headers, Authorization: `Key ${this.key}` },
    });
    const text = await readAtMost(response, MAX_ANSWER_BYTES);
    return { status: response.status, headers: response.headers, body: parseJson(text) };
  }
}

/** A redirect could take the key or the photo to another host. */
const limits = () =>
  ({ redirect: 'error', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) }) satisfies RequestInit;

const isSuccess = ({ status }: Answer) => status >= 200 && status < 300;

const unavailable = (reason: string, billedCostUsd: number | null = null) =>
  new AnimationProviderError('unavailable', reason, { billedCostUsd });

/** The body of the request. Fails before anything is sent. */
async function inputOf(
  { image, preset, prompt }: AnimationRequest,
  model: FalModel,
): Promise<Record<string, unknown>> {
  if (!isFalPreset(preset)) throw new AnimationProviderError('refused', 'unsupported_preset');
  const text = falPrompt(preset, { prompt });
  if (text === undefined) throw new AnimationProviderError('refused', 'no_prompt');
  try {
    const photo = await openPhoto(image);
    const isWide = photo.width > photo.height;
    const filled = model.hasFixedFrame ? await fillFrame(photo, isWide) : undefined;
    const picture = filled
      ? sharp(filled)
      : photo.picture.resize({
          width: MAX_PHOTO_EDGE,
          height: MAX_PHOTO_EDGE,
          fit: 'inside',
          withoutEnlargement: true,
        });
    const jpeg = await picture.jpeg({ quality: 90 }).toBuffer();
    // Inside the request, not uploaded first, so that no copy stays in the storage of fal.
    const address = `data:image/jpeg;base64,${jpeg.toString('base64')}`;
    return model.input({ prompt: text, image: address, isWide });
  } catch {
    throw new AnimationProviderError('refused', 'bad_image');
  }
}

/** Built from the owner, the app and the id, as the documentation of the queue says. */
function requestUrl({ id, model }: AnimationJob): string {
  const endpoint = falModel(model)?.endpoint;
  // Not a job of ours. Nobody can say how it ended, and the caller's time limit ends the asking.
  if (!endpoint || !REQUEST_ID.test(id)) throw unavailable('unknown_job');
  const app = endpoint.split('/').slice(0, 2).join('/');
  return `${QUEUE}/${app}/requests/${id}`;
}

/** The billed units times the base price: this matched the dashboard of fal for both models. */
function billOf(headers: Headers, { unitPriceUsd }: FalModel): number | null {
  const text = headers.get('x-fal-billable-units') ?? '';
  const units = BILLED_UNITS.test(text) ? Number(text) : 0;
  // Nothing is free there, so 0 is not a bill.
  return units > 0 ? Math.round(units * unitPriceUsd * 1_000_000) / 1_000_000 : null;
}

/** The code in an answer, or its status. Never its text. */
function reasonOf({ status, body }: Answer): string {
  const { data } = problemSchema.safeParse(body);
  const type = data && ('detail' in data ? data.detail[0].type : data.error_type);
  return safeReason(type) ?? `status_${status}`;
}

function parseJson(text: Buffer | 'too_large'): unknown {
  if (text === 'too_large') return undefined;
  try {
    return JSON.parse(text.toString('utf8'));
  } catch {
    return undefined;
  }
}

/** Counts while it reads: `Content-Length` can be missing or wrong. */
async function readAtMost(response: Response, limit: number): Promise<Buffer | 'too_large'> {
  const chunks: Uint8Array[] = [];
  let length = 0;
  // The type of the stream in Node does not say what it holds.
  const stream = (response.body ?? []) as AsyncIterable<Uint8Array>;
  // Leaving the loop early also ends the download.
  for await (const chunk of stream) {
    length += chunk.byteLength;
    if (length > limit) return 'too_large';
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
