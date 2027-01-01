import type {
  Animation,
  AnimationFailure,
  AnimationPreset,
  MotionLimits,
} from '@repo/trpc/schemas';

import { formatMoment } from '@/lib/format';

import { isFalStyle } from './styles';

// What the user is told about Motion. Never an amount of money, the word "budget", a status code, the
// name of a setting or "provider".

export const LOOP_MAKING = 'Your loop is being made.';
export const LOOP_READY = 'Your loop is ready.';
export const LOOP_GONE =
  'The loop is no longer kept. You can share the photo without motion, or make a new loop.';
export const START_FAILED = 'The loop could not be started. Please try again.';
export const CANCEL_FAILED = 'The loop could not be canceled. Please try again.';
export const DISCARD_FAILED = 'The loop could not be discarded. Please try again.';
export const SHARE_LOOP_FAILED = 'The loop could not be shared. Please try again.';
export const CONSENT_FAILED = 'Your answer could not be saved. Please try again.';
export const WITHDRAW_FAILED = 'Your consent could not be taken back. Please try again.';
export const REPORT_FAILED = 'Your report could not be sent. Please try again.';
export const REPORT_GONE = 'This post no longer exists, so there is nothing to report.';
export const REPORT_SENT = 'Thank you. We have received your report.';
export const REPORTED_BEFORE = 'You have already reported this loop.';
export const LIMITS_FAILED = 'Could not load what you can do in Motion now.';

/** The user must agree to this line before a photo leaves the app (ADR 0014). */
export const RIGHTS = 'I have the right to use the photos I animate, and the people in them agree.';

const NOT_COUNTED = "This did not count for today's limit.";
const NOT_MADE = 'The loop was not made: an automatic check found that';

/** Also read beside another photo, so they say "its photo", not "this photo". */
const FAILURES: Record<AnimationFailure, string> = {
  prompt_refused: `${NOT_MADE} its prompt breaks the rules. Please change the prompt. ${NOT_COUNTED}`,
  photo_refused: `${NOT_MADE} its photo breaks the rules. The photo cannot be animated with this style, so please use another one. ${NOT_COUNTED}`,
  photo_and_prompt_refused: `${NOT_MADE} its photo and its prompt together break the rules. Please change one of them. ${NOT_COUNTED}`,
  refused_by_company: `The loop was not made: the company that makes it has refused it. Please change the prompt or use another photo. ${NOT_COUNTED}`,
  check_unavailable: `The loop was not made: this style does not work at the moment. Please try again later. ${NOT_COUNTED}`,
  other: `The loop could not be made. ${NOT_COUNTED}`,
};

/** What to tell the user about a loop that has failed. */
export const failureMessage = (failure: Animation['failure']): string =>
  FAILURES[failure ?? 'other'];

/** Whether the same loop may work on another try. A refusal stays the same until something changes. */
export const mayWorkAgain = (failure: Animation['failure']): boolean =>
  failure === null || failure === 'other' || failure === 'check_unavailable';

/** Only the wait after too many attempts is in the way: every other reason comes before it. */
export const isOnlyWaiting = (limits: MotionLimits): boolean =>
  limits.isAvailable && limits.loopsLeft > 0 && limits.tryAgainAt !== null;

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
