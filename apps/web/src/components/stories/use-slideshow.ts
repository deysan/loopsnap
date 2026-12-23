import { useEffect, useReducer } from 'react';

/** How long one slide is shown. */
export const SLIDE_MS = 5_000;
export const TICK_MS = 100;

type State = {
  index: number;
  /** How long the current slide has been shown, without the pauses. */
  elapsed: number;
};
type Action = { type: 'tick' | 'next' | 'previous'; count: number };

const START: State = { index: 0, elapsed: 0 };

function reducer(state: State, { type, count }: Action): State {
  const next = { index: (state.index + 1) % count, elapsed: 0 };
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
  /** Whether the time stands still on this slide, for example because it has not loaded yet. */
  isPaused: (index: number) => boolean;
};

/**
 * Goes through `count` slides by itself, from the last one back to the first. A pause keeps the
 * time the current slide has already had; moving by hand gives the new slide its full time.
 */
export function useSlideshow({ count, isPaused }: SlideshowOptions) {
  const [{ index, elapsed }, dispatch] = useReducer(reducer, START);
  const isStopped = isPaused(index);

  useEffect(() => {
    if (isStopped) return;
    const timer = setInterval(() => dispatch({ type: 'tick', count }), TICK_MS);
    return () => clearInterval(timer);
  }, [isStopped, count]);

  return {
    index,
    /** How much of the current slide's time has passed, from 0 to 100. */
    progress: (elapsed / SLIDE_MS) * 100,
    next: () => dispatch({ type: 'next', count }),
    previous: () => dispatch({ type: 'previous', count }),
  };
}
