import { AnimationsService } from '../../src/animations/animations.service.js';
import { MotionConsents } from '../../src/animations/motion-consent.js';
import { MotionLimits } from '../../src/animations/motion-limits.js';
import { AnimationProviders } from '../../src/animations/providers/animation-providers.js';
import { AnimationQueue } from '../../src/animations/queue/animation-queue.js';
import type { Database } from '../../src/database/database.tokens.js';
import type { StorageProvider } from '../../src/storage/storage.provider.js';

const noFetch: typeof fetch = () => Promise.reject(new Error('no request may be sent'));

export const mockProviders = () =>
  new AnimationProviders(
    { ANIMATION_PROVIDER: 'mock', ANIMATION_FAL_MODEL: 'h3-max-turbo' },
    noFetch,
  );

/** Only for choosing: none of them can send anything. */
export const realProviders = () =>
  new AnimationProviders(
    {
      ANIMATION_PROVIDER: 'real',
      ANIMATION_FAL_MODEL: 'h3-max-turbo',
      FAL_KEY: 'test-key-id:0123456789abcdef',
    },
    noFetch,
  );

const addresses: StorageProvider = {
  save: () => Promise.resolve(),
  read: () => Promise.resolve(Buffer.alloc(0)),
  delete: () => Promise.resolve(),
  publicUrl: (key) => `/files/${key}`,
};

export interface AnimationsOptions {
  providers?: AnimationProviders;
  budgetUsd?: number;
  isFalEnabled?: boolean;
  loopsPerDay?: number;
  attempts?: number;
  consentVersion?: number;
}

/** The service with limits of its own. The budget is out of reach unless a test sets one. */
export function createAnimations(
  db: Database,
  {
    providers = mockProviders(),
    budgetUsd = 1000,
    isFalEnabled = true,
    loopsPerDay = 3,
    attempts = 10,
    consentVersion,
  }: AnimationsOptions = {},
): AnimationsService {
  return new AnimationsService(
    db,
    addresses,
    providers,
    new AnimationQueue(),
    new MotionLimits({
      ANIMATION_DAILY_BUDGET_USD: budgetUsd,
      ANIMATION_FAL_ENABLED: isFalEnabled,
      ANIMATION_DAILY_LOOPS_PER_USER: loopsPerDay,
      ANIMATION_ATTEMPTS_PER_10_MINUTES: attempts,
    }),
    new MotionConsents(db, consentVersion),
  );
}
