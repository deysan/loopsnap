// What the Motion spike (T-B.1) may send, and what each request may cost at most.
// Every request is built here from fixed values, so that no option on the command line can make a
// clip longer, larger or more expensive. Prices checked on 2026-12-28: docs/tickets/T-B.1.md.

/** Money is counted in millionths of a dollar: whole numbers, so sums are exact. */
export const usd = (/** @type {number} */ dollars) => Math.round(dollars * 1_000_000);
export const formatUsd = (/** @type {number} */ micros, digits = 3) =>
  `$${(micros / 1_000_000).toFixed(digits)}`;

/** The script stops here. The prepaid credit ($10) is the limit that holds without the script. */
export const CAP = usd(4.5);
export const MAX_REPEATS = 3;
export const MAX_PORTRAITS = 3;

/** @type {Record<string, string>} */
export const PHOTOS = {
  cat: 'The cat blinks slowly, its ears twitch and the tip of its tail sways. The camera does not move.',
  lake: 'Gentle ripples run over the lake and the reflection shimmers. The camera does not move.',
  coffee:
    'Thin steam rises from the coffee and its surface swirls slowly. The camera does not move.',
  city: 'The lights of the city twinkle and their reflections ripple on the river. The camera does not move.',
  person:
    'The person breathes calmly, blinks once and smiles a little, hair moves in a light breeze. The camera does not move.',
};

const PORTRAIT_PROMPT =
  'Natural photo of a fictional 40-year-old adult with short wavy hair, head and shoulders, plain sweater, soft daylight, in a park, looking at the camera, no text, no logo';

/**
 * @typedef {{
 *   endpoint: string,
 *   ceiling: number,
 *   maxEstimate: number,
 *   partial?: { min: number, max: number },
 *   unitPrice: number,
 *   unit?: 'seconds',
 *   listPrice?: number,
 *   input: (prompt: string, image: string) => Record<string, unknown>,
 * }} Model
 */

/**
 * `ceiling` is the most that one request may cost. It is what the ledger counts.
 * `maxEstimate` is the most that fal may announce for the input. It can be lower than the ceiling,
 * when the bill can be higher than the estimate. `partial` is the range for an estimate that leaves
 * something out: too low means that the video itself is missing.
 * `unitPrice` is the base price in dollars from the price list of fal, exactly as it stands there. The
 * bill is the billed units times this. `listPrice` is the price of one clip on the page of the model.
 * With a `unit`, the price list must agree before each request.
 * Only a model that has it may be sent when fal says that it has no estimate.
 * @type {Record<string, Model>}
 */
export const CLIP_MODELS = {
  // $0.0819/s at 720p, so $0.2457, plus $1.50 per 1M input tokens, which an estimate may leave out.
  // The first clip cost $0.259 (2026-12-29), so this counts $0.27.
  omni: {
    endpoint: 'google/gemini-omni-flash/v1.2/image-to-video',
    ceiling: usd(0.27),
    maxEstimate: usd(0.26),
    partial: { min: usd(0.245), max: usd(0.248) },
    unitPrice: 0.0273,
    unit: 'seconds',
    listPrice: usd(0.2457),
    input: (prompt, image) => ({
      prompt,
      image_url: image,
      end_image_url: image,
      aspect_ratio: '9:16',
      resolution: '720p',
      duration: 3,
    }),
  },
  // $0.084/s without sound: 0.6 units of $0.14. Counted as if it were a whole unit per second.
  kling: {
    endpoint: 'fal-ai/kling-video/v3/standard/image-to-video',
    ceiling: usd(0.42),
    maxEstimate: usd(0.42),
    unitPrice: 0.14,
    unit: 'seconds',
    input: (prompt, image) => ({
      prompt,
      start_image_url: image,
      end_image_url: image,
      duration: '3',
      generate_audio: false,
    }),
  },
  // $0.04/s at 768p. A clip can be about 0.7 s longer than asked, so this counts 4 s
  // and expects an estimate for 3 s.
  h3: {
    endpoint: 'minimax/h3-max-turbo/image-to-video',
    ceiling: usd(0.16),
    maxEstimate: usd(0.12),
    unitPrice: 0.025,
    unit: 'seconds',
    listPrice: usd(0.12),
    input: (prompt, image) => ({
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

/** @type {Model} */
export const PORTRAIT_MODEL = {
  // $0.003 per megapixel, rounded up: 720 × 1280 is one.
  endpoint: 'fal-ai/flux/schnell',
  ceiling: usd(0.003),
  maxEstimate: usd(0.003),
  unitPrice: 0.003,
  input: () => ({
    prompt: PORTRAIT_PROMPT,
    image_size: { width: 720, height: 1280 },
    num_images: 1,
    output_format: 'jpeg',
  }),
};

/**
 * @typedef {{ kind: 'clip' | 'portrait', photo: string, model: string, repeat: boolean }} Job
 */

/**
 * The job for a name such as `cat:kling` or `portrait`.
 * @param {string} name
 * @param {boolean} [repeat]
 * @returns {Job}
 */
export function parseJob(name, repeat = false) {
  if (name === 'portrait') return { kind: 'portrait', photo: 'person', model: 'flux', repeat };
  const [photo = '', model = '', ...rest] = name.split(':');
  if (rest.length > 0 || !Object.hasOwn(PHOTOS, photo) || !Object.hasOwn(CLIP_MODELS, model)) {
    throw new Error(`unknown job "${name}": use portrait or <photo>:<model>`);
  }
  return { kind: 'clip', photo, model, repeat };
}

/** @param {Job} job */
export function modelOf(job) {
  const model = job.kind === 'portrait' ? PORTRAIT_MODEL : CLIP_MODELS[job.model];
  if (!model) throw new Error(`unknown model "${job.model}"`);
  return model;
}

/** Every clip once, photo by photo: so each model has made one before any model makes its second. */
export const ALL_CLIPS = Object.keys(PHOTOS).flatMap((photo) =>
  ['h3', 'omni', 'kling'].map((model) => `${photo}:${model}`),
);
