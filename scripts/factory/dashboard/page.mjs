// The dashboard as one HTML file: no JavaScript, and nothing is loaded from anywhere.
import { FACTORY_EPIC, findingsText } from './summary.mjs';

/**
 * @typedef {import('./summary.mjs').Summary} Summary
 * @typedef {import('./summary.mjs').Quality} Quality
 * @typedef {import('./summary.mjs').RunSum} RunSum
 */

/** Markup that is already safe. */
class Html {
  /** @param {string} text */
  constructor(text) {
    this.text = text;
  }
}

/** @type {Record<string, string>} */
const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** @param {unknown} value @returns {string} */
function toMarkup(value) {
  if (value instanceof Html) return value.text;
  if (Array.isArray(value)) return value.map(toMarkup).join('');
  return String(value).replaceAll(/[&<>"']/g, (char) => ENTITIES[char] ?? char);
}

/**
 * Escapes every value that is not markup from this same function, so no text of a file can become
 * markup by accident.
 * @param {TemplateStringsArray} strings
 * @param {unknown[]} values
 */
const html = (strings, ...values) =>
  new Html(strings.reduce((text, part, i) => text + toMarkup(values[i - 1]) + part));

const DASH = '–';

/** @param {number} value */
const whole = (value) => value.toLocaleString('en-US');
/** @param {number} value */
const minutes = (value) => value.toFixed(1);
/** @param {number} value */
const dollars = (value) => `$${value.toFixed(2)}`;
/** Per ticket; without tickets there is no rate, and 0 would look like a good one. @param {number} sum @param {number} tickets */
const rate = (sum, tickets) => (tickets === 0 ? null : sum / tickets);
/** @param {number | null} value */
const rateText = (value) => (value === null ? DASH : value.toFixed(2));

/** @param {string} epic */
const epicName = (epic) => `Epic ${epic}`;

/** The CI runs with their gaps: a missing number is neither green nor red. @param {Quality} quality */
function ciText({ tickets, ci }) {
  if (tickets === 0) return DASH;
  const gaps = [
    ci.notRecorded > 0 ? `${ci.notRecorded} not recorded` : '',
    ci.noCi > 0 ? `${ci.noCi} before there was CI` : '',
  ].filter(Boolean);
  const known = ci.recorded > 0 ? `${ci.firstRun} of ${ci.recorded} recorded` : DASH;
  return gaps.length === 0 ? known : `${known} (${gaps.join(', ')})`;
}

/**
 * A number with a bar. The number is the text; the bar only helps to compare.
 * @param {number | null} value
 * @param {number} max
 */
function bar(value, max) {
  if (value === null) return html`${DASH}`;
  const width = max === 0 ? 0 : Math.round((value / max) * 100);
  return html`<span class="bar"
    ><span>${rateText(value)}</span
    ><svg viewBox="0 0 100 10" preserveAspectRatio="none" aria-hidden="true">
      <rect width="100" height="10" class="track" />
      <rect width="${width}" height="10" class="fill" /></svg
  ></span>`;
}

/**
 * @typedef {{ label: string, number?: boolean }} Column
 * @param {string} caption
 * @param {Column[]} columns
 * @param {unknown[][]} rows the first cell names the row
 */
function table(caption, columns, rows) {
  /** @param {number} i */
  const side = (i) => (columns[i]?.number ? 'number' : 'text');
  return html`<div class="scroll" role="region" aria-label="${caption}" tabindex="0">
    <table>
      <caption>
        ${caption}
      </caption>
      <thead>
        <tr>
          ${columns.map(({ label }, i) => html`<th scope="col" class="${side(i)}">${label}</th>`)}
        </tr>
      </thead>
      <tbody>
        ${rows.map(
          ([name, ...cells]) =>
            html`<tr>
              <th scope="row">${name}</th>
              ${cells.map((cell, i) => html`<td class="${side(i + 1)}">${cell}</td>`)}
            </tr> `,
        )}
      </tbody>
    </table>
  </div>`;
}

/** @param {string} label @returns {Column} */
const text = (label) => ({ label });
/** @param {string} label @returns {Column} */
const number = (label) => ({ label, number: true });

/** @param {Summary} summary */
function nowSection({ now }) {
  const rows = now.map(({ id, title, status, next, lastRun }) => [
    `${id} ${title}`,
    status,
    next,
    lastRun
      ? `${lastRun.step}: ${lastRun.result} (${minutes(lastRun.minutes)} min)`
      : 'none recorded',
  ]);
  return html`<section>
    <h2>Now</h2>
    ${
      rows.length === 0
        ? html`<p>No ticket is in work.</p>`
        : table(
            'Tickets in work',
            [text('Ticket'), text('Status'), text('Next step'), text('Last step of the driver')],
            rows,
          )
    }
    <p class="note">This is what the ticket files say, not a live view of a process.</p>
  </section>`;
}

/** @param {Summary} summary */
function noticesSection({ notices }) {
  return html`<section>
    <h2>Notices</h2>
    ${
      notices.length === 0
        ? html`<p>
            None: the sums of the epics match their reports, and the records agree on which tickets
            are shipped.
          </p>`
        : html`<ul class="notices">
            ${notices.map((notice) => html`<li>${notice}</li>`)}
          </ul>`
    }
  </section>`;
}

/** @param {Summary} summary */
function signalsSection({ app, factory }) {
  /** @param {(quality: Quality) => string} value */
  const both = (value) => [value(app), value(factory)];
  /** @param {(quality: Quality) => number} sum */
  const perTicket = (sum) =>
    both((quality) => {
      const each = rate(sum(quality), quality.tickets);
      return each === null ? DASH : `${rateText(each)} (${sum(quality)} in ${quality.tickets})`;
    });
  return html`<section>
    <h2>Signals</h2>
    <p>
      These show whether the factory gets better. A rate is for each shipped ticket with a metrics
      row.
    </p>
    ${table(
      'Signals for the app and for the factory itself',
      [text('Signal'), number('App'), number('Epic F'), text('Good direction')],
      [
        ['Rescue interventions per ticket', ...perTicket((q) => q.rescue), 'Down'],
        ['Review rounds per ticket', ...perTicket((q) => q.rounds), 'Down, towards 1'],
        [
          'Blocker and major findings per ticket',
          ...perTicket((q) => q.findings[0] + q.findings[1]),
          'Down, while the review stays as strict',
        ],
        ['CI green on the first run', ...both(ciText), 'Up'],
        [
          'Learning interventions per ticket',
          ...perTicket((q) => q.learning),
          'None: the human chose to do these',
        ],
      ],
    )}
    <p class="note">
      The agent writes these records about its own work. Epic F changes the rules of the factory,
      not the app, so it is never part of the app's numbers.
    </p>
  </section>`;
}

/** @param {Summary} summary */
function trendSection({ epics }) {
  /** @param {(quality: Quality) => number} sum */
  const series = (sum) => {
    const rates = epics.map(({ epic, ...quality }) => ({
      isApp: epic !== FACTORY_EPIC,
      value: rate(sum(quality), quality.tickets),
    }));
    // Epic F would flatten the bars of the app, and a bar cut off at the end would look like a value.
    const max = Math.max(0, ...rates.map(({ isApp, value }) => (isApp ? (value ?? 0) : 0)));
    return rates.map(({ isApp, value }) => (isApp ? bar(value, max) : rateText(value)));
  };
  const rescue = series((q) => q.rescue);
  const rounds = series((q) => q.rounds);
  const severe = series((q) => q.findings[0] + q.findings[1]);
  const learning = series((q) => q.learning);
  return html`<section>
    <h2>Trend per epic</h2>
    ${table(
      'Quality of each epic, with rates for each ticket',
      [
        text('Epic'),
        number('Shipped'),
        number('Rescues'),
        text('Rescues per ticket'),
        number('Review rounds'),
        text('Rounds per ticket'),
        number('Findings: blocker / major / minor / nit'),
        text('Blocker and major per ticket'),
        text('CI green on the first run'),
        number('Learning'),
        text('Learning per ticket'),
      ],
      epics.map((epic, i) => {
        /** @param {string | number} value */
        const sum = (value) => (epic.tickets === 0 ? DASH : value);
        const gap = epic.shipped - epic.tickets;
        return [
          epicName(epic.epic),
          gap === 0 ? epic.shipped : `${epic.shipped} (${gap} not recorded)`,
          sum(epic.rescue),
          rescue[i],
          sum(epic.rounds),
          rounds[i],
          sum(findingsText(epic.findings)),
          severe[i],
          ciText(epic),
          sum(epic.learning),
          learning[i],
        ];
      }),
    )}
    <p class="note">
      A dash means that there is nothing to measure yet. "Not recorded" is in no rate. The bars
      compare the epics of the app with each other, so Epic F has none.
    </p>
  </section>`;
}

/** @param {Summary} summary */
function ticketsSection({ statuses, ticketCounts, lanes, shipped, app, factory }) {
  const laneRows = lanes.map(({ lane, app, factory }) => [lane, app, factory, app + factory]);
  const missing = shipped - app.tickets - factory.tickets;
  return html`<section>
    <h2>Tickets</h2>
    ${table(
      'Tickets by epic and status, from the board',
      [text('Epic'), ...statuses.map(number), number('All')],
      ticketCounts.map(({ epic, byStatus, total }) => [epicName(epic), ...byStatus, total]),
    )}
    ${table(
      'Shipped tickets by lane',
      [text('Lane'), number('App'), number('Epic F'), number('All')],
      laneRows,
    )}
    ${missing > 0 ? html`<p>Lane not recorded for ${missing} shipped.</p>` : ''}
  </section>`;
}

/** @param {Summary} summary */
function runsSection({ runs }) {
  /** @param {RunSum} sum */
  const cells = (sum) => [
    sum.name,
    sum.attempts,
    sum.failed,
    minutes(sum.minutes),
    whole(sum.output),
    whole(sum.cached),
    dollars(sum.cost),
  ];
  /** @param {string} name */
  const columns = (name) => [
    text(name),
    number('Attempts'),
    number('Failed'),
    number('Minutes'),
    number('Output tokens'),
    number('Cached tokens'),
    number('Estimate'),
  ];
  return html`<section>
    <h2>Driver runs</h2>
    ${
      runs.total.attempts === 0
        ? html`<p>No driver runs recorded yet.</p>`
        : html`${table('Cost of each ticket', columns('Ticket'), [
            ...runs.byTicket.map(cells),
            cells(runs.total),
          ])}
          ${table('Cost of each step, the most expensive first', columns('Step'), runs.byStep.map(cells))}`
    }
    <p class="note">
      The cost is an estimate at list prices, not a bill. Failed attempts count: they used tokens
      and time. An attempt that the driver lost has a cost of 0 in the records, so a sum is a lower
      limit. Tickets that ran without the driver have no numbers here.
    </p>
  </section>`;
}

/** @param {Summary} summary */
function volumeSection({ shipped, planned, runs }) {
  return html`<section>
    <h2>Volume</h2>
    <p>These numbers show size, not quality. More is not better.</p>
    <dl>
      <div>
        <dt>Tickets shipped</dt>
        <dd>${shipped} of ${planned}</dd>
      </div>
      <div>
        <dt>Output tokens in driver runs</dt>
        <dd>${runs.total.attempts === 0 ? 'not recorded' : whole(runs.total.output)}</dd>
      </div>
      <div>
        <dt>Cached tokens in driver runs</dt>
        <dd>${runs.total.attempts === 0 ? 'not recorded' : whole(runs.total.cached)}</dd>
      </div>
    </dl>
  </section>`;
}

const STYLE = `
:root { color-scheme: light dark; --text: #1c1d21; --soft: #5a5d66; --page: #fff; --line: #d9dbe0; --track: #e8eaee; --fill: #3f5fc4; --warn: #9a4b00; }
@media (prefers-color-scheme: dark) {
  :root { --text: #eceef2; --soft: #a9adb8; --page: #15161a; --line: #363941; --track: #2a2d34; --fill: #8ba4f5; --warn: #ffb36b; }
}
* { box-sizing: border-box; }
body { margin: 0 auto; max-width: 84rem; padding: 1.5rem 1rem 4rem; font: 1rem/1.5 system-ui, sans-serif; color: var(--text); background: var(--page); }
h1 { margin: 0; font-size: 1.75rem; line-height: 1.2; }
h2 { margin: 2.5rem 0 0.5rem; font-size: 1.25rem; }
p { max-width: 70ch; margin: 0.5rem 0; }
.note, header p { color: var(--soft); font-size: 0.875rem; }
.scroll { overflow-x: auto; margin: 0.75rem 0 1.25rem; }
.scroll:focus-visible { outline: 2px solid var(--fill); outline-offset: 2px; }
table { border-collapse: collapse; font-size: 0.875rem; font-variant-numeric: tabular-nums; }
caption { text-align: left; font-weight: 600; padding-bottom: 0.25rem; }
th, td { padding: 0.375rem 0.75rem; border-bottom: 1px solid var(--line); text-align: left; vertical-align: top; }
thead th { color: var(--soft); font-weight: 500; vertical-align: bottom; }
tbody th { font-weight: 500; min-width: 5rem; }
.number { text-align: right; }
td.text { min-width: 8rem; }
.bar { display: inline-flex; align-items: center; gap: 0.5rem; }
.bar svg { width: 4rem; height: 0.5rem; }
.track { fill: var(--track); }
.fill { fill: var(--fill); }
.notices { color: var(--warn); padding-left: 1.25rem; }
dl { display: flex; flex-wrap: wrap; gap: 0.5rem 2rem; margin: 0.75rem 0; }
dt { color: var(--soft); font-size: 0.875rem; }
dd { margin: 0; font-weight: 600; font-variant-numeric: tabular-nums; }
`;

/**
 * @param {Summary} summary
 * @param {Date} now
 */
export function renderPage(summary, now) {
  const time = `${now.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
  return html`<!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta
          http-equiv="Content-Security-Policy"
          content="default-src 'none'; style-src 'unsafe-inline'"
        />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Factory dashboard</title>
        <style>
          ${new Html(STYLE)}
        </style>
      </head>
      <body>
        <header>
          <h1>Factory dashboard</h1>
          <p>Written on ${time} from the records in docs/.</p>
        </header>
        <main>
          ${nowSection(summary)} ${noticesSection(summary)} ${signalsSection(summary)}
          ${trendSection(summary)} ${ticketsSection(summary)} ${runsSection(summary)}
          ${volumeSection(summary)}
        </main>
      </body>
    </html> `.text;
}
