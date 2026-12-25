import { useEffect, useEffectEvent, useReducer } from 'react';

/** How long one slide is shown. */
export const SLIDE_MS = 5_000;
export const TICK_MS = 100;

type State = {
  index: number;
  /** How long the current slide has been shown, without the pauses. All of it: the show is over. */
  elapsed: number;
};
type Action = { type: 'tick' | 'next' | 'previous'; count: number };

function reducer(state: State, { type, count }: Action): State {
  const next =
    state.index + 1 < count
      ? { index: state.index + 1, elapsed: 0 }
      : { index: state.index, elapsed: SLIDE_MS };
  switch (type) {
    case 'tick': {
      const elapsed = state.elapsed + TICK_MS;
      return elapsed >= SLIDE_MS ? next : { ...state, elapsed };
    }
    case 'next':
      return next;
    case 'previous':
      return state.index === 0 ? state : { index: state.index - 1, elapsed: 0 };
  }
}

type SlideshowOptions = {
  count: number;
  /** The slide to begin with; later changes do nothing. */
  start?: number;
  /** Whether the time stands still on this slide, for example because it has not loaded yet. */
  isPaused: (index: number) => boolean;
  /** Called once, when the last slide has had its time or the user goes on from it. */
  onEnd: () => void;
};

/**
 * Goes through `count` slides by itself and ends after the last one. A pause keeps the time the
 * current slide has already had; moving by hand gives the new slide its full time.
 */
export function useSlideshow({ count, start = 0, isPaused, onEnd }: SlideshowOptions) {
  const [{ index, elapsed }, dispatch] = useReducer(reducer, { index: start, elapsed: 0 });
  const isOver = elapsed >= SLIDE_MS;
  const isStopped = isOver || isPaused(index);
  const end = useEffectEvent(onEnd);

  useEffect(() => {
    if (isStopped) return;
    const timer = setInterval(() => dispatch({ type: 'tick', count }), TICK_MS);
    return () => clearInterval(timer);
  }, [isStopped, count]);

  useEffect(() => {
    if (isOver) end();
  }, [isOver]);

  return {
    index,
    /** How much of the current slide's time has passed, from 0 to 100. */
    progress: (elapsed / SLIDE_MS) * 100,
    next: () => dispatch({ type: 'next', count }),
    previous: () => dispatch({ type: 'previous', count }),
  };
}
