// Code inside evaluate() runs in the browser, so this file needs the DOM types.
/// <reference lib="dom" />

import { expect, type Page } from '@playwright/test';

/**
 * Waits until everything on the page has finished fading, moving or changing colour. A dialog is
 * visible and has the focus before that, and a scan would measure its half-faded colours.
 *
 * Animations without an end, such as a loading spinner, are not waited for.
 */
export async function expectAnimationsOver(page: Page): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            document
              .getAnimations()
              .filter(
                ({ playState, effect }) =>
                  playState === 'running' && effect?.getComputedTiming().endTime !== Infinity,
              ).length,
        ),
      { message: 'the animations on the page are over' },
    )
    .toBe(0);
}
