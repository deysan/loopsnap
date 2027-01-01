import type { Env } from '../../config/env.js';
import type { Fetch } from '../providers/fal-animation.provider.js';
import { MockSafetyCheck } from './mock-safety-check.js';
import { OpenAiSafetyCheck } from './openai-safety-check.js';
import type { SafetyCheck } from './safety-check.js';

/** The injection token of the `SafetyCheck`. */
export const SAFETY_CHECK = Symbol('SAFETY_CHECK');

type Settings = Pick<Env, 'ANIMATION_PROVIDER' | 'OPENAI_API_KEY'>;

/**
 * The same switch as for the providers, so that no setting can combine a paid provider with a check
 * that checks nothing.
 */
export function createSafetyCheck(settings: Settings, fetch: Fetch): SafetyCheck {
  if (settings.ANIMATION_PROVIDER === 'mock') return new MockSafetyCheck();
  // The env schema checks this, too.
  if (settings.OPENAI_API_KEY === undefined) {
    throw new Error('OPENAI_API_KEY is required for the safety check');
  }
  return new OpenAiSafetyCheck(settings.OPENAI_API_KEY, fetch);
}
