import { describe, expect, it } from 'vitest';

import {
  ANIMATION_PRESETS,
  ANIMATION_PROMPT_MAX_LENGTH,
  animationIdInput,
  animationPageSchema,
  animationSchema,
  createAnimationInput,
  listAnimationsInput,
  MOTION_CONSENT,
  motionConsentInput,
  motionLimitsSchema,
  withdrawConsentOutput,
} from './animation.schema.js';

const ID = '0193b6a0-7c1e-7000-8000-1a2b3c4d5e6f';

const waiting = {
  id: ID,
  status: 'succeeded',
  preset: 'custom_prompt',
  prompt: 'The leaves move in the wind',
  image: '/api/uploads/a.webp',
  imageKey: 'a.webp',
  files: { video: '/api/uploads/a.mp4', gif: '/api/uploads/a.gif', poster: '/api/uploads/b.webp' },
  closedReason: null,
  failure: null,
  createdAt: '2026-12-29T10:00:00.000Z',
  expiresAt: '2026-12-30T10:01:00.000Z',
};

/** The messages of a failed parse, so a test proves which rule refused the value. */
const messages = (input: unknown) =>
  createAnimationInput.safeParse(input).error?.issues.map((issue) => issue.message) ?? [];

const withPrompt = (prompt: unknown) => ({ preset: 'custom_prompt', image: 'a.webp', prompt });

describe('createAnimationInput', () => {
  it.each(ANIMATION_PRESETS.filter((preset) => preset !== 'custom_prompt'))(
    'takes the style %s without a prompt, and refuses one with a prompt',
    (preset) => {
      const input = { preset, image: 'a.webp' };

      expect(createAnimationInput.parse(input)).toEqual(input);
      expect(messages({ ...input, prompt: 'Wind' })).toEqual(['This style takes no prompt']);
    },
  );

  it('takes a custom prompt, trimmed', () => {
    expect(createAnimationInput.parse(withPrompt('  Wind \n'))).toEqual(withPrompt('Wind'));
  });

  it.each(['', '  \n', '\u0085'])('refuses the blank prompt %j', (prompt) => {
    expect(messages(withPrompt(prompt))).toEqual(['Write a prompt']);
  });

  it('refuses a custom prompt without a text', () => {
    const input = { preset: 'custom_prompt', image: 'a.webp' };

    expect(createAnimationInput.safeParse(input).success).toBe(false);
  });

  it('counts the length of the prompt after trimming', () => {
    const longest = 'a'.repeat(ANIMATION_PROMPT_MAX_LENGTH);

    expect(ANIMATION_PROMPT_MAX_LENGTH).toBe(200);
    expect(createAnimationInput.parse(withPrompt(` ${longest} `))).toEqual(withPrompt(longest));
    expect(messages(withPrompt(`${longest}a`))).toEqual(['Prompt is too long']);
  });

  it('refuses the NUL character, which PostgreSQL cannot store', () => {
    expect(messages(withPrompt('a\0b'))).toEqual(['Prompt has a character that is not allowed']);
  });

  it.each([undefined, 'spin', 'Slow zoom', null])('refuses the style %j', (preset) => {
    expect(createAnimationInput.safeParse({ preset, image: 'a.webp' }).success).toBe(false);
  });

  it.each([undefined, '', '../a.webp', '/api/uploads/a.webp', 'https://a.example/b.png'])(
    'refuses the photo %j',
    (image) => {
      expect(createAnimationInput.safeParse({ preset: 'slow_zoom', image }).success).toBe(false);
      expect(createAnimationInput.safeParse({ ...withPrompt('Wind'), image }).success).toBe(false);
    },
  );

  it('drops the id of another user', () => {
    const input = { preset: 'slow_zoom', image: 'a.webp' };

    expect(createAnimationInput.parse({ ...input, userId: 'u2' })).toEqual(input);
  });
});

describe('animationIdInput', () => {
  it('takes an id and nothing else', () => {
    expect(animationIdInput.parse({ id: ID, userId: 'u2' })).toEqual({ id: ID });
    expect(animationIdInput.safeParse({ id: 'loop-4' }).success).toBe(false);
  });
});

describe('listAnimationsInput', () => {
  it.each([undefined, {}, { cursor: `2026-12-29T10:00:00.000000Z_${ID}` }])('takes %j', (input) => {
    expect(listAnimationsInput.parse(input)).toEqual(input);
  });

  it('refuses a cursor that is none', () => {
    expect(listAnimationsInput.safeParse({ cursor: 'next' }).success).toBe(false);
  });
});

describe('animationSchema', () => {
  const failed = { ...waiting, status: 'failed', failure: 'other', files: null, expiresAt: null };
  const discarded = { ...waiting, files: null, closedReason: 'discarded', expiresAt: null };

  it.each([
    ['waiting', waiting],
    ['failed', failed],
    ['discarded', discarded],
  ])('accepts a %s loop', (_name, loop) => {
    expect(animationSchema.parse(loop)).toEqual(loop);
  });

  it('drops what only developers may see', () => {
    const internal = {
      error: 'fal: 500',
      provider: 'fal',
      model: 'omni',
      providerJobId: 'job-1',
      reservedCostUsd: 0.3,
      billedCostUsd: 0.26,
      userId: 'u1',
    };

    expect(animationSchema.parse({ ...waiting, ...internal })).toEqual(waiting);
  });

  it.each([
    ['an unknown status', { status: 'done' }],
    ['an unknown reason', { closedReason: 'lost' }],
    ['the stored code of a failure', { failure: 'content_policy_violation' }],
    ['a missing failure instead of null', { failure: undefined }],
    ['only some of the files', { files: { video: '/api/uploads/a.mp4' } }],
    ['a missing prompt instead of null', { prompt: undefined }],
    ['an address instead of a key', { imageKey: '/api/uploads/a.webp' }],
  ])('refuses %s', (_name, change) => {
    expect(animationSchema.safeParse({ ...waiting, ...change }).success).toBe(false);
  });

  it('comes in pages', () => {
    const page = { items: [waiting, failed], nextCursor: null };

    expect(animationPageSchema.parse(page)).toEqual(page);
  });
});

describe('motionConsentInput', () => {
  const consent = { version: MOTION_CONSENT.version, isAdult: true };

  it('takes the version and the confirmation, and drops the id of another user', () => {
    expect(motionConsentInput.parse({ ...consent, userId: 'u2' })).toEqual(consent);
  });

  it.each([
    { version: 1 },
    { version: 1, isAdult: false },
    { version: 1, isAdult: 'true' },
    { version: 0, isAdult: true },
    { version: 1.5, isAdult: true },
    { isAdult: true },
  ])('refuses %j', (input) => {
    expect(motionConsentInput.safeParse(input).success).toBe(false);
  });
});

describe('MOTION_CONSENT', () => {
  it('names everybody who gets a photo and why, in the version of T-B.8', () => {
    expect(MOTION_CONSENT).toEqual({
      version: 2,
      companies: ['fal', 'Google', 'OpenAI'],
      checkedBy: 'OpenAI',
      madeBy: ['fal', 'Google'],
      keepsUnknownTime: 'Google',
    });
  });
});

describe('withdrawConsentOutput', () => {
  it('can only say that the consent is gone', () => {
    expect(withdrawConsentOutput.parse({ hasConsent: false })).toEqual({ hasConsent: false });
    expect(withdrawConsentOutput.safeParse({ hasConsent: true }).success).toBe(false);
  });
});

describe('motionLimitsSchema', () => {
  const limits = {
    isAvailable: true,
    falStyles: 'budget_used_up',
    hasConsent: false,
    loopsPerDay: 3,
    loopsLeft: 0,
    resetsAt: '2026-12-30T00:00:00.000Z',
    tryAgainAt: null,
  };

  it('has no amount of money', () => {
    expect(motionLimitsSchema.parse({ ...limits, spentUsd: 0.54, budgetUsd: 1 })).toEqual(limits);
  });

  it('says when the next attempt is allowed', () => {
    const waiting = { ...limits, tryAgainAt: '2026-12-29T10:07:00.000Z' };

    expect(motionLimitsSchema.parse(waiting)).toEqual(waiting);
  });

  it.each([
    { loopsLeft: -1 },
    { loopsPerDay: 0 },
    { falStyles: 'off' },
    { resetsAt: 'tomorrow' },
    { tryAgainAt: 7 },
  ])('refuses %j', (change) => {
    expect(motionLimitsSchema.safeParse({ ...limits, ...change }).success).toBe(false);
  });
});
