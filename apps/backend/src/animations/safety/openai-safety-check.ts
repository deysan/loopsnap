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
/** For the question who is to blame. The refusal is certain by then, and the user still waits. */
const BLAME_TIMEOUT_MS = 5_000;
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
        // The inputs that the score of a category applies to, flagged or not. Not what caused a flag.
        category_applied_input_types: z.record(z.string(), z.array(z.string()).nullable()),
      }),
    )
    .min(1),
});

type Results = z.output<typeof answerSchema>['results'];
type Blame = Extract<SafetyVerdict, { result: 'refused' }>['blame'];

/** One input of a request: a text or a photo. */
type Part = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };

export interface OpenAiOptions {
  timeoutMs?: number;
  blameTimeoutMs?: number;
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
  private readonly blameTimeoutMs: number;
  private readonly tryAgainMs: number;

  /** `fetch` is a parameter without a default, so that no test reaches OpenAI by accident. */
  constructor(
    private readonly key: string,
    private readonly fetch: Fetch,
    {
      timeoutMs = REQUEST_TIMEOUT_MS,
      blameTimeoutMs = BLAME_TIMEOUT_MS,
      tryAgainMs = TRY_AGAIN_MS,
    }: OpenAiOptions = {},
  ) {
    this.timeoutMs = timeoutMs;
    this.blameTimeoutMs = blameTimeoutMs;
    this.tryAgainMs = tryAgainMs;
  }

  async check({ image, prompt }: SafetyRequest, signal: AbortSignal): Promise<SafetyVerdict> {
    const photoPart = await photoPartOf(image);
    const textPart: Part | null = prompt === null ? null : { type: 'text', text: prompt };
    const input = textPart ? [textPart, photoPart] : [photoPart];
    let answer = await this.ask(input, signal, 'first', this.timeoutMs);
    if (answer === undefined) {
      await pause(this.tryAgainMs, signal);
      answer = await this.ask(input, signal, 'last', this.timeoutMs);
    }
    if (answer === undefined) throw new SafetyCheckError('no_answer');

    const flagged = flaggedIn(answer);
    if (!flagged) return { result: 'allowed' };
    const blame = textPart
      ? await this.blameOf([...flagged.values()], textPart, photoPart, signal)
      : 'photo';
    return { result: 'refused', blame, categories: [...flagged.keys()] };
  }

  /** `appliesTo`: for each flagged category, the inputs that its score applies to. */
  private async blameOf(
    appliesTo: Set<string>[],
    textPart: Part,
    photoPart: Part,
    signal: AbortSignal,
  ): Promise<Blame> {
    if (appliesTo.some((types) => types.has('image'))) {
      return this.askWhoIsToBlame(textPart, photoPart, signal);
    }
    return appliesTo.length > 0 && appliesTo.every(isTextOnly) ? 'prompt' : 'both';
  }

  /**
   * The answer about both does not say which of them was flagged, so each one is checked alone. This only
   * chooses the message for the user. It never rejects, also when the worker stops: the refusal is certain.
   */
  private async askWhoIsToBlame(
    textPart: Part,
    photoPart: Part,
    signal: AbortSignal,
  ): Promise<Blame> {
    const isFlagged = async (
      name: 'prompt' | 'photo',
      part: Part,
    ): Promise<boolean | undefined> => {
      try {
        const answer = await this.ask([part], signal, 'last', this.blameTimeoutMs);
        return answer?.some(({ flagged }) => flagged);
      } catch (error) {
        // Only the code: the text of another error could quote the prompt.
        const code = error instanceof SafetyCheckError ? error.code : 'unknown';
        this.logger.warn(
          `Cannot tell who is to blame: no answer about the ${name} alone (${code})`,
        );
        return undefined;
      }
    };
    const [prompt, photo] = await Promise.all([
      isFlagged('prompt', textPart),
      isFlagged('photo', photoPart),
    ]);
    if (prompt === true && photo === false) return 'prompt';
    if (prompt === false && photo === true) return 'photo';
    return 'both';
  }

  /** One request. Undefined when a second try may help, which only the first one says. */
  private async ask(
    input: Part[],
    signal: AbortSignal,
    attempt: 'first' | 'last',
    timeoutMs: number,
  ): Promise<Results | undefined> {
    let response: Response;
    let text: Buffer | 'too_large';
    try {
      response = await this.fetch(ADDRESS, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.key}` },
        body: JSON.stringify({ model: MODEL, input }),
        // A redirect could take the key or the photo to another host.
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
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

async function photoPartOf(image: Buffer): Promise<Part> {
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
  return {
    type: 'image_url',
    image_url: { url: `data:image/jpeg;base64,${jpeg.toString('base64')}` },
  };
}

/** The flagged categories, each with the inputs its score applies to. Undefined when nothing is flagged. */
function flaggedIn(results: Results): Map<string, Set<string>> | undefined {
  const flagged = results.filter((result) => result.flagged);
  if (flagged.length === 0) return undefined;

  const categories = new Map<string, Set<string>>();
  for (const result of flagged) {
    for (const [name, isFlagged] of Object.entries(result.categories)) {
      if (!isFlagged) continue;
      const types = result.category_applied_input_types[name] ?? [];
      categories.set(name, new Set([...(categories.get(name) ?? []), ...types]));
    }
  }
  return categories;
}

const isTextOnly = (types: Set<string>): boolean => types.size === 1 && types.has('text');

async function pause(ms: number, signal: AbortSignal): Promise<void> {
  try {
    await delay(ms, undefined, { signal });
  } catch {
    throw new SafetyCheckError('stopped');
  }
}
