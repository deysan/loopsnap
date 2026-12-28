import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { renderPage } from './page.mjs';
import { readDocs } from './read.mjs';
import { summarize } from './summary.mjs';

const { records } = readDocs(join(import.meta.dirname, 'fixtures/docs'));
const NOW = new Date('2026-01-11T09:30:00Z');
/** @param {Partial<import('./read.mjs').Records>} [changes] */
const page = (changes = {}) => renderPage(summarize({ ...records, ...changes }), NOW);

/**
 * The cells of the row that starts with a name, in the table with a caption.
 * @param {string} html
 * @param {string} caption
 * @param {string} name
 */
function row(html, caption, name) {
  const table = html
    .split('<table>')
    .slice(1)
    .find((part) => part.split('</caption>')[0]?.includes(caption));
  const cells = table
    ?.split('<tr>')
    .map((part) =>
      [...part.matchAll(/<(th|td)[^>]*>([^]*?)<\/\1>/g)].map((cell) =>
        (cell[2] ?? '')
          .replaceAll(/<[^>]*>/g, ' ')
          .replaceAll(/\s+/g, ' ')
          .trim(),
      ),
    )
    .find(([first]) => first === name);
  return cells?.slice(1);
}

describe('renderPage', () => {
  it('has all sections in order and the time it was written', () => {
    const headings = [...page().matchAll(/<h2>(.*?)<\/h2>/g)].map((match) => match[1]);
    expect(headings).toEqual([
      'Now',
      'Notices',
      'Signals',
      'Trend per epic',
      'Tickets',
      'Driver runs',
      'Volume',
    ]);
    expect(page()).toContain('2026-01-11 09:30 UTC');
  });

  it('shows a ticket in work with its next step and the last one of the driver', () => {
    expect(row(page(), 'Tickets in work', 'T-2.2 Upload pipeline')).toEqual([
      'verifying',
      'verify',
      'implement: done (20.0 min)',
    ]);
  });

  it('shows the signals of the app apart from those of Epic F', () => {
    /** @param {string} name */
    const signal = (name) => row(page(), 'Signals for', name)?.slice(0, 2);
    expect(signal('Rescue interventions per ticket')).toEqual(['0.33 (1 in 3)', '1.00 (1 in 1)']);
    expect(signal('Review rounds per ticket')).toEqual(['2.00 (6 in 3)', '2.00 (2 in 1)']);
    expect(signal('Blocker and major findings per ticket')).toEqual([
      '0.67 (2 in 3)',
      '2.00 (2 in 1)',
    ]);
    expect(signal('CI green on the first run')).toEqual([
      '1 of 2 recorded (1 not recorded)',
      '– (1 before there was CI)',
    ]);
  });

  it('shows the numbers of each epic, and dashes for one without shipped tickets', () => {
    expect(row(page(), 'Quality of each epic', 'Epic 1')).toEqual([
      '2',
      '1',
      '0.50',
      '3',
      '1.50',
      '0 / 1 / 4 / 2',
      '0.50',
      '1 of 1 recorded (1 not recorded)',
      '0',
      '0.00',
    ]);
    expect(row(page(), 'Quality of each epic', 'Epic 3')).toEqual(['0', ...Array(9).fill('–')]);
  });

  it('compares the bars of the app only with each other', () => {
    /**
     * The widths of the bars in the row of an epic.
     * @param {string} html
     * @param {string} epic
     */
    const bars = (html, epic) => {
      const trend = html.split('<h2>Trend per epic</h2>')[1]?.split('</section>')[0];
      const cells = trend?.split('<tr>').find((part) => part.includes(`>Epic ${epic}</th>`));
      if (cells === undefined) throw new Error(`no row for Epic ${epic}`);
      return [...cells.matchAll(/width="(\d+)" height="10" class="fill"/g)].map(([, w]) => w);
    };
    /** @param {import('./read.mjs').MetricsRow} line @returns {import('./read.mjs').MetricsRow} */
    const extreme = (line) =>
      line.id === 'T-F.1' ? { ...line, rounds: 90, findings: [90, 90, 0, 0], rescue: 90 } : line;
    const metrics = records.metrics.map(extreme);
    const html = page({ metrics });
    // Rescues, rounds, blocker and major, learning: 0.5, 1.5, 0.5, 0 against 0, 3, 1, 2 in Epic 2.
    expect(bars(html, '1')).toEqual(['100', '50', '50', '0']);
    expect(bars(html, '2')).toEqual(['0', '100', '100', '100']);
    expect(bars(html, 'F')).toEqual([]);
    expect(row(html, 'Quality of each epic', 'Epic F')?.[2]).toBe('90.00');
  });

  it('shows tickets by status and by lane', () => {
    expect(row(page(), 'Tickets by epic', 'Epic 2')).toEqual(['1', '1', '2']);
    expect(row(page(), 'Shipped tickets by lane', 'full')).toEqual(['1', '1', '2']);
  });

  it('shows the driver runs per ticket and per step', () => {
    const sums = ['3', '1', '26.0', '65,000', '6,300,000', '$7.75'];
    expect(row(page(), 'Cost of each ticket', 'T-2.2')).toEqual(sums);
    expect(row(page(), 'Cost of each ticket', 'All')).toEqual(sums);
    expect(row(page(), 'Cost of each step', 'plan')).toEqual([
      '1',
      '0',
      '3.5',
      '20,000',
      '1,000,000',
      '$1.50',
    ]);
    expect(page()).toContain('not a bill');
  });

  it('escapes the texts of the files', () => {
    const title = '<script>alert("1")</script> & more';
    const board = records.board.map((line) => (line.id === 'T-2.2' ? { ...line, title } : line));
    const tickets = records.tickets.map((ticket) =>
      ticket.id === 'T-2.2' ? { ...ticket, status: 'BLOCKED: <img src=x>' } : ticket,
    );
    const html = page({ board, tickets });
    expect(html).toContain('&lt;script&gt;alert(&quot;1&quot;)&lt;/script&gt; &amp; more');
    expect(html).toContain('BLOCKED: &lt;img src=x&gt;');
    expect(html).not.toMatch(/<script|<img/);
  });

  it('loads nothing and has no script', () => {
    expect(page()).toContain(`content="default-src 'none'; style-src 'unsafe-inline'"`);
    expect(page()).not.toMatch(/https?:|<script|<link|<img|url\(|@import|\son\w+=/);
  });

  it('shows no broken number', () => {
    expect(page()).not.toMatch(/NaN|undefined|null|Infinity|\[object/);
  });

  it('says what is missing when there are no records', () => {
    const html = page({ board: [], metrics: [], tickets: [], reports: [] });
    expect(html).toContain('No ticket is in work.');
    expect(html).toContain('No driver runs recorded yet.');
    expect(html).toContain('None: the sums');
    expect(row(html, 'Signals for', 'Review rounds per ticket')?.slice(0, 2)).toEqual(['–', '–']);
    expect(html).not.toMatch(/NaN|undefined|null|Infinity/);
  });

  it('claims only what was compared when there are no notices', () => {
    // The fixtures have a ticket that is "todo" on the board and "verifying" in its file: allowed.
    const notices = page().split('<h2>Notices</h2>')[1]?.split('</section>')[0];
    expect(notices?.replaceAll(/\s+/g, ' ')).toContain(
      'None: the sums of the epics match their reports, and the records agree on which tickets are shipped.',
    );
  });

  it('says that a shipped ticket has no file', () => {
    const html = page({ tickets: records.tickets.filter(({ id }) => id !== 'T-1.2') });
    expect(html).toContain('<li>T-1.2 is shipped on the board but has no ticket file.</li>');
  });

  it('shows the notices, and tickets without a metrics row next to the numbers', () => {
    const html = page({ metrics: records.metrics.filter(({ id }) => id !== 'T-1.2') });
    expect(html).toContain(
      '<li>T-1.2 is shipped but has no metrics row, so no rate counts it.</li>',
    );
    expect(row(html, 'Quality of each epic', 'Epic 1')?.[0]).toBe('2 (1 not recorded)');
    expect(html).toContain('Lane not recorded for 1 shipped.');
  });
});
