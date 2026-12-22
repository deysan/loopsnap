import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { preloadAvatar } from './preload-avatar';

/** An `<img>` whose loading the test controls. */
class FakeImage {
  static last: FakeImage;
  srcset = '';
  src = '';
  onload: () => void = () => {};
  onerror: () => void = () => {};
  constructor() {
    FakeImage.last = this;
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('Image', FakeImage);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('preloadAvatar', () => {
  it.each(['onload', 'onerror'] as const)(
    'waits for %s of the optimised picture',
    async (event) => {
      const done = vi.fn();
      const waiting = preloadAvatar('/api/uploads/a.webp', 56).then(done);
      await vi.advanceTimersByTimeAsync(100);
      expect(done).not.toHaveBeenCalled();
      expect(FakeImage.last.srcset).toContain(encodeURIComponent('/api/uploads/a.webp'));

      FakeImage.last[event]();
      await waiting;
      expect(done).toHaveBeenCalled();
    },
  );

  it('gives up on a picture that does not come', async () => {
    const waiting = preloadAvatar('/api/uploads/a.webp', 56);
    await vi.advanceTimersByTimeAsync(3_000);
    await expect(waiting).resolves.toBeUndefined();
  });
});
