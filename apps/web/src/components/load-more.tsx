'use client';

import { useEffect, useRef, type RefObject } from 'react';

import { isUnauthorized } from '@/lib/api-errors';

import { LoadError } from './load-error';

/** How far below the visible part the next page is asked for. */
const DISTANCE = '600px';

type LoadMoreProps = {
  /** An infinite query that has its first page. */
  query: {
    error: unknown;
    hasNextPage: boolean;
    isFetching: boolean;
    isFetchingNextPage: boolean;
    isFetchNextPageError: boolean;
    fetchNextPage: () => Promise<unknown>;
  };
  /** Shown when the next page could not be loaded. */
  errorMessage: string;
  /** The element that scrolls; the page itself by default. */
  scroller?: RefObject<HTMLElement | null>;
};

/**
 * Stands below a list. Asks for the next page when the reader comes near the end, and says when that
 * is under way or has failed.
 */
export function LoadMore({ query, errorMessage, scroller }: LoadMoreProps) {
  const { error, hasNextPage, isFetching, isFetchingNextPage, isFetchNextPageError } = query;
  const { fetchNextPage } = query;
  const end = useRef<HTMLDivElement>(null);
  // After a failure only the reader asks again. A 401 is already on its way to the sign-in page.
  const hasFailed = isFetchNextPageError && !isUnauthorized(error);
  const canLoad = hasNextPage && !isFetching && !isFetchNextPageError;

  // Starts anew after each page: a new observer tells where the end is now, so a page that does
  // not fill the screen is followed by the next one.
  useEffect(() => {
    if (!canLoad || !end.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some(({ isIntersecting }) => isIntersecting)) void fetchNextPage();
      },
      { root: scroller?.current ?? null, rootMargin: `0px 0px ${DISTANCE}` },
    );
    observer.observe(end.current);
    return () => observer.disconnect();
  }, [canLoad, fetchNextPage, scroller]);

  return (
    // Always there, because it takes the focus when "Try again" goes away with the error.
    <div ref={end} tabIndex={-1} className="min-h-px outline-none">
      {hasFailed ? (
        <LoadError
          message={errorMessage}
          isRetrying={isFetching}
          onRetry={() => {
            end.current?.focus({ preventScroll: true });
            void fetchNextPage();
          }}
        />
      ) : isFetchingNextPage ? (
        <p role="status" className="py-4 text-center text-sm text-muted-foreground">
          Loading more…
        </p>
      ) : null}
    </div>
  );
}
