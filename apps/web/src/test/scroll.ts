import { act } from '@testing-library/react';

type Watching = { element: Element; onChange: IntersectionObserverCallback };

const watching = new Map<IntersectionObserver, Watching>();

/** jsdom has no layout, so it has no `IntersectionObserver`: the functions below say what is visible. */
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

function show(targets: [IntersectionObserver, Watching][], ratio: number): void {
  act(() => {
    for (const [observer, { element, onChange }] of targets) {
      const entry = { isIntersecting: ratio > 0, intersectionRatio: ratio, target: element };
      onChange([entry as IntersectionObserverEntry], observer);
    }
  });
}

/** The end of every list comes into view. Tells whether a list was waiting for that. */
export function scrollToEnd(): boolean {
  // The loops of Motion watch their video.
  const lists = [...watching].filter(([, { element }]) => !(element instanceof HTMLVideoElement));
  show(lists, 1);
  return lists.length > 0;
}

/** This much of one element is in view from now on, from 0 to 1. The other elements do not move. */
export function scrollTo(element: Element, ratio: number): void {
  const targets = [...watching].filter(([, target]) => target.element === element);
  if (targets.length === 0) throw new Error('Nothing watches this element');
  show(targets, ratio);
}
