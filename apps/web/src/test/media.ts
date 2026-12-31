import { act, fireEvent } from '@testing-library/react';
import { vi } from 'vitest';

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

let isReduced = false;
const listeners = new Set<() => void>();

/** jsdom has no `matchMedia`. This one knows only the setting "reduce motion". */
export const fakeMatchMedia = (query: string): MediaQueryList =>
  ({
    media: query,
    get matches() {
      return query === REDUCED_MOTION && isReduced;
    },
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
  }) as unknown as MediaQueryList;

/** The user changes "reduce motion" in their system. */
export function setReducedMotion(next: boolean): void {
  act(() => {
    isReduced = next;
    for (const listener of listeners) listener();
  });
}

/**
 * jsdom plays no video. From now on `play()` and `pause()` send the events of a browser; `play()` is
 * refused as long as `refuse` is on.
 */
export function fakeVideos() {
  const paused = new WeakMap<HTMLMediaElement, boolean>();
  const state = { refuse: false };
  const isPaused = (video: HTMLMediaElement) => paused.get(video) ?? true;
  vi.spyOn(HTMLMediaElement.prototype, 'paused', 'get').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    return isPaused(this);
  });
  const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (
    this: HTMLMediaElement,
  ) {
    if (state.refuse) return Promise.reject(new DOMException('no click', 'NotAllowedError'));
    if (isPaused(this)) {
      paused.set(this, false);
      fireEvent.play(this);
    }
    return Promise.resolve();
  });
  const stop = function (this: HTMLMediaElement) {
    if (isPaused(this)) return;
    paused.set(this, true);
    fireEvent.pause(this);
  };
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(stop);
  const load = vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(stop);
  return { state, play, load };
}
