import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { readDocs } from './read.mjs';
import { nextStep, summarize } from './summary.mjs';

// Every expected number here is added up by hand from fixtures/docs.
const { records } = readDocs(join(import.meta.dirname, 'fixtures/docs'));
const summary = summarize(records);
/**
 * The rows with one of them changed.
 * @template {{ id: string }} T
 * @param {T[]} rows
 * @param {string} id
 * @param {Partial<T>} change
 */
const edit = (rows, id, change) => rows.map((row) => (row.id === id ? { ...row, ...change } : row));
/** @param {Pick<import('./summary.mjs').Summary, 'epics'>} summary @param {string} name */
const epic = ({ epics }, name) => epics.find((row) => row.epic === name);

describe('quality', () => {
  it('adds up each epic, in the order of the board', () => {
    expect(summary.epics).toEqual([
      {
        epic: '1',
        shipped: 2,
        tickets: 2,
        rounds: 3,
        findings: [0, 1, 4, 2],
        rescue: 1,
        learning: 0,
        ci: { firstRun: 1, recorded: 1, notRecorded: 1, noCi: 0 },
      },
      {
        epic: '2',
        shipped: 1,
        tickets: 1,
        rounds: 3,
        findings: [1, 0, 2, 4],
        rescue: 0,
        learning: 2,
        ci: { firstRun: 0, recorded: 1, notRecorded: 0, noCi: 0 },
      },
      {
        epic: '3',
        shipped: 0,
        tickets: 0,
        rounds: 0,
        findings: [0, 0, 0, 0],
        rescue: 0,
        learning: 0,
        ci: { firstRun: 0, recorded: 0, notRecorded: 0, noCi: 0 },
      },
      {
        epic: 'F',
        shipped: 1,
        tickets: 1,
        rounds: 2,
        findings: [0, 2, 0, 1],
        rescue: 1,
        learning: 0,
        ci: { firstRun: 0, recorded: 0, notRecorded: 0, noCi: 1 },
      },
    ]);
  });

  it('keeps Epic F out of the totals of the app', () => {
    expect(summary.app).toEqual({
      tickets: 3,
      rounds: 6,
      findings: [1, 1, 6, 6],
      rescue: 1,
      learning: 2,
      ci: { firstRun: 1, recorded: 2, notRecorded: 1, noCi: 0 },
    });
    expect(summary.factory).toMatchObject({ tickets: 1, rounds: 2, rescue: 1 });
  });

  it('does not count the row of a ticket that is not shipped', () => {
    const { epics } = summarize({
      ...records,
      board: edit(records.board, 'T-1.1', { status: 'in-review' }),
    });
    expect(epic({ epics }, '1')).toMatchObject({ shipped: 1, tickets: 1, rounds: 1, rescue: 0 });
  });
});

describe('tickets', () => {
  it('counts them by epic and status', () => {
    expect(summary.statuses).toEqual(['shipped', 'todo']);
    expect(summary.ticketCounts).toEqual([
      { epic: '1', total: 2, byStatus: [2, 0] },
      { epic: '2', total: 2, byStatus: [1, 1] },
      { epic: '3', total: 1, byStatus: [0, 1] },
      { epic: 'F', total: 1, byStatus: [1, 0] },
    ]);
    expect([summary.shipped, summary.planned]).toEqual([4, 6]);
  });

  it('puts all blocked tickets under one status', () => {
    const { statuses } = summarize({
      ...records,
      board: edit(records.board, 'T-3.1', { status: 'BLOCKED: no account' }),
    });
    expect(statuses).toEqual(['shipped', 'todo', 'BLOCKED']);
  });

  it('counts shipped tickets by lane', () => {
    expect(summary.lanes).toEqual([
      { lane: 'full', app: 1, factory: 1 },
      { lane: 'light', app: 1, factory: 0 },
      { lane: 'you build', app: 1, factory: 0 },
    ]);
  });
});

describe('now', () => {
  it('shows tickets with a file that are not shipped, with the last step of the driver', () => {
    expect(summary.now).toEqual([
      {
        id: 'T-2.2',
        title: 'Upload pipeline',
        status: 'verifying',
        next: 'verify',
        lastRun: expect.objectContaining({ step: 'implement', result: 'done', minutes: 20 }),
      },
    ]);
  });

  it.each([
    ['todo', '', 'analyze or plan'],
    ['analyzing', '', 'analyze or plan'],
    ['planned', '', 'implement'],
    ['in-progress', 'CHANGES REQUESTED', 'implement'],
    ['verifying', '', 'verify'],
    ['in-review', '', 'review'],
    ['in-review', 'CHANGES REQUESTED', 'review'],
    ['in-review', 'APPROVE', 'polish or ship'],
    ['waiting-for-human-code', '', 'the human'],
    ['waiting-for-human-merge', 'APPROVE', 'the human'],
    ['BLOCKED: no key', '', 'the human'],
    ['a-new-status', '', 'not known'],
  ])('%s with the verdict "%s" goes on with: %s', (status, verdict, expected) => {
    expect(nextStep({ status, verdict })).toBe(expected);
  });
});

describe('driver runs', () => {
  it('adds up every attempt, also the failed one', () => {
    const sums = { attempts: 3, failed: 1, minutes: 26, output: 65_000, cached: 6_300_000 };
    expect(summary.runs.total).toEqual({ name: 'All', ...sums, cost: 7.75 });
    expect(summary.runs.byTicket).toEqual([{ name: 'T-2.2', ...sums, cost: 7.75 }]);
  });

  it('adds up each step, the most expensive one first', () => {
    expect(summary.runs.byStep).toEqual([
      {
        name: 'implement',
        attempts: 2,
        failed: 1,
        minutes: 22.5,
        output: 45_000,
        cached: 5_300_000,
        cost: 6.25,
      },
      {
        name: 'plan',
        attempts: 1,
        failed: 0,
        minutes: 3.5,
        output: 20_000,
        cached: 1_000_000,
        cost: 1.5,
      },
    ]);
  });
});

describe('notices', () => {
  it('has none when the records agree', () => {
    // T-2.2 is `todo` on the board and `verifying` in its file: normal while the driver works.
    expect(summary.notices).toEqual([]);
  });

  it('shows both numbers when a report and the table differ', () => {
    const { notices } = summarize({
      ...records,
      metrics: edit(records.metrics, 'T-1.1', { findings: [0, 2, 3, 2], rescue: 0 }),
    });
    expect(notices).toEqual([
      'Epic 1: findings are 0 / 2 / 4 / 2 in the metrics table and 0 / 1 / 4 / 2 in the epic report.',
      'Epic 1: rescue interventions are 0 in the metrics table and 1 in the epic report.',
    ]);
  });

  it('shows a ticket that only the board or only its file calls shipped', () => {
    /** @param {string} id @param {string} status */
    const notices = (id, status) =>
      summarize({ ...records, tickets: edit(records.tickets, id, { status }) }).notices;
    expect(notices('T-F.1', 'in-review')).toEqual([
      'T-F.1 is "shipped" on the board and "in-review" in its ticket file.',
    ]);
    expect(notices('T-2.2', 'shipped')).toEqual([
      'T-2.2 is "todo" on the board and "shipped" in its ticket file.',
    ]);
  });

  it('shows a shipped ticket without a row, and a row without a shipped ticket', () => {
    const without = { ...records, metrics: records.metrics.filter(({ id }) => id !== 'T-F.1') };
    expect(summarize(without).notices).toEqual([
      'T-F.1 is shipped but has no metrics row, so no rate counts it.',
    ]);
    const [row] = records.metrics.slice(3);
    if (row === undefined) throw new Error('the fixtures have fewer than four metrics rows');
    const early = { ...records, metrics: [...records.metrics, { ...row, id: 'T-3.1' }] };
    expect(summarize(early).notices).toEqual([
      'T-3.1 has a metrics row but is not shipped on the board: it is not counted.',
    ]);
  });
});
