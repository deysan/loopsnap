import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { appendLog } from '../ticket.mjs';
import { parseBoard, parseMetrics, parseReport, parseTicket, readDocs } from './read.mjs';

const DOCS = join(import.meta.dirname, 'fixtures/docs');
/** @param {string} name */
const fixture = (name) => readFileSync(join(DOCS, name), 'utf8');
const BOARD = fixture('progress.md');
const METRICS = fixture('agent-metrics.md');
const TICKET = fixture('tickets/T-2.2.md');
const KNOWN = new Set(['T-1.1', 'T-1.2', 'T-2.1', 'T-2.2', 'T-3.1', 'T-F.1']);
const ALLOWED = ['todo', 'verifying', 'shipped', 'BLOCKED: <reason>'];

/**
 * Runs a parser and returns its value with the problems as "line: message".
 * @template T
 * @param {(report: import('./read.mjs').Report) => T} parse
 */
function collect(parse) {
  /** @type {string[]} */
  const problems = [];
  const value = parse((line, message) => void problems.push(`${line}: ${message}`));
  return { value, problems };
}
/**
 * Replaces a text that must be there, so that a test cannot pass by accident.
 * @param {string} text
 * @param {string} from
 * @param {string} to
 */
function change(text, from, to) {
  expect(text).toContain(from);
  return text.replace(from, () => to);
}

describe('parseBoard', () => {
  /** @param {string} text */
  const board = (text) => collect((report) => parseBoard(text, report));

  it('reads the rows', () => {
    const { value, problems } = board(BOARD);
    expect(problems).toEqual([]);
    expect(value.rows).toHaveLength(6);
    expect(value.ids).toEqual(KNOWN);
    expect(value.rows[0]).toEqual({
      id: 'T-1.1',
      epic: '1',
      title: 'Login & signup',
      status: 'shipped',
    });
    expect(value.rows[5]?.epic).toBe('F');
  });

  it('accepts a blocked ticket with a reason only', () => {
    const blocked = change(BOARD, 'pipeline | todo', 'pipeline | BLOCKED: no key');
    expect(board(blocked).problems).toEqual([]);
    for (const status of ['BLOCKED', 'BLOCKED:', 'BLOCKED <reason>']) {
      expect(board(change(BOARD, 'pipeline | todo', `pipeline | ${status}`)).problems).toHaveLength(
        1,
      );
    }
  });

  it.each([
    ['an unknown status', 'pipeline | todo', 'pipeline | doing', /^10: the status is "doing"/],
    ['an id twice', '| T-1.2 |', '| T-1.1 |', /^8: T-1.1 is in the table twice/],
    ['a wrong id', '| T-1.2 |', '| T1.2 |', /^8: "Ticket" is "T1.2"/],
    ['a missing cell', '| shipped | #12 |', '| #12 |', /^8: the row has 4 cells, expected 5/],
    ['the wrong epic', 'Epic 1 | T-1.2', 'Epic 2 | T-1.2', /^8: "Epic" is "Epic 2"/],
    ['no list of statuses', 'Status values:', 'Values:', /^1: there is no line "Status values:"/],
  ])('reports %s', (_, from, to, expected) => {
    const { problems } = board(change(BOARD, from, to));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(expected);
  });

  it('reports a file without a table', () => {
    const { value, problems } = board(BOARD.slice(0, BOARD.indexOf('| Epic |')));
    expect(value).toEqual({ rows: [], ids: null });
    expect(problems).toEqual([expect.stringMatching(/^1: there is no table/)]);
  });
});

describe('parseMetrics', () => {
  /** @param {string} text */
  const metrics = (text) => collect((report) => parseMetrics(text, KNOWN, report));

  it('reads the rows', () => {
    const { value, problems } = metrics(METRICS);
    expect(problems).toEqual([]);
    expect(value).toHaveLength(4);
    // The Notes of this row have an escaped `\|`.
    expect(value[0]).toEqual({
      id: 'T-1.1',
      lane: 'full',
      started: '2026-01-05',
      shipped: '2026-01-05',
      rounds: 2,
      findings: [0, 1, 3, 2],
      ci: { kind: 'recorded', runs: 1 },
      rescue: 1,
      learning: 0,
    });
    expect(value[1]?.ci).toEqual({ kind: 'not-recorded' });
    expect(value[2]).toMatchObject({ lane: 'you build', rounds: 3, learning: 2 });
    expect(value[3]).toMatchObject({ lane: 'full', ci: { kind: 'no-ci' } });
  });

  it('reads Windows line ends as the same rows', () => {
    const windows = METRICS.replaceAll('\n', '\r\n');
    expect(metrics(windows)).toEqual(metrics(METRICS));
    const broken = change(windows, '0/0/1/0', '0/0/1');
    expect(metrics(broken).problems[0]).toMatch(/^8: /);
  });

  it.each([
    ['a missing cell', '| +5 / -1 | |', '| +5 / -1 |', '8: the row has 12 cells, expected 13'],
    ['an extra cell', '| +5 / -1 | |', '| +5 / -1 | | x |', '8: the row has 14 cells'],
    ['three findings', '0/0/1/0', '0/0/1', '8: "Findings B/M/m/n" is "0/0/1", expected four'],
    ['an empty CI cell', 'see PR #12', '', '8: "CI runs to green" is ""'],
    ['CI as other words', 'see PR #12', 'green', '8: "CI runs to green" is "green"'],
    ['no CI run', 'see PR #12', '0', '8: "CI runs to green" is "0"'],
    ['an impossible date', '2026-01-08 |', '2026-02-30 |', '9: "Shipped" is "2026-02-30"'],
    ['a month 13', '2026-01-08 |', '2026-13-01 |', '9: "Shipped" is "2026-13-01"'],
    ['an unknown lane', '| light |', '| lite |', '8: "Lane" is "lite"'],
    ['rounds as a word', '| 3 (2 + 1) |', '| three |', '9: "Review rounds" is "three"'],
    ['rescues glued to a text', '| 1 (no token) |', '| 1x |', '7: "Rescue interventions" is "1x"'],
    ['empty learning', '| 2 (the human wrote the module) |', '| |', '9: "Learning interventions"'],
    ['an id twice', '| T-1.2 |', '| T-1.1 |', '8: T-1.1 is in the table twice'],
    ['an id that is not on the board', '| T-1.2 |', '| T-1.9 |', '8: T-1.9 is not on the board'],
    ['an id with a typo', '| T-1.2 |', '| T1.2 |', '8: "Ticket" is "T1.2"'],
    ['a row without its first border', '| T-1.2 | light', 'T1.2 | light', '8: "Ticket" is "T1.2"'],
    ['a row behind an empty line', '| T-1.2 |', '\n| T1.2 |', '9: "Ticket" is "T1.2"'],
    ['a changed header', '| Review rounds |', '| Rounds |', '5: the table header changed'],
    ['no line under the header', '|---|---|', 'x|---|', '6: expected the line |---|'],
  ])('reports %s', (_, from, to, expected) => {
    const { problems } = metrics(change(METRICS, from, to));
    expect(problems).toHaveLength(1);
    expect(problems[0]?.startsWith(expected), problems[0]).toBe(true);
  });

  it('reports every broken row and every broken cell', () => {
    const twoRows = change(change(METRICS, '0/0/1/0', '0/0'), '1/0/2/4', 'none');
    const three = change(twoRows, '| light |', '| lite |');
    expect(metrics(three).problems.map((problem) => problem.split(':')[0])).toEqual([
      '8',
      '8',
      '9',
    ]);
  });
});

describe('parseTicket', () => {
  const board = { known: KNOWN, allowed: ALLOWED };
  /** @param {string} text */
  const ticket = (text, id = 'T-2.2') => collect((report) => parseTicket(text, id, board, report));
  const row = '| implement | failed |  | model-b | 10 | 2.5 | 5000 | 300000 | 0 |';

  it('reads the status and the rows of the driver, not a table that the plan quotes', () => {
    const { value, problems } = ticket(TICKET);
    expect(problems).toEqual([]);
    expect(value).toMatchObject({ id: 'T-2.2', status: 'verifying', verdict: '' });
    expect(value.runs.map(({ step, result, turns }) => [step, result, turns])).toEqual([
      ['plan', 'done', 20],
      ['implement', 'failed', 10],
      ['implement', 'done', 60],
    ]);
  });

  it('takes the verdict of the latest review', () => {
    const reviews =
      '## Review (round 1)\nVerdict: **CHANGES REQUESTED**\n\n## Review (round 2)\nVerdict: **APPROVE**.\n';
    const text = change(TICKET, '## Metrics', `${reviews}\n## Metrics`);
    expect(ticket(text).value.verdict).toBe('APPROVE');
  });

  it('is fine without a table of the driver', () => {
    const { value, problems } = ticket(fixture('tickets/T-1.1.md'), 'T-1.1');
    expect(problems).toEqual([]);
    expect(value.runs).toEqual([]);
  });

  it('knows the table that the driver writes today', () => {
    const numbers = { turns: 3, minutes: 1.5, output: 10, cached: 20 };
    const text = appendLog(fixture('tickets/T-1.1.md'), [
      { step: 'plan', result: 'done', code: 'abc', model: 'm', ...numbers, cost: 0.1 },
      { step: 'verify', result: 'PASS', code: 'abc', model: 'm', ...numbers, cost: 0.2 },
    ]);
    expect(ticket(text, 'T-1.1')).toMatchObject({ value: { runs: [{}, {}] }, problems: [] });
    // Proof that the check looks at this table, whatever its heading is called.
    const broken = change(text, '| 0.2 |', '| much |');
    expect(ticket(broken, 'T-1.1').problems).toEqual([
      expect.stringContaining('"Estimate, $" is "much"'),
    ]);
  });

  it.each([
    ['no status', 'Status: verifying\n', '', '1: the status is ""'],
    ['an unknown status', 'Status: verifying', 'Status: done', '3: the status is "done"'],
    ['a word as minutes', '| 10 | 2.5 |', '| 10 | long |', '24: "Minutes" is "long"'],
    ['an empty cell for tokens', '| 5000 |', '| |', '24: "Output tokens" is ""'],
    ['an empty estimate', '300000 | 0 |', '300000 | |', '24: "Estimate, $" is ""'],
    ['a missing cell', '| failed |  |', '| failed |', '24: the row of the driver has 8 cells'],
    ['a row without its first border', row, row.slice(2), '24: the row is cut off'],
    [
      'a row behind an empty line',
      '| implement | failed',
      '\n| implement | failed',
      '25: the row is cut off',
    ],
  ])('reports %s', (_, from, to, expected) => {
    const { problems } = ticket(change(TICKET, from, to));
    expect(problems[0]?.startsWith(expected), problems[0]).toBe(true);
  });

  it('reports a heading without rows', () => {
    const text = TICKET.slice(0, TICKET.lastIndexOf('| plan |'));
    expect(ticket(text).problems).toEqual([expect.stringMatching(/^20: .* has no rows/)]);
  });

  const HEADING = '### Steps run by the driver';
  const HEAD = '| Step | Result | Code | Model | Turns |';
  /**
   * Changes the driver's own table, which is behind the one that the plan quotes.
   * @param {string} from
   * @param {string} to
   */
  const inLog = (from, to) => {
    const at = TICKET.lastIndexOf(HEADING);
    return TICKET.slice(0, at) + change(TICKET.slice(at), from, to);
  };

  it.each([
    ['no line under the header', '|---|---|---|---|---|---|---|---|---|\n', '', '22: expected the'],
    ['a space behind the heading', HEADING, `${HEADING} `, '20: this looks like'],
    ['a heading of another level', HEADING, '#### Steps run by the driver', '20: this looks like'],
    ['a heading in other words', HEADING, '### Steps of the driver', '21: this looks like'],
    ['no heading', `${HEADING}\n`, '', '20: this looks like'],
    ['a changed header', HEAD, '| Step | Outcome | Code | Model | Turns |', '20: .* has no rows'],
    [
      'a second table of the driver',
      HEADING,
      `${HEADING}\n${HEAD} Minutes | Output tokens | Cached tokens | Estimate, $ |\n\n${HEADING}`,
      '20: this looks like',
    ],
  ])('reports a table of the driver with %s', (_, from, to, expected) => {
    const { problems } = ticket(inLog(from, to));
    expect(problems).toEqual([expect.stringMatching(new RegExp(`^${expected}`))]);
  });

  it('reports a table of the driver that is in front of the Metrics', () => {
    const [before, metrics] = [
      TICKET.slice(0, TICKET.lastIndexOf('## Metrics')),
      TICKET.slice(TICKET.lastIndexOf('## Metrics')),
    ];
    const second = `${TICKET}\n## Metrics\n- Model: model-b\n`;
    expect(ticket(second).problems).toEqual([expect.stringMatching(/^20: this looks like/)]);
    const log = metrics.slice(metrics.indexOf(HEADING));
    const moved = `${before}Verdict: **APPROVE**\n\n${log}\n## Metrics\n- Model: model-b\n`;
    expect(ticket(moved).problems).toEqual([expect.stringMatching(/^19: this looks like/)]);
  });

  it('is fine with other tables and texts behind the Metrics', () => {
    const other =
      '- The steps run by the driver took 26 minutes.\n\n| Check | Result |\n|---|---|\n| a | b |\n';
    expect(ticket(inLog(HEADING, `${other}\n${HEADING}`)).problems).toEqual([]);
    expect(ticket(`${TICKET}\n## Closing\n${other}`).problems).toEqual([]);
  });

  it('reports a file whose ticket is not on the board', () => {
    expect(ticket(TICKET, 'T-2.2-old').problems).toEqual(['1: T-2.2-old is not on the board']);
  });
});

describe('parseReport', () => {
  /** @param {string} text */
  const report = (text) => collect((add) => parseReport(text, '1', add));

  it('reads both wordings', () => {
    expect(report(fixture('tickets/EPIC-1-report.md'))).toEqual({
      value: { epic: '1', rounds: 3, findings: [0, 1, 4, 2], rescue: 1, learning: 0 },
      problems: [],
    });
    expect(report(fixture('tickets/EPIC-2-report.md'))).toEqual({
      value: { epic: '1', rounds: 3, findings: [1, 0, 2, 4], rescue: 0, learning: 2 },
      problems: [],
    });
  });

  it.each([
    ['the section', '## Agent process', '## Process', '1: there is no section'],
    ['the rounds', '- Review rounds total: 3', '- Reviews: 3', '3: the review rounds are not'],
    ['the findings', '0 / 1 / 4 / 2', '0 / 1 / 4', '3: the findings are not found'],
    ['the rescues', '- Rescue interventions: 1', '- Rescues: 1', '3: the rescue interventions'],
    ['the learning', '- Learning interventions: 0', '- None', '3: the learning interventions'],
  ])('reports a report without %s', (_, from, to, expected) => {
    const { value, problems } = report(change(fixture('tickets/EPIC-1-report.md'), from, to));
    expect(value).toBeNull();
    expect(problems).toHaveLength(1);
    expect(problems[0]?.startsWith(expected), problems[0]).toBe(true);
  });
});

describe('readDocs', () => {
  it('reads the whole folder', () => {
    const { records, problems } = readDocs(DOCS);
    expect(problems).toEqual([]);
    expect(records.board).toHaveLength(6);
    expect(records.metrics).toHaveLength(4);
    expect(records.tickets.map(({ id }) => id)).toEqual([
      'T-1.1',
      'T-1.2',
      'T-2.1',
      'T-2.2',
      'T-F.1',
    ]);
    expect(records.reports.map(({ epic }) => epic)).toEqual(['1', '2']);
  });

  describe('with a malformed board', () => {
    let folder = '';
    afterEach(() => rmSync(folder, { recursive: true, force: true }));
    /**
     * The problems of the fixtures after one change of the board.
     * @param {string} from
     * @param {string} to
     */
    const problemsWith = (from, to) => {
      folder = mkdtempSync(join(tmpdir(), 'dashboard-read-'));
      cpSync(DOCS, folder, { recursive: true });
      writeFileSync(join(folder, 'progress.md'), change(BOARD, from, to));
      return readDocs(folder).problems.map(({ file, line }) => `${file.split('/').at(-1)}:${line}`);
    };

    // The metrics row, the ticket file and the epic report of these tickets are fine.
    it.each([
      ['a missing cell', '| shipped | #12 |', '| #12 |', 'progress.md:8'],
      ['a wrong id', '| T-1.2 |', '| T1.2 |', 'progress.md:8'],
      ['an id twice', '| T-1.2 |', '| T-1.1 |', 'progress.md:8'],
    ])('reports only the row with %s', (_, from, to, expected) => {
      expect(problemsWith(from, to)).toEqual([expected]);
    });

    it('still misses a ticket when only a status is wrong', () => {
      const row = '| Epic 1 | T-1.2 | Form fields | shipped | #12 |\n';
      const wrong = BOARD.replace(row, '').replace('pipeline | todo', 'pipeline | doing');
      expect(problemsWith(BOARD, wrong)).toEqual([
        'progress.md:9',
        'agent-metrics.md:8',
        'T-1.2.md:1',
      ]);
    });
  });
});
