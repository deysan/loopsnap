import type { Animation, AnimationFiles, MotionLimits } from '@repo/trpc/schemas';

const HOUR = 60 * 60 * 1000;

/** The addresses of the files of a finished loop. */
export function makeFiles(name: string = crypto.randomUUID()): AnimationFiles {
  return {
    video: `/api/uploads/${name}.mp4`,
    gif: `/api/uploads/${name}.gif`,
    poster: `/api/uploads/${name}.webp`,
  };
}

/** A loop as the API returns it to its author, with an id of its own: just started, unless changed. */
export function makeLoop(change: Partial<Animation> = {}): Animation {
  const imageKey = change.imageKey ?? `${crypto.randomUUID()}.webp`;
  return {
    id: crypto.randomUUID(),
    status: 'queued',
    preset: 'slow_zoom',
    prompt: null,
    image: `/api/uploads/${imageKey}`,
    imageKey,
    files: null,
    closedReason: null,
    failure: null,
    createdAt: new Date().toISOString(),
    expiresAt: null,
    ...change,
  };
}

/** What changes when a loop is ready: it waits 24 hours for its user. */
export const ready = (): Partial<Animation> => ({
  status: 'succeeded',
  files: makeFiles(),
  expiresAt: new Date(Date.now() + 24 * HOUR).toISOString(),
});

/** What the user can do in Motion: everything, unless changed. */
export const makeLimits = (change: Partial<MotionLimits> = {}): MotionLimits => ({
  isAvailable: true,
  falStyles: 'available',
  hasConsent: true,
  loopsPerDay: 3,
  loopsLeft: 3,
  resetsAt: '2027-01-02T00:00:00.000Z',
  tryAgainAt: null,
  ...change,
});
