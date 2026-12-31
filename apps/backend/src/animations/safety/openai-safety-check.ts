import { setTimeout as delay } from 'node:timers/promises';

import { Logger } from '@nestjs/common';
import { z } from 'zod';

import type { Fetch } from '../providers/fal-animation.provider.js';
import { openPhoto } from '../providers/photo.js';
import { parseJson, readAtMost } from '../read-answer.js';
import {
  type SafetyCheck,
  SafetyCheckError,
  type SafetyRequest,
  type SafetyVerdict,
} from './safety-check.js';

// Constants, not settings: the key and the photo must not go anywhere else.
const ADDRESS = 'https://api.openai.com/v1/moderations';
const MODEL = 'omni-moderation-latest';

/** For one try. The user waits, so this is short. */
const REQUEST_TIMEOUT_MS = 10_000;
const TRY_AGAIN_MS = 1_000;
const MAX_ANSWER_BYTES = 256 * 1024;
/** Longest edge of the photo we send, as for fal. Far below the 20 MB that OpenAI takes. */
const MAX_PHOTO_EDGE = 1280;

const CATEGORY = /^[\w/-]{1,60}$/;

const answerSchema = z.object({
  // One for a request with a text and a photo. With more, each one counts.
  results: z
    .array(
      z.object({
        flagged: z.boolean(),
        // Null for a category that was not looked at.
        categories: z.record(z.string().regex(CATEGORY), z.boolean().nullable()),
        category_applied_input_types: z.record(z.string(), z.array(z.string()).nullable()),
      }),
    )
    .min(1),
});

type Results = z.output<typeof answerSchema>['results'];

export interface OpenAiOptions {
  timeoutMs?: number;
  tryAgainMs?: number;
}

/**
 * The moderation API of OpenAI: https://developers.openai.com/api/docs/guides/moderation
 *
 * Everything that is not a valid answer is a `SafetyCheckError`. The text of an answer never gets into
 * an error or a log, because it could quote the user's prompt.
 */
export class OpenAiSafetyCheck implements SafetyCheck {
  private readonly logger = new Logger(OpenAiSafetyCheck.name);
  private readonly timeoutMs: number;
  private readonly tryAgainMs: number;

  /** `fetch` is a parameter without a default, so that no test reaches OpenAI by accident. */
  constructor(
    private readonly key: string,
    private readonly fetch: Fetch,
    { timeoutMs = REQUEST_TIMEOUT_MS, tryAgainMs = TRY_AGAIN_MS }: OpenAiOptions = {},
  ) {
    this.timeoutMs = timeoutMs;
    this.tryAgainMs = tryAgainMs;
  }

  async check({ image, prompt }: SafetyRequest, signal: AbortSignal): Promise<SafetyVerdict> {
    const body = JSON.stringify({ model: MODEL, input: await inputOf(image, prompt) });
    const answer =
      (await this.ask(body, signal, 'first')) ?? (await this.ask(body, signal, 'last'));
    if (answer === undefined) throw new SafetyCheckError('no_answer');
    return verdictOf(answer, prompt !== null);
  }

  /** Undefined when a second try may help. */
  private async ask(
    body: string,
    signal: AbortSignal,
    attempt: 'first' | 'last',
  ): Promise<Results | undefined> {
    if (attempt === 'last') await pause(this.tryAgainMs, signal);
    let response: Response;
    let text: Buffer | 'too_large';
    try {
      response = await this.fetch(ADDRESS, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.key}` },
        body,
        // A redirect could take the key or the photo to another host.
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(this.timeoutMs)]),
      });
      text = await readAtMost(response, MAX_ANSWER_BYTES);
    } catch {
      if (signal.aborted) throw new SafetyCheckError('stopped');
      if (attempt === 'first') return undefined;
      throw new SafetyCheckError('no_answer');
    }

    const { status } = response;
    if (attempt === 'first' && (status === 429 || status >= 500)) return undefined;
    if (status === 401 || status === 403) {
      // No retry and no waiting repairs this, only a person.
      this.logger.error(`OpenAI does not accept OPENAI_API_KEY (status ${status})`);
    }
    if (status !== 200) throw new SafetyCheckError(`status_${status}`);
    const answer = answerSchema.safeParse(parseJson(text));
    if (!answer.success) throw new SafetyCheckError('bad_answer');
    return answer.data.results;
  }
}

async function inputOf(image: Buffer, prompt: string | null): Promise<unknown[]> {
  let jpeg: Buffer;
  try {
    const { picture } = await openPhoto(image);
    jpeg = await picture
      .resize({
        width: MAX_PHOTO_EDGE,
        height: MAX_PHOTO_EDGE,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .jpeg({ quality: 90 })
      .toBuffer();
  } catch {
    throw new SafetyCheckError('bad_image');
  }
  const photo = {
    type: 'image_url',
    image_url: { url: `data:image/jpeg;base64,${jpeg.toString('base64')}` },
  };
  return prompt === null ? [photo] : [{ type: 'text', text: prompt }, photo];
}

function verdictOf(results: Results, hasPrompt: boolean): SafetyVerdict {
  const flagged = results.filter((result) => result.flagged);
  if (flagged.length === 0) return { result: 'allowed' };

  const categories = new Set<string>();
  const types = new Set<string>();
  for (const result of flagged) {
    for (const [name, isFlagged] of Object.entries(result.categories)) {
      if (!isFlagged) continue;
      categories.add(name);
      for (const type of result.category_applied_input_types[name] ?? []) types.add(type);
    }
  }
  return { result: 'refused', blame: blameOf(types, hasPrompt), categories: [...categories] };
}

function blameOf(types: Set<string>, hasPrompt: boolean): 'prompt' | 'photo' | 'both' {
  if (!hasPrompt) return 'photo';
  if (types.size !== 1) return 'both';
  if (types.has('text')) return 'prompt';
  return types.has('image') ? 'photo' : 'both';
}

async function pause(ms: number, signal: AbortSignal): Promise<void> {
  try {
    await delay(ms, undefined, { signal });
  } catch {
    throw new SafetyCheckError('stopped');
  }
}
