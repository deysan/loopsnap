import type { AnimationPreset, MotionLimits } from '@repo/trpc/schemas';

import { formatMoment } from '@/lib/format';

import { isFalStyle } from './styles';

// What the user is told about Motion. Never an amount of money, the word "budget", a status code, the
// name of a setting or "provider".

export const LOOP_MAKING = 'Your loop is being made.';
export const LOOP_READY = 'Your loop is ready.';
export const LOOP_FAILED = "The loop could not be made. It did not count for today's limit.";
export const LOOP_GONE =
  'The loop is no longer kept. You can share the photo without motion, or make a new loop.';
export const START_FAILED = 'The loop could not be started. Please try again.';
export const CANCEL_FAILED = 'The loop could not be canceled. Please try again.';
export const DISCARD_FAILED = 'The loop could not be discarded. Please try again.';
export const SHARE_LOOP_FAILED = 'The loop could not be shared. Please try again.';
export const CONSENT_FAILED = 'Your answer could not be saved. Please try again.';
export const LIMITS_FAILED = 'Could not load what you can do in Motion now.';

/** Why some or all styles cannot be used now, or null. The first reason that is true counts. */
export function motionNotice(limits: MotionLimits, hasOpenLoop: boolean): string | null {
  const again = formatMoment(new Date(limits.resetsAt));
  if (!limits.isAvailable) return 'Motion is not available at the moment.';
  if (hasOpenLoop) {
    return 'You can have one loop at a time. Share, discard or cancel the other one first.';
  }
  if (limits.loopsLeft === 0) {
    return `You have used all your loops of today. You get new ones on ${again}.`;
  }
  const styles = '“Subtle motion”, “Water and sky” and “Custom prompt”';
  switch (limits.falStyles) {
    case 'switched_off':
      return `${styles} are not available at the moment. This has nothing to do with your own limit.`;
    case 'budget_used_up':
      return `The app has reached its limit for ${styles} today. This is not your own limit. They work again on ${again}.`;
    case 'available':
      return null;
  }
}

export const isStyleAvailable = (limits: MotionLimits, preset: AnimationPreset): boolean =>
  limits.isAvailable && (limits.falStyles === 'available' || !isFalStyle(preset));

/** Whether a loop with this style can be started, as far as the limits decide it. */
export const canStartLoop = (
  limits: MotionLimits,
  hasOpenLoop: boolean,
  preset: AnimationPreset,
): boolean => isStyleAvailable(limits, preset) && !hasOpenLoop && limits.loopsLeft > 0;

/** "2 of 3 loops left today". */
export const loopsLeftText = ({ loopsLeft, loopsPerDay }: MotionLimits): string =>
  loopsLeft === 0 ? 'No loops left today' : `${loopsLeft} of ${loopsPerDay} loops left today`;

/** Until when a finished loop waits: "Kept for 24 hours, until Saturday at 5:45 AM." */
export const keptText = (expiresAt: string): string =>
  `Kept for 24 hours, until ${formatMoment(new Date(expiresAt))}.`;
