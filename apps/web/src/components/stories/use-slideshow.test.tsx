import { act, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SLIDE_MS, TICK_MS, useSlideshow } from './use-slideshow';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const onEnd = vi.fn();
beforeEach(() => onEnd.mockReset());

const start = (count: number, isPaused = false) =>
  renderHook(
    (props: { isPaused: boolean }) =>
      useSlideshow({ count, isPaused: () => props.isPaused, onEnd }),
    {
      initialProps: { isPaused },
      // Effects run twice, so a timer without its cleanup would count double.
      wrapper: StrictMode,
    },
  );
/** Lets time go by one tick at a time, so that React renders in between, as in a browser. */
const pass = (ms: number) => {
  for (let passed = 0; passed < ms; passed += TICK_MS) {
    act(() => {
      vi.advanceTimersByTime(TICK_MS);
    });
  }
};

describe('useSlideshow', () => {
  it('shows every slide for its time, then ends', () => {
    const { result } = start(2);
    pass(SLIDE_MS / 2);
    expect(result.current).toMatchObject({ index: 0, progress: 50 });
    pass(SLIDE_MS / 2);
    expect(result.current).toMatchObject({ index: 1, progress: 0 });
    pass(SLIDE_MS - TICK_MS);
    expect(onEnd).not.toHaveBeenCalled();
    pass(TICK_MS);
    // The last slide stays, with its time full, for whoever still shows it.
    expect(result.current).toMatchObject({ index: 1, progress: 100 });
    expect(vi.getTimerCount()).toBe(0);
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it('starts at the given slide, with the ones before it within reach', () => {
    const { result } = renderHook(() =>
      useSlideshow({ count: 3, start: 2, isPaused: () => false, onEnd }),
    );
    expect(result.current).toMatchObject({ index: 2, progress: 0 });
    act(() => result.current.previous());
    expect(result.current.index).toBe(1);
    pass(SLIDE_MS * 2);
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it('ends after a single slide', () => {
    start(1);
    pass(SLIDE_MS);
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it('keeps the time of the slide during a pause', () => {
    const { result, rerender } = start(2);
    pass(3_000);
    rerender({ isPaused: true });
    pass(SLIDE_MS * 3);
    expect(result.current).toMatchObject({ index: 0, progress: 60 });
    rerender({ isPaused: false });
    pass(2_000);
    expect(result.current).toMatchObject({ index: 1, progress: 0 });
  });

  it('can wait on one slide only', () => {
    const { result } = renderHook(() =>
      useSlideshow({ count: 3, isPaused: (index) => index === 1, onEnd }),
    );
    pass(SLIDE_MS * 3);
    expect(result.current).toMatchObject({ index: 1, progress: 0 });
  });

  it('gives a slide its full time after a step by hand', () => {
    const { result } = start(3);
    pass(3_000);
    act(() => result.current.next());
    expect(result.current).toMatchObject({ index: 1, progress: 0 });
    pass(3_000);
    act(() => result.current.previous());
    expect(result.current).toMatchObject({ index: 0, progress: 0 });
  });

  it('ends with a step from the last slide, even in a pause, but does not go back from the first', () => {
    const { result, rerender } = start(2);
    pass(1_000);
    act(() => result.current.previous());
    expect(result.current).toMatchObject({ index: 0, progress: 20 });
    act(() => result.current.next());
    expect(onEnd).not.toHaveBeenCalled();
    rerender({ isPaused: true });
    act(() => result.current.next());
    expect(result.current.index).toBe(1);
    expect(onEnd).toHaveBeenCalledOnce();
  });

  it('leaves no timer behind', () => {
    const { unmount } = start(2);
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
