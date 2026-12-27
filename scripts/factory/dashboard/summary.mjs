// The numbers of the dashboard, from the records. Pure functions: no files, no HTML.
import { epicOf } from './read.mjs';

/**
 * @typedef {import('./read.mjs').Records} Records
 * @typedef {import('./read.mjs').MetricsRow} MetricsRow
 * @typedef {import('./read.mjs').Findings} Findings
 * @typedef {import('./read.mjs').Ticket} Ticket
 *
 * @typedef {object} Quality sums over shipped tickets that have a metrics row
 * @property {number} tickets how many these are; every rate divides by it
 * @property {number} rounds
 * @property {Findings} findings
 * @property {number} rescue
 * @property {number} learning
 * @property {{ firstRun: number, recorded: number, notRecorded: number, noCi: number }} ci
 *
 * @typedef {Quality & { epic: string, shipped: number }} EpicQuality
 *
 * @typedef {object} RunSum
 * @property {string} name a ticket or a step
 * @property {number} attempts
 * @property {number} failed
 * @property {number} minutes
 * @property {number} output
 * @property {number} cached
 * @property {number} cost estimate in dollars
 *
 * @typedef {ReturnType<typeof summarize>} Summary
 */

/** Its tickets change the rules, not the app, so they are not in the totals of the app (T-F.4). */
export const FACTORY_EPIC = 'F';
const SHIPPED = 'shipped';
const LANES = /** @type {const} */ (['full', 'light', 'you build']);

/** @param {MetricsRow[]} rows @returns {Quality} */
function quality(rows) {
  /** @param {(row: MetricsRow) => number} value */
  const sum = (value) => rows.reduce((total, row) => total + value(row), 0);
  /** @param {(row: MetricsRow) => boolean} test */
  const count = (test) => rows.filter(test).length;
  return {
    tickets: rows.length,
    rounds: sum((row) => row.rounds),
    findings: [
      sum((row) => row.findings[0]),
      sum((row) => row.findings[1]),
      sum((row) => row.findings[2]),
      sum((row) => row.findings[3]),
    ],
    rescue: sum((row) => row.rescue),
    learning: sum((row) => row.learning),
    ci: {
      firstRun: count(({ ci }) => ci.kind === 'recorded' && ci.runs === 1),
      recorded: count(({ ci }) => ci.kind === 'recorded'),
      notRecorded: count(({ ci }) => ci.kind === 'not-recorded'),
      noCi: count(({ ci }) => ci.kind === 'no-ci'),
    },
  };
}

/** What happens next with a ticket, from its file alone. @param {Pick<Ticket, 'status' | 'verdict'>} ticket */
export function nextStep({ status, verdict }) {
  if (status.startsWith('BLOCKED') || status.startsWith('waiting-for-')) return 'the human';
  switch (status) {
    case 'todo':
    case 'analyzing':
      return 'analyze or plan';
    case 'planned':
    case 'in-progress':
      return 'implement';
    case 'verifying':
      return 'verify';
    case 'in-review':
      return verdict === 'APPROVE' ? 'polish or ship' : 'review';
    default:
      return 'not known';
  }
}

/**
 * Sums of the driver's attempts. A failed one counts too: it used tokens and time.
 * @param {string} name
 * @param {import('../ticket.mjs').LogRow[]} rows
 * @returns {RunSum}
 */
function sumRuns(name, rows) {
  /** @param {'minutes' | 'output' | 'cached' | 'cost'} key */
  const sum = (key) => rows.reduce((total, row) => total + row[key], 0);
  return {
    name,
    attempts: rows.length,
    failed: rows.filter(({ result }) => result === 'failed').length,
    minutes: sum('minutes'),
    output: sum('output'),
    cached: sum('cached'),
    cost: sum('cost'),
  };
}

/** Findings as in the reports. @param {Findings} findings */
export const findingsText = (findings) => findings.join(' / ');

/**
 * Where two records say different things. The page is written, with this next to the numbers.
 * @param {Records} records
 * @param {EpicQuality[]} epics
 */
function findNotices({ board, metrics, tickets, reports }, epics) {
  /** @type {string[]} */
  const notices = [];
  for (const report of reports) {
    const table = epics.find(({ epic }) => epic === report.epic);
    if (!table) continue;
    /** @type {[string, string | number, string | number][]} */
    const pairs = [
      ['review rounds', table.rounds, report.rounds],
      ['findings', findingsText(table.findings), findingsText(report.findings)],
      ['rescue interventions', table.rescue, report.rescue],
      ['learning interventions', table.learning, report.learning],
    ];
    for (const [what, inTable, inReport] of pairs) {
      if (inTable === inReport) continue;
      notices.push(
        `Epic ${report.epic}: ${what} are ${inTable} in the metrics table and ${inReport} in the epic report.`,
      );
    }
  }
  const files = new Map(tickets.map((ticket) => [ticket.id, ticket]));
  const measured = new Set(metrics.map(({ id }) => id));
  for (const { id, status } of board) {
    const file = files.get(id);
    // Other differences are normal: while the driver works, it moves only the ticket file.
    if (file && (file.status === SHIPPED) !== (status === SHIPPED)) {
      notices.push(`${id} is "${status}" on the board and "${file.status}" in its ticket file.`);
    }
    if (!file && status === SHIPPED) {
      notices.push(`${id} is shipped on the board but has no ticket file.`);
    }
    if (status === SHIPPED && !measured.has(id)) {
      notices.push(`${id} is shipped but has no metrics row, so no rate counts it.`);
    }
    if (status !== SHIPPED && measured.has(id)) {
      notices.push(`${id} has a metrics row but is not shipped on the board: it is not counted.`);
    }
  }
  return notices;
}

/** @param {Records} records */
export function summarize(records) {
  const { board, metrics, tickets } = records;
  const shipped = new Set(board.filter(({ status }) => status === SHIPPED).map(({ id }) => id));
  const counted = metrics.filter(({ id }) => shipped.has(id));
  /** @param {{ id: string }} row */
  const isFactory = ({ id }) => epicOf(id) === FACTORY_EPIC;

  const epicNames = [...new Set(board.map(({ epic }) => epic))];
  const epics = epicNames.map((epic) => ({
    epic,
    shipped: board.filter((row) => row.epic === epic && shipped.has(row.id)).length,
    ...quality(counted.filter(({ id }) => epicOf(id) === epic)),
  }));

  // BLOCKED stands with its reason on the board; the reason is not another status.
  /** @param {string} status */
  const kind = (status) => (status.startsWith('BLOCKED') ? 'BLOCKED' : status);
  const statuses = [...new Set(board.map(({ status }) => kind(status)))];

  const order = new Map(board.map(({ id }, i) => [id, i]));
  const titles = new Map(board.map(({ id, title }) => [id, title]));
  const inOrder = tickets.toSorted((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  const runs = tickets.flatMap((ticket) => ticket.runs);
  const steps = [...new Set(runs.map(({ step }) => step))];

  return {
    app: quality(counted.filter((row) => !isFactory(row))),
    factory: quality(counted.filter(isFactory)),
    epics,
    statuses,
    ticketCounts: epicNames.map((epic) => {
      const rows = board.filter((row) => row.epic === epic);
      return {
        epic,
        total: rows.length,
        byStatus: statuses.map((name) => rows.filter(({ status }) => kind(status) === name).length),
      };
    }),
    lanes: LANES.map((lane) => {
      const rows = counted.filter((row) => row.lane === lane);
      return {
        lane,
        app: rows.filter((row) => !isFactory(row)).length,
        factory: rows.filter(isFactory).length,
      };
    }),
    now: inOrder
      .filter(({ status }) => status !== SHIPPED)
      .map((ticket) => ({
        id: ticket.id,
        title: titles.get(ticket.id) ?? '',
        status: ticket.status,
        next: nextStep(ticket),
        lastRun: ticket.runs.at(-1) ?? null,
      })),
    runs: {
      total: sumRuns('All', runs),
      byTicket: inOrder
        .filter((ticket) => ticket.runs.length > 0)
        .map((ticket) => sumRuns(ticket.id, ticket.runs)),
      byStep: steps
        .map((step) =>
          sumRuns(
            step,
            runs.filter((row) => row.step === step),
          ),
        )
        .sort((a, b) => b.cost - a.cost),
    },
    shipped: shipped.size,
    planned: board.length,
    notices: findNotices(records, epics),
  };
}
