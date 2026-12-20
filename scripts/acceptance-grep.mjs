// Which acceptance scenarios run: the Playwright specs in e2e/acceptance tag each test with the
// ticket it belongs to (`@T-4.3`), and only tickets that are shipped in docs/progress.md count.
// A shipped ticket's scenarios must keep passing. A ticket still in work is added during verify
// through the ACCEPTANCE_TICKETS variable (comma- or space-separated ids, e.g. `T-5.1`): Playwright
// combines the project's grep with a CLI `--grep`, so the CLI alone can never reach an unshipped tag.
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

/** A ticket id as the board and the test tags write it. */
const TICKET_ID = /^T-[A-Z0-9]+\.\d+$/;

/** The environment variable that adds tickets still in work to the shipped ones. */
export const EXTRA_TICKETS_VARIABLE = 'ACCEPTANCE_TICKETS';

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
 * The ticket ids in ACCEPTANCE_TICKETS, separated by commas or spaces. A word that is not a ticket
 * id is an error, not ignored: a typo would otherwise run none of the scenarios meant to be checked.
 * @param {string | undefined} value
 * @returns {string[]}
 */
export function extraTicketIds(value) {
  const ids = (value ?? '').split(/[\s,]+/).filter(Boolean);
  const invalid = ids.filter((id) => !TICKET_ID.test(id));
  if (invalid.length > 0) {
    throw new Error(
      `${EXTRA_TICKETS_VARIABLE} holds ${invalid.map((id) => JSON.stringify(id)).join(', ')}, ` +
        'which is not a ticket id like T-5.1',
    );
  }
  return ids;
}

/**
 * A pattern for Playwright's `grep` that matches the tag of any shipped ticket, plus the extra
 * tickets given. The lookahead stops `@T-4.1` from also matching `@T-4.10` or `@T-4.1.2`.
 * @param {string} progressMarkdown
 * @param {string[]} [extraIds] tickets still in work whose scenarios should run too
 * @returns {RegExp}
 */
export function acceptanceGrep(progressMarkdown, extraIds = []) {
  const ids = [...new Set([...shippedTicketIds(progressMarkdown), ...extraIds])];
  if (ids.length === 0) return NOTHING;
  return new RegExp(`@(?:${ids.map(escapeRegExp).join('|')})(?![\\d.])`);
}

/**
 * @param {string} [path] the progress board, docs/progress.md by default
 * @param {string | undefined} [extra] the ACCEPTANCE_TICKETS value, from the environment by default
 * @returns {RegExp}
 */
export function loadAcceptanceGrep(
  path = PROGRESS_FILE,
  extra = process.env[EXTRA_TICKETS_VARIABLE],
) {
  return acceptanceGrep(readFileSync(path, 'utf8'), extraTicketIds(extra));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  process.stdout.write(`${loadAcceptanceGrep().source}\n`);
}
