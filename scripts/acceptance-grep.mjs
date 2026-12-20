// Which acceptance scenarios run: the Playwright specs in e2e/acceptance tag each test with the
// ticket it belongs to (`@T-4.3`), and only tickets that are shipped in docs/progress.md count.
// A shipped ticket's scenarios must keep passing; a ticket still in work is checked by hand during
// verify (`--grep @T-x.y`).
//
// e2e/playwright.config.ts imports `loadAcceptanceGrep`. As a CLI it prints the pattern:
//   node scripts/acceptance-grep.mjs   →   pass it to `playwright test --grep "<pattern>"`
// Only Node built-ins.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROGRESS_FILE = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../docs/progress.md',
);

/** A table row of the progress board: `| Epic 4 | T-4.3 | Title | shipped | [#31](…) |`. */
const ROW = /^\|[^|]*\|\s*(T-[A-Z0-9]+\.\d+)\s*\|[^|]*\|\s*([^|]*?)\s*\|/;

/** Matches no test title, for a board with no shipped ticket. */
const NOTHING = /(?!)/;

/**
 * Ids of the tickets whose status cell is exactly `shipped`.
 * @param {string} progressMarkdown
 * @returns {string[]}
 */
export function shippedTicketIds(progressMarkdown) {
  return progressMarkdown
    .split(/\r?\n/)
    .map((line) => ROW.exec(line))
    .filter((match) => match !== null && match[2] === 'shipped')
    .map((match) => /** @type {RegExpExecArray} */ (match)[1]);
}

/** @param {string} text */
function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * A pattern for Playwright's `grep` that matches the tag of any shipped ticket. The lookahead stops
 * `@T-4.1` from also matching `@T-4.10` or `@T-4.1.2`.
 * @param {string} progressMarkdown
 * @returns {RegExp}
 */
export function acceptanceGrep(progressMarkdown) {
  const ids = shippedTicketIds(progressMarkdown);
  if (ids.length === 0) return NOTHING;
  return new RegExp(`@(?:${ids.map(escapeRegExp).join('|')})(?![\\d.])`);
}

/**
 * @param {string} [path] the progress board, docs/progress.md by default
 * @returns {RegExp}
 */
export function loadAcceptanceGrep(path = PROGRESS_FILE) {
  return acceptanceGrep(readFileSync(path, 'utf8'));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  process.stdout.write(`${loadAcceptanceGrep().source}\n`);
}
