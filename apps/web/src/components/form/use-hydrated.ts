import { useSyncExternalStore } from 'react';

const subscribe = () => () => {};

/**
 * False in the server HTML and during hydration, true once React runs the page in the browser.
 * The auth forms stay disabled until then: before hydration a submit goes to the browser instead
 * of our handler, and what the user typed may be reset when React takes over the inputs.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
