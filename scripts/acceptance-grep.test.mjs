import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  acceptanceGrep,
  EXTRA_TICKETS_VARIABLE,
  extraTicketIds,
  loadAcceptanceGrep,
  PROGRESS_FILE,
  shippedTicketIds,
} from './acceptance-grep.mjs';

const board = `# Progress

| Epic | Ticket | Title | Status | PR |
|---|---|---|---|---|
| Epic 4 | T-4.1 | Auth client | shipped | [#29](https://example.com/29) |
| Epic 4 | T-4.2 | Route protection | shipped | [#30](https://example.com/30) |
| Epic 4 | T-4.3 | Redirects | in-review | |
| Epic 4 | T-4.10 | Imaginary | waiting-for-human-merge | |
| Epic B | T-B.1 | Spike | BLOCKED: shipped later | |
| Epic B | T-B.2 | Data model | todo | |
`;

describe('shippedTicketIds', () => {
  it('returns only the tickets whose status is exactly shipped', () => {
    expect(shippedTicketIds(board)).toEqual(['T-4.1', 'T-4.2']);
  });

  it('ignores the header, the separator and text outside the table', () => {
    expect(
      shippedTicketIds('Status values: `shipped`.\n| Epic | Ticket | Title | Status | PR |'),
    ).toEqual([]);
  });

  it('reads Windows line endings', () => {
    expect(shippedTicketIds(board.replaceAll('\n', '\r\n'))).toEqual(['T-4.1', 'T-4.2']);
  });
});

describe('acceptanceGrep', () => {
  const grep = acceptanceGrep(board);

  it.each([
    'A4.1 the browser talks only to the web app @T-4.1',
    'A4.5 pages need a session @T-4.2',
    '@T-4.2 tag first',
    'two tags @T-1.3 @T-4.1',
  ])('matches a shipped tag: %s', (title) => {
    expect(grep.test(title)).toBe(true);
  });

  it.each([
    'A4.10 sign-up takes the user home @T-4.3',
    'a later ticket with a longer number @T-4.10',
    'a sub-tag @T-4.1.2',
    'no tag at all',
    'T-4.1 without the at sign',
  ])('does not match: %s', (title) => {
    expect(grep.test(title)).toBe(false);
  });

  it('matches nothing when no ticket is shipped', () => {
    const none = acceptanceGrep('| Epic 4 | T-4.1 | Auth client | todo | |');
    expect(none.test('@T-4.1')).toBe(false);
    expect(none.test('')).toBe(false);
  });
});

describe('extraTicketIds', () => {
  it.each([undefined, '', '  ', ','])('is empty for %j', (value) => {
    expect(extraTicketIds(value)).toEqual([]);
  });

  it('splits on commas and spaces', () => {
    expect(extraTicketIds('T-5.1, T-5.2 T-B.10')).toEqual(['T-5.1', 'T-5.2', 'T-B.10']);
  });

  it.each(['5.1', '@T-5.1', 'T-5', 't-5.1', 'T-5.1.2', 'T-5.1|.*'])(
    'refuses %j, which is not a ticket id',
    (value) => {
      expect(() => extraTicketIds(value)).toThrow(EXTRA_TICKETS_VARIABLE);
    },
  );
});

describe('acceptanceGrep with tickets still in work', () => {
  const grep = acceptanceGrep(board, ['T-4.3', 'T-5.1']);

  it.each(['@T-4.1', '@T-4.2', 'A4.10 sign-up takes the user home @T-4.3', 'A5.1 layout @T-5.1'])(
    'matches shipped and extra tags: %s',
    (title) => {
      expect(grep.test(title)).toBe(true);
    },
  );

  it.each(['@T-4.10', '@T-5.10', '@T-5.1.2', '@T-5.2'])('does not match: %s', (title) => {
    expect(grep.test(title)).toBe(false);
  });

  it('works when nothing is shipped yet', () => {
    const only = acceptanceGrep('| Epic 5 | T-5.1 | Layout | in-progress | |', ['T-5.1']);
    expect(only.test('@T-5.1')).toBe(true);
    expect(only.test('@T-4.1')).toBe(false);
  });

  it('lists an id that is both shipped and extra once', () => {
    expect(acceptanceGrep(board, ['T-4.1']).source).toBe(acceptanceGrep(board).source);
  });
});

describe('the real progress board', () => {
  it('adds the tickets from the variable, and refuses a bad value', () => {
    expect(loadAcceptanceGrep(PROGRESS_FILE, 'T-99.1').test('@T-99.1')).toBe(true);
    expect(loadAcceptanceGrep(PROGRESS_FILE, '').test('@T-99.1')).toBe(false);
    expect(() => loadAcceptanceGrep(PROGRESS_FILE, 'oops')).toThrow(EXTRA_TICKETS_VARIABLE);
  });

  it('reads the variable from the environment in the CLI', () => {
    const script = fileURLToPath(new URL('./acceptance-grep.mjs', import.meta.url));
    const out = execFileSync(process.execPath, [script], {
      encoding: 'utf8',
      env: { ...process.env, [EXTRA_TICKETS_VARIABLE]: 'T-99.1' },
    }).trim();
    expect(new RegExp(out).test('@T-99.1')).toBe(true);
  });

  it('parses, and its shipped tickets include the first one', () => {
    expect(loadAcceptanceGrep().test('@T-0.1')).toBe(true);
  });

  it('prints the pattern as a CLI', () => {
    const script = fileURLToPath(new URL('./acceptance-grep.mjs', import.meta.url));
    const out = execFileSync(process.execPath, [script], { encoding: 'utf8' }).trim();
    expect(out).toBe(loadAcceptanceGrep().source);
  });
});
