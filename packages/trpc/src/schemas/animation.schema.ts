import { z } from 'zod';

import { imageKeySchema } from './media.schema.js';
import { cursorSchema, pageSchema } from './page.js';
import { requiredText } from './text.js';

/** The styles of a loop. Only `custom_prompt` takes a text of the user. */
export const ANIMATION_PRESETS = [
  'subtle_motion',
  'slow_zoom',
  'parallax',
  'water_and_sky',
  'custom_prompt',
] as const;

export const ANIMATION_STATUSES = [
  'queued',
  'processing',
  'succeeded',
  'failed',
  'canceled',
] as const;

/** Why a finished loop no longer waits for its user. */
export const ANIMATION_CLOSED_REASONS = ['shared', 'discarded', 'expired'] as const;

/** Why a loop failed, as far as its user can do something about it. Never the stored code itself. */
export const ANIMATION_FAILURES = [
  'prompt_refused',
  'photo_refused',
  'photo_and_prompt_refused',
  /** The safety check did not answer. */
  'check_unavailable',
  /** The company that makes the loop refused it, after our own check had allowed it. */
  'refused_by_company',
  'other',
] as const;

export const animationPresetSchema = z.enum(ANIMATION_PRESETS);
export const animationStatusSchema = z.enum(ANIMATION_STATUSES);
export const animationClosedReasonSchema = z.enum(ANIMATION_CLOSED_REASONS);
export const animationFailureSchema = z.enum(ANIMATION_FAILURES);

/** Longest prompt, counted after trimming. */
export const ANIMATION_PROMPT_MAX_LENGTH = 200;

export const animationPromptSchema = requiredText({
  name: 'Prompt',
  blank: 'Write a prompt',
  maxLength: ANIMATION_PROMPT_MAX_LENGTH,
});

export const createAnimationInput = z.discriminatedUnion('preset', [
  z.object({
    preset: z.literal('custom_prompt'),
    image: imageKeySchema,
    prompt: animationPromptSchema,
  }),
  z.object({
    preset: animationPresetSchema.exclude(['custom_prompt']),
    image: imageKeySchema,
    // Refused, not dropped: nobody should believe that their text had an effect.
    prompt: z.never('This style takes no prompt').optional(),
  }),
]);

/** Which loop `animations.get` and `animations.cancel` are about. */
export const animationIdInput = z.object({ id: z.uuid() });

/** The loops are always those of the user who asks. */
export const listAnimationsInput = z
  .object({ cursor: cursorSchema(z.uuid()).optional() })
  .optional();

/** Addresses of the files of a finished loop. */
export const animationFilesSchema = z.object({
  video: z.string().min(1),
  gif: z.string().min(1),
  /** The still picture. */
  poster: z.string().min(1),
});

/**
 * A loop as its author sees it. Nobody else gets this: the prompt is private. The error text, the
 * provider and the costs are for developers and must not be added.
 */
export const animationSchema = z.object({
  id: z.uuid(),
  status: animationStatusSchema,
  preset: animationPresetSchema,
  /** Null for every style but `custom_prompt`. */
  prompt: z.string().nullable(),
  /** Address of the photo the loop is made from. */
  image: z.string().min(1),
  /** Storage key of that photo, to use the same upload for another loop or for an ordinary post. */
  imageKey: imageKeySchema,
  /** Null until the loop is ready, and again after its files were deleted. */
  files: animationFilesSchema.nullable(),
  /** Null unless the loop was ready and then stopped waiting. */
  closedReason: animationClosedReasonSchema.nullable(),
  /** Null unless the loop has failed. */
  failure: animationFailureSchema.nullable(),
  createdAt: z.iso.datetime(),
  /** Until when a finished loop can be shared; null when it does not wait for that. */
  expiresAt: z.iso.datetime().nullable(),
});

export const animationPageSchema = pageSchema(animationSchema);

const MADE_BY = ['fal', 'Google'] as const;
const CHECKED_BY = 'OpenAI';

/**
 * What a user agrees to before a photo leaves the app. A change of the companies, or of what they do,
 * needs a new version: then everybody is asked again. The text of the consent is built from this.
 */
export const MOTION_CONSENT = {
  version: 2,
  /** Everybody who gets a photo. */
  companies: [...MADE_BY, CHECKED_BY],
  /** Who checks the photo and the prompt first. */
  checkedBy: CHECKED_BY,
  /** Who makes the loop. */
  madeBy: MADE_BY,
  /** Who keeps a photo for a time that we do not know. */
  keepsUnknownTime: 'Google',
} as const;

export const motionConsentInput = z.object({
  /** The version of the text the user has read. The server compares it with the current one. */
  version: z.int().positive(),
  /** The user confirms that they are 18 or older. */
  isAdult: z.literal(true),
});

/** What `animations.consent` has stored. */
export const motionConsentOutput = z.object({ version: z.int().positive() });

/** What `animations.withdrawConsent` has left behind, also when there was no consent before. */
export const withdrawConsentOutput = z.object({ hasConsent: z.literal(false) });

export const FAL_STYLES_STATES = ['available', 'switched_off', 'budget_used_up'] as const;

/** What the user can do in Motion now. Without any amount of money: that is for developers. */
export const motionLimitsSchema = z.object({
  /** False when all of Motion is switched off. Then the rest does not matter. */
  isAvailable: z.boolean(),
  /** Whether the styles that send the photo to other companies can be used. */
  falStyles: z.enum(FAL_STYLES_STATES),
  /** Whether the user has agreed to the current version of `MOTION_CONSENT`. */
  hasConsent: z.boolean(),
  loopsPerDay: z.int().positive(),
  loopsLeft: z.int().nonnegative(),
  /** When a new day starts, for the loops of the user and for the budget of the app. */
  resetsAt: z.iso.datetime(),
  /** When the user can ask for the next loop after too many attempts; null when they can now. */
  tryAgainAt: z.iso.datetime().nullable(),
});

export type AnimationPreset = z.infer<typeof animationPresetSchema>;
export type AnimationStatus = z.infer<typeof animationStatusSchema>;
export type AnimationClosedReason = z.infer<typeof animationClosedReasonSchema>;
export type AnimationFailure = z.infer<typeof animationFailureSchema>;
export type CreateAnimationInput = z.infer<typeof createAnimationInput>;
export type AnimationIdInput = z.infer<typeof animationIdInput>;
export type ListAnimationsInput = z.infer<typeof listAnimationsInput>;
export type AnimationFiles = z.infer<typeof animationFilesSchema>;
export type Animation = z.infer<typeof animationSchema>;
export type AnimationPage = z.infer<typeof animationPageSchema>;
export type MotionConsentInput = z.infer<typeof motionConsentInput>;
export type MotionConsentOutput = z.infer<typeof motionConsentOutput>;
export type WithdrawConsentOutput = z.infer<typeof withdrawConsentOutput>;
export type MotionLimits = z.infer<typeof motionLimitsSchema>;
