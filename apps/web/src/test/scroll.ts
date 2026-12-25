import { act } from '@testing-library/react';

type Watching = { element: Element; onChange: IntersectionObserverCallback };

const watching = new Map<IntersectionObserver, Watching>();

/** jsdom has no layout, so it has no `IntersectionObserver`: `scrollToEnd` says what is visible. */
export class FakeIntersectionObserver implements IntersectionObserver {
  readonly root = null;
  readonly rootMargin = '';
  readonly scrollMargin = '';
  readonly thresholds = [];

  constructor(private readonly onChange: IntersectionObserverCallback) {}

  observe(element: Element) {
    watching.set(this, { element, onChange: this.onChange });
  }
  unobserve() {
    watching.delete(this);
  }
  disconnect() {
    watching.delete(this);
  }
  takeRecords() {
    return [];
  }
}

/** The end of every list comes into view. Tells whether a list was waiting for that. */
export function scrollToEnd(): boolean {
  const all = [...watching];
  act(() => {
    for (const [observer, { element, onChange }] of all) {
      onChange([{ isIntersecting: true, target: element } as IntersectionObserverEntry], observer);
    }
  });
  return all.length > 0;
}
