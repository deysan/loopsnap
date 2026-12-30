import type { AnimationRequest } from './animation.provider.js';
import type { FalPreset } from './animation-presets.js';

/** The values of `ANIMATION_FAL_MODEL`, and what `animation.model` stores for a loop made at fal. */
export const FAL_MODEL_IDS = ['gemini-omni-flash-1.2', 'h3-max-turbo'] as const;

export type FalModelId = (typeof FAL_MODEL_IDS)[number];

interface FalInput {
  prompt: string;
  /** The photo as a data address. */
  image: string;
  isWide: boolean;
}

export interface FalModel {
  endpoint: string;
  /** What one clip may cost at most. The budget reserves it before the request (T-B.6). */
  maxCostUsd: number;
  /** The base price in the price list of fal. The bill is the billed units times this. */
  unitPriceUsd: number;
  /** The model makes only 9:16 and 16:9, so other photos are filled up to the nearer one. */
  hasFixedFrame: boolean;
  /** The body of the request: always 3 seconds, with the photo as the first and the last frame. */
  input: (input: FalInput) => Record<string, unknown>;
}

/** Prices checked on 2026-12-29. Why these two models: ADR 0011. */
export const FAL_MODELS: Record<FalModelId, FalModel> = {
  // $0.0819 per second at 720p, plus about 1.5 cents for the input. The bills were $0.258 to $0.263.
  'gemini-omni-flash-1.2': {
    endpoint: 'google/gemini-omni-flash/v1.2/image-to-video',
    maxCostUsd: 0.27,
    unitPriceUsd: 0.0273,
    hasFixedFrame: true,
    input: ({ prompt, image, isWide }) => ({
      prompt,
      image_url: image,
      end_image_url: image,
      aspect_ratio: isWide ? '16:9' : '9:16',
      resolution: '720p',
      duration: 3,
    }),
  },
  // $0.04 per second at 768p. A clip can get longer than asked, so this reserves 4 seconds.
  'h3-max-turbo': {
    endpoint: 'minimax/h3-max-turbo/image-to-video',
    maxCostUsd: 0.16,
    unitPriceUsd: 0.025,
    hasFixedFrame: false,
    input: ({ prompt, image }) => ({
      prompt,
      image_url: image,
      end_image_url: image,
      duration: 3,
      resolution: '768P',
      generate_audio: false,
      prompt_expansion_mode: 'disabled',
    }),
  },
};

export function falModel(id: string | null): FalModel | undefined {
  const known = FAL_MODEL_IDS.find((modelId) => modelId === id);
  return known && FAL_MODELS[known];
}

/** The live check of T-B.3 got a bird that is not in the photo. Whether the models obey is unproven. */
const NOTHING_NEW =
  'Nothing new appears in the picture: no new people, animals or objects. The camera does not move.';

const PROMPTS: Record<Exclude<FalPreset, 'custom_prompt'>, string> = {
  subtle_motion: `The scene comes gently to life: whatever can move in it moves a little, slowly and naturally. ${NOTHING_NEW}`,
  water_and_sky: `The water ripples and flows gently, and the clouds drift slowly across the sky. Everything else stays still. ${NOTHING_NEW}`,
};

/** The text for the model. A user's own text is not changed; without one there is no prompt. */
export function falPrompt(
  preset: FalPreset,
  { prompt }: Pick<AnimationRequest, 'prompt'>,
): string | undefined {
  if (preset !== 'custom_prompt') return PROMPTS[preset];
  return prompt?.trim() ? prompt : undefined;
}
