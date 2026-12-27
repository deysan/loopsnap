// The records in docs/ as data, for the dashboard. A record that does not fit its rule is a problem
// with its file and line, never a value that was left out: a wrong number is worse than no page.
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import { field, readLog, rounds } from '../ticket.mjs';

/**
 * @typedef {{ file: string, line: number, message: string }} Problem
 * @typedef {(line: number, message: string) => void} Report adds a problem of one file
 * @typedef {[blocker: number, major: number, minor: number, nit: number]} Findings
 *
 * @typedef {{ id: string, epic: string, title: string, status: string }} BoardRow
 * @typedef {{ kind: 'recorded', runs: number } | { kind: 'not-recorded' } | { kind: 'no-ci' }} CiRuns
 *
 * @typedef {object} MetricsRow
 * @property {string} id
 * @property {'full' | 'light' | 'you build'} lane
 * @property {string} started
 * @property {string} shipped
 * @property {number} rounds
 * @property {Findings} findings
 * @property {CiRuns} ci
 * @property {number} rescue
 * @property {number} learning
 *
 * @typedef {object} Ticket
 * @property {string} id
 * @property {string} status
 * @property {string} verdict of the latest review, or an empty string
 * @property {import('../ticket.mjs').LogRow[]} runs
 *
 * @typedef {{ epic: string, rounds: number, findings: Findings, rescue: number, learning: number }} EpicReport
 *
 * @typedef {object} Records
 * @property {BoardRow[]} board
 * @property {MetricsRow[]} metrics
 * @property {Ticket[]} tickets
 * @property {EpicReport[]} reports
 */

const BOARD_COLUMNS = ['Epic', 'Ticket', 'Title', 'Status', 'PR'];
const METRICS_COLUMNS = [
  'Ticket',
  'Lane',
  'Model',
  'Second review',
  'Started',
  'Shipped',
  'Review rounds',
  'Findings B/M/m/n',
  'CI runs to green',
  'Rescue interventions',
  'Learning interventions',
  'Lines +/-',
  'Notes',
];
/** As `ticket.mjs` writes it. */
const LOG_HEADING = '### Steps run by the driver';
/** Nearly the heading: another level, a space or a sign too many. */
const LIKE_LOG_HEADING = /^\W*steps run by the driver\W*$/i;
const LOG_CELLS = 9;
const LOG_NUMBERS = ['Turns', 'Minutes', 'Output tokens', 'Cached tokens', 'Estimate, $'];

/** The line `|---|---|` under a table header. */
const RULE = /^\|[\s:|-]+$/;

const TICKET_ID = /^T-(\d+|[A-Z])\.\d+$/;

/** @param {string} id */
export const epicOf = (id) => TICKET_ID.exec(id)?.[1] ?? '';

/** @param {string} text */
const normalize = (text) => text.replaceAll('\r\n', '\n');

/** The cells of a table row; `\|` is a character, not a border. @param {string} line */
function cellsOf(line) {
  const parts = line.trim().split(/(?<!\\)\|/);
  if (parts[0] === '') parts.shift();
  if (parts.length > 1 && parts.at(-1) === '') parts.pop();
  return parts.map((cell) => cell.trim().replaceAll('\\|', '|'));
}

/**
 * The rows of the only table in a file. Every later line with a `|` is a row, also one behind an
 * empty line or without a border at its start: a typo must not hide it.
 * @param {string} text
 * @param {string[]} columns
 * @param {Report} report
 * @returns {{ line: number, cells: string[] }[] | null} null when there is no such table
 */
function readTable(text, columns, report) {
  const lines = normalize(text).split('\n');
  const head = lines.findIndex((line) => line.trim().startsWith('|'));
  if (head === -1) {
    report(1, `there is no table with the columns ${columns.join(' | ')}`);
    return null;
  }
  if (cellsOf(lines[head] ?? '').join('|') !== columns.join('|')) {
    report(head + 1, `the table header changed, expected the columns ${columns.join(' | ')}`);
    return null;
  }
  if (!RULE.test((lines[head + 1] ?? '').trim())) {
    report(head + 2, 'expected the line |---|---| under the table header');
    return null;
  }
  return lines.slice(head + 2).flatMap((text, i) => {
    if (!text.includes('|')) return [];
    const line = head + 3 + i;
    const cells = cellsOf(text);
    if (cells.length === columns.length) return [{ line, cells }];
    report(line, `the row has ${cells.length} cells, expected ${columns.length}`);
    return [];
  });
}

/**
 * The status values that the board allows, from the line at its top.
 * @param {string} board
 */
export function statusValues(board) {
  const line = /^Status values:(.*)$/m.exec(normalize(board))?.[1] ?? '';
  return [...line.matchAll(/`([^`]+)`/g)].map((match) => match[1] ?? '');
}

/** @param {string} status @param {string[]} allowed */
const isStatus = (status, allowed) =>
  /^BLOCKED: \S/.test(status) || (allowed.includes(status) && !status.startsWith('BLOCKED'));

/** @param {string} status @param {string[]} allowed */
const statusProblem = (status, allowed) =>
  `the status is "${status}", expected one of ${allowed.join(', ')}`;

/** Says once per id that it is wrong or comes twice. @param {Report} report */
function idCheck(report) {
  const seen = new Set();
  return (/** @type {string} */ id, /** @type {number} */ line) => {
    if (!TICKET_ID.test(id)) {
      report(line, `"Ticket" is "${id}", expected an id like T-4.3`);
      return false;
    }
    if (seen.has(id)) report(line, `${id} is in the table twice`);
    seen.add(id);
    return true;
  };
}

/**
 * @param {string} text docs/progress.md
 * @param {Report} report
 * @returns {{ rows: BoardRow[], ids: Set<string> | null }} ids: null when a malformed row may hide one
 */
export function parseBoard(text, report) {
  const allowed = statusValues(text);
  if (allowed.length === 0) report(1, 'there is no line "Status values:" with the allowed values');
  const checkId = idCheck(report);
  let lostRow = false;
  const table = readTable(text, BOARD_COLUMNS, (line, message) => {
    lostRow = true;
    report(line, message);
  });
  const rows = (table ?? []).map(({ line, cells }) => {
    const [epicName = '', id = '', title = '', status = ''] = cells;
    const epic = epicOf(id);
    if (checkId(id, line) && epicName !== `Epic ${epic}`) {
      report(line, `"Epic" is "${epicName}", but ${id} belongs to Epic ${epic}`);
    }
    if (allowed.length > 0 && !isStatus(status, allowed)) {
      report(line, statusProblem(status, allowed));
    }
    return { id, epic, title, status };
  });
  const ids = new Set(rows.map(({ id }) => id));
  // An id twice may be a typo that hides another ticket.
  const complete = !lostRow && ids.size === rows.length && rows.every(({ epic }) => epic !== '');
  return { rows, ids: complete ? ids : null };
}

/** "5 (3 + 2)" is 5; "5x" and an empty cell are not numbers. @param {string} cell */
const leadingNumber = (cell) => {
  const digits = /^\d+(?= |$)/.exec(cell)?.[0];
  return digits === undefined ? null : Number(digits);
};

/** @param {string} cell */
function leadingDate(cell) {
  const date = /^\d{4}-\d{2}-\d{2}(?= |$)/.exec(cell)?.[0];
  if (date === undefined) return null;
  const parsed = new Date(`${date}T00:00:00Z`);
  // 2026-02-30 is no date, or becomes the 2nd of March.
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(date) ? date : null;
}

/** @param {string} cell */
const laneOf = (cell) =>
  /** @type {MetricsRow['lane'] | undefined} */ (
    /^(full|light|you build)(?=,|$)/.exec(cell)?.[1]
  ) ?? null;

/** @param {string} cell @returns {Findings | null} */
function findingsOf(cell) {
  const match = /^(\d+)\/(\d+)\/(\d+)\/(\d+)$/.exec(cell);
  return match && [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4])];
}

/** @param {string} cell @returns {CiRuns | null} */
function ciRunsOf(cell) {
  if (/^see PR\b/.test(cell)) return { kind: 'not-recorded' };
  if (/^n\/a\b/.test(cell)) return { kind: 'no-ci' };
  const runs = leadingNumber(cell);
  return runs ? { kind: 'recorded', runs } : null;
}

/**
 * @param {string} text docs/agent-metrics.md
 * @param {Set<string> | null} known the ids on the board; null when they are not all known
 * @param {Report} report
 * @returns {MetricsRow[]}
 */
export function parseMetrics(text, known, report) {
  const checkId = idCheck(report);
  const rows = readTable(text, METRICS_COLUMNS, report) ?? [];
  return rows.flatMap(({ line, cells }) => {
    /** @template T @param {string} column @param {(cell: string) => T | null} parse @param {string} expected */
    const read = (column, parse, expected) => {
      const cell = cells[METRICS_COLUMNS.indexOf(column)] ?? '';
      const value = parse(cell);
      if (value === null) report(line, `"${column}" is "${cell}", expected ${expected}`);
      return value;
    };
    const id = cells[0] ?? '';
    const goodId = checkId(id, line);
    if (goodId && known && !known.has(id)) report(line, `${id} is not on the board`);

    const day = 'a date like 2026-01-31';
    const count = 'a whole number, then a space or nothing';
    const lane = read('Lane', laneOf, 'full, light or you build');
    const started = read('Started', leadingDate, day);
    const shipped = read('Shipped', leadingDate, day);
    const reviewRounds = read('Review rounds', leadingNumber, count);
    const findings = read('Findings B/M/m/n', findingsOf, 'four numbers like 0/0/2/1');
    const ci = read('CI runs to green', ciRunsOf, 'a number from 1, "see PR …" or "n/a …"');
    const rescue = read('Rescue interventions', leadingNumber, count);
    const learning = read('Learning interventions', leadingNumber, count);
    if (
      !goodId ||
      lane === null ||
      started === null ||
      shipped === null ||
      reviewRounds === null ||
      findings === null ||
      ci === null ||
      rescue === null ||
      learning === null
    ) {
      return [];
    }
    return [{ id, lane, started, shipped, rounds: reviewRounds, findings, ci, rescue, learning }];
  });
}

/**
 * `readLog` turns a word into NaN and an empty cell into 0, and knows no line numbers. So this looks
 * at the same lines before anybody uses its rows.
 * @param {string} text
 * @param {Report} report
 */
function checkLog(text, report) {
  const lines = text.split('\n');
  // A plan may quote the table: the driver's own one is behind the Metrics.
  const metrics = lines.lastIndexOf('## Metrics');
  const heading = lines.lastIndexOf(LOG_HEADING);
  const found = heading > metrics;
  const next = lines.findIndex((line, i) => i > heading && /^#{1,3} /.test(line));
  const first = heading + 3;
  const end = next === -1 ? lines.length : next;
  /** Only the plan may quote the table. Elsewhere it was moved, or a second `## Metrics` is behind it. @param {number} i */
  const isQuote = (i) => lines.slice(0, i).findLast((line) => line.startsWith('## ')) === '## Plan';
  // `readLog` sees only the last table with the exact heading: another one would be left out.
  const stray = lines.findIndex(
    (line, i) =>
      !(found && i >= heading && i < end) &&
      ((LIKE_LOG_HEADING.test(line) && (i > metrics || !isQuote(i))) ||
        (i > metrics && line.includes('|') && cellsOf(line).length === LOG_CELLS)),
  );
  if (stray !== -1) {
    report(
      stray + 1,
      `this looks like the table of the driver, expected one table under "${LOG_HEADING}" behind the last "## Metrics"`,
    );
  }
  if (!found) return;
  if (!RULE.test(lines[heading + 2] ?? '')) {
    report(heading + 3, "expected the line |---|---| under the header of the driver's table");
    return;
  }
  const count = readLog(text).length;
  if (count === 0) {
    report(heading + 1, `"${LOG_HEADING}" has no rows that can be read`);
    return;
  }
  lines.slice(first, end).forEach((line, i) => {
    if (!line.includes('|')) return;
    const at = first + i + 1;
    if (i >= count) {
      report(at, 'the row is cut off from the table of the driver');
      return;
    }
    const cells = line.split('|').map((cell) => cell.trim());
    if (cells.length !== LOG_CELLS + 2 || cells.at(-1) !== '') {
      report(at, `the row of the driver has ${cells.length - 2} cells, expected ${LOG_CELLS}`);
      return;
    }
    LOG_NUMBERS.forEach((column, n) => {
      const cell = cells[5 + n] ?? '';
      if (!/^\d+(\.\d+)?$/.test(cell)) report(at, `"${column}" is "${cell}", expected a number`);
    });
  });
}

/**
 * @param {string} raw a ticket file
 * @param {string} id from its name
 * @param {{ known: Set<string> | null, allowed: string[] }} board
 * @param {Report} report
 * @returns {Ticket}
 */
export function parseTicket(raw, id, { known, allowed }, report) {
  const text = normalize(raw);
  if (known && !known.has(id)) report(1, `${id} is not on the board`);
  const status = field(text, 'Status');
  if (allowed.length > 0 && !isStatus(status, allowed)) {
    const at = text.split('\n').findIndex((line) => line.startsWith('Status:'));
    report(Math.max(at, 0) + 1, statusProblem(status, allowed));
  }
  checkLog(text, report);
  return {
    id,
    status,
    verdict: rounds(text, 'Review').at(-1)?.verdict ?? '',
    runs: readLog(text),
  };
}

/**
 * The four numbers in the prose of an epic report.
 * @param {string} raw
 * @param {string} epic from its name
 * @param {Report} report
 * @returns {EpicReport | null}
 */
export function parseReport(raw, epic, report) {
  const lines = normalize(raw).split('\n');
  const start = lines.indexOf('## Agent process');
  if (start === -1) {
    report(1, 'there is no section "## Agent process"');
    return null;
  }
  const length = lines.slice(start + 1).findIndex((line) => line.startsWith('## '));
  const text = lines.slice(start, length === -1 ? undefined : start + 1 + length).join('\n');
  /** @param {string} name @param {RegExp} pattern @param {string} expected */
  const read = (name, pattern, expected) => {
    const match = pattern.exec(text);
    if (!match) report(start + 1, `${name} not found in "## Agent process", expected ${expected}`);
    return match?.slice(1).map(Number) ?? null;
  };
  const reviewRounds = read(
    'the review rounds are',
    /^- Review rounds(?: total)?: (\d+)\b/m,
    '"- Review rounds: 5 in total"',
  );
  const findings =
    /\bfindings (\d+) blocker \/ (\d+) major \/ (\d+) minor \/ (\d+) nit\b/i.exec(text) ??
    /\bfindings blocker \/ major \/ minor \/ nit: (\d+) \/ (\d+) \/ (\d+) \/ (\d+)\b/i.exec(text);
  if (!findings) {
    report(
      start + 1,
      'the findings are not found in "## Agent process", expected "findings 0 blocker / 1 major / 8 minor / 3 nit"',
    );
  }
  const rescue = read(
    'the rescue interventions are',
    /^- Rescue interventions: (\d+)\b/m,
    '"- Rescue interventions: 0"',
  );
  const learning = read(
    'the learning interventions are',
    /^- Learning interventions: (\d+)\b/m,
    '"- Learning interventions: 0"',
  );
  if (!reviewRounds || !findings || !rescue || !learning) return null;
  return {
    epic,
    rounds: reviewRounds[0] ?? 0,
    findings: [Number(findings[1]), Number(findings[2]), Number(findings[3]), Number(findings[4])],
    rescue: rescue[0] ?? 0,
    learning: learning[0] ?? 0,
  };
}

/**
 * Reads everything and collects all problems, so that one run names them all.
 * @param {string} docsDir
 * @returns {{ records: Records, problems: Problem[] }}
 */
export function readDocs(docsDir) {
  /** @type {Problem[]} */
  const problems = [];
  /** @param {string} name with forward slashes @returns {Report} */
  const reporter = (name) => (line, message) =>
    problems.push({ file: `${basename(docsDir)}/${name}`, line, message });
  /** @param {string} name */
  const read = (name) => readFileSync(join(docsDir, name), 'utf8');

  const boardText = read('progress.md');
  const { rows: board, ids: known } = parseBoard(boardText, reporter('progress.md'));
  const allowed = statusValues(boardText);
  const metrics = parseMetrics(read('agent-metrics.md'), known, reporter('agent-metrics.md'));

  /** @type {Ticket[]} */
  const tickets = [];
  /** @type {EpicReport[]} */
  const reports = [];
  for (const name of readdirSync(join(docsDir, 'tickets')).sort()) {
    const path = `tickets/${name}`;
    const report = reporter(path);
    const epic = /^EPIC-(.+)-report\.md$/.exec(name)?.[1];
    if (epic !== undefined) {
      if (known && !board.some((row) => row.epic === epic)) {
        report(1, `Epic ${epic} is not on the board`);
      }
      const found = parseReport(read(path), epic, report);
      if (found) reports.push(found);
    } else if (/^T-.*\.md$/.test(name)) {
      tickets.push(
        parseTicket(read(path), name.slice(0, -'.md'.length), { known, allowed }, report),
      );
    }
  }
  return { records: { board, metrics, tickets, reports }, problems };
}
