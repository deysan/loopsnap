// What the ticket driver reads from a ticket file and from the roadmap, and what follows from it:
// which tickets it may run, and which step comes next. Pure functions on text; no git, no Claude.
import { hasSecondReview, INFRA_TICKET } from '../agent/merge-pr.mjs';

/**
 * Factory tickets (Epic F) that the driver may run, with the files that have a code owner and that
 * each of them may change. Every other factory ticket is refused, and so is every other owned path.
 * This file has a code owner, so only the human can extend the list.
 * @type {Record<string, RegExp>}
 */
const FACTORY_TICKETS = {
  'T-F.3': /^scripts\/factory\/dashboard(\.mjs|\.test\.mjs|\/.+)$/,
};

export const MAX_ROUNDS = 3;

/** Changes that need a second review whatever the reviewer says (docs/workflow.md → Review severity). */
const HIGH_RISK_PATH = /(^|[/(])(auth|uploads?|storage)([/.)-]|$)|^apps\/backend\/drizzle\//i;

const LOG_HEADING = '### Steps run by the driver';
const LOG_HEAD = `${LOG_HEADING}
| Step | Result | Code | Model | Turns | Minutes | Output tokens | Cached tokens | Estimate, $ |
|---|---|---|---|---|---|---|---|---|`;

/**
 * @typedef {object} Entry a ticket in docs/roadmap.md
 * @property {string} id
 * @property {string} epic
 * @property {string} title
 * @property {'full' | 'light' | 'you build'} lane
 * @property {boolean} hasLessons
 * @property {string} text
 *
 * @typedef {{ step: string, result: string, code: string, model: string, turns: number, minutes: number, output: number, cached: number, cost: number }} LogRow
 * @typedef {{ n: number, body: string, verdict: string }} Round
 */

/** @param {string} roadmap @param {string} id @returns {Entry | null} */
export function roadmapEntry(roadmap, id) {
  const lines = roadmap.split('\n');
  const start = lines.findIndex((line) => line.startsWith(`### ${id} `));
  if (start === -1) return null;
  const length = lines.slice(start + 1).findIndex((line) => /^(#{1,3} |---$)/.test(line));
  const text = lines
    .slice(start, length === -1 ? undefined : start + 1 + length)
    .join('\n')
    .trim();
  const [title = '', ...marks] = (lines[start] ?? '').slice(`### ${id} `.length).split(' · ');
  const epicHeading = lines.slice(0, start).findLast((line) => line.startsWith('## ')) ?? '';
  const beyondCourse =
    marks.includes('beyond course') ||
    epicHeading.includes('beyond course') ||
    /^- \*\*Lessons\*\*: *beyond course/im.test(text);
  return {
    id,
    epic: /^T-(\w+)\./.exec(id)?.[1] ?? '',
    title: title.replace(/ \(follow-up of [^)]*\)$/, ''),
    lane: marks.includes('you build') ? 'you build' : marks.includes('light') ? 'light' : 'full',
    hasLessons: !beyondCourse,
    text,
  };
}

/** Why the driver may not run a ticket, or null. @param {string} id @param {Entry | null} entry */
export function refusal(id, entry) {
  if (!entry) return `${id} is not in docs/roadmap.md`;
  if (entry.lane === 'you build') return `${id} is a "you build" ticket: the human writes its code`;
  if (INFRA_TICKET.test(id)) return `${id} is an infrastructure ticket`;
  if (entry.epic === 'F' && !Object.hasOwn(FACTORY_TICKETS, id)) {
    return `${id} changes the factory itself. Only the tickets listed in scripts/factory/ticket.mjs may run`;
  }
  return null;
}

/**
 * The owned paths that this ticket may not change.
 * @param {string} id
 * @param {string[]} owned changed paths that have a code owner
 */
export const forbiddenPaths = (id, owned) =>
  owned.filter((path) => !(Object.hasOwn(FACTORY_TICKETS, id) && FACTORY_TICKETS[id]?.test(path)));

/** @param {string[]} paths */
export const isHighRisk = (paths) => paths.some((path) => HIGH_RISK_PATH.test(path));

/** @param {string} text */
const withoutComments = (text) => text.replaceAll(/<!--[^]*?-->/g, '');

/** The body of a `## ` section, without comments. @param {string} text @param {string} name */
export function section(text, name) {
  const parts = withoutComments(text).split(/^## /m).slice(1);
  const found = parts.find((part) => part.split('\n', 1)[0]?.trim() === name);
  return found === undefined ? '' : found.slice(found.indexOf('\n') + 1).trim();
}

/**
 * The rounds of `## Verification (round N)` or `## Review (round N)` that have a text.
 * @param {string} text
 * @param {'Verification' | 'Review'} kind
 * @returns {Round[]}
 */
export function rounds(text, kind) {
  return withoutComments(text)
    .split(/^## /m)
    .flatMap((part) => {
      const n = new RegExp(`^${kind} \\(round (\\d+)\\)[^\\n]*\\n`).exec(part);
      const body = n ? part.slice(n[0].length).trim() : '';
      if (!n || body === '') return [];
      // The last one counts: a text may quote an earlier verdict.
      const verdict =
        [...body.matchAll(/^\W*Verdict\W+([A-Z]+(?: [A-Z]+)*)\b/gm)].at(-1)?.[1] ?? '';
      return [{ n: Number(n[1]), body, verdict }];
    });
}

/** @param {string} text @param {string} name */
export const field = (text, name) =>
  new RegExp(`^${name}:[ \\t]*(.*)$`, 'm').exec(text.split(/^## /m, 1)[0] ?? '')?.[1]?.trim() ?? '';

/** @param {string} text @param {string} name @param {string} value */
export const setField = (text, name, value) =>
  text.replace(new RegExp(`^${name}:.*$`, 'm'), () => `${name}: ${value}`);

/** The row of a ticket on the board. @param {string} board @param {string} id @param {string} status */
export const setBoardStatus = (board, id, status) =>
  board.replace(
    new RegExp(`^(\\|[^|]*\\| ${id.replaceAll('.', '\\.')} \\|[^|]*\\|)[^|]*\\|`, 'm'),
    (_, start) => `${start} ${status.replaceAll('|', '/')} |`,
  );

/** @param {string} text the whole ticket @returns {LogRow[]} */
export function readLog(text) {
  const table = text.split(LOG_HEADING)[1] ?? '';
  return table
    .split('\n')
    .slice(3)
    .filter((line) => line.startsWith('| '))
    .map((line) => {
      const cells = line.split('|').map((cell) => cell.trim());
      const [
        ,
        step = '',
        result = '',
        code = '',
        model = '',
        turns,
        minutes,
        output,
        cached,
        cost,
      ] = cells;
      return {
        step,
        result,
        code,
        model,
        turns: Number(turns),
        minutes: Number(minutes),
        output: Number(output),
        cached: Number(cached),
        cost: Number(cost),
      };
    });
}

/** @param {string} text @param {LogRow[]} rows */
export function appendLog(text, rows) {
  const lines = rows.map(
    (r) =>
      `| ${r.step} | ${r.result} | ${r.code} | ${r.model} | ${r.turns} | ${r.minutes} | ${r.output} | ${r.cached} | ${r.cost} |`,
  );
  if (lines.length === 0) return text;
  if (!text.includes(LOG_HEADING)) return `${text.trimEnd()}\n\n${LOG_HEAD}\n${lines.join('\n')}\n`;
  const [before = '', after = ''] = text.split(LOG_HEADING);
  const old = after.split('\n');
  const end = old.findLastIndex((line) => line.startsWith('|')) + 1;
  return [before, LOG_HEADING, [...old.slice(0, end), ...lines, ...old.slice(end)].join('\n')].join(
    '',
  );
}

/**
 * A new ticket file from the template.
 * @param {string} template
 * @param {Entry} entry
 * @param {string} branch
 */
export function newTicket(template, entry, branch) {
  const { id, title, lane, text } = entry;
  const slug = branch.slice(branch.indexOf(`${id}-`));
  return [
    ['Status', 'todo'],
    ['Lane', lane],
    ['Branch', branch],
    ['Learning note', `docs/learning/${slug}.md`],
  ]
    .reduce((file, [name = '', value = '']) => setField(file, name, value), template)
    .replace(/^# .*$/m, () => `# ${id} — ${title}`)
    .replace('<copied from docs/roadmap.md>', () => text.split('\n').slice(1).join('\n').trim())
    .replace(/^- Second review(.*?):.*$/m, '- Second review$1:');
}

/** @param {Entry} entry */
export function branchName({ id, epic, title }) {
  const slug = title
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .split('-')
    .filter(Boolean)
    .slice(0, 5)
    .join('-');
  return `${epic === 'F' ? 'chore' : 'feat'}/${id}-${slug}`;
}

/**
 * What to do with a ticket, from its file alone.
 * @param {object} input
 * @param {string} input.text the ticket file
 * @param {Entry} input.entry
 * @param {string} input.code fingerprint of the branch's code now
 * @param {string[]} input.paths what the branch changes
 * @returns {{ step: string } | { stop: string, reason: string }}
 */
export function nextStep({ text, entry, code, paths }) {
  const status = field(text, 'Status');
  if (status.startsWith('BLOCKED')) return { stop: 'blocked', reason: status };
  if (status.startsWith('waiting-for-human-code')) return { stop: 'human-code', reason: status };
  if (status.startsWith('waiting-for-human-merge')) return { stop: 'human-merge', reason: status };

  const reviews = rounds(text, 'Review');
  const failedChecks = rounds(text, 'Verification').filter(({ verdict }) => verdict !== 'PASS');
  const log = readLog(text);
  /** @param {string} step @param {string} result */
  const holds = (step, result) => {
    const last = log.findLast((row) => row.step === step && row.result !== 'failed');
    return last?.result === result && last.code === code;
  };

  switch (status) {
    case 'todo':
      // A light ticket is analyzed and planned in one step.
      return { step: entry.hasLessons && entry.lane === 'full' ? 'analyze' : 'plan' };
    case 'analyzing':
      return {
        step: section(text, 'Course findings') || entry.lane === 'light' ? 'plan' : 'analyze',
      };
    case 'planned':
    case 'in-progress':
      if (failedChecks.length >= MAX_ROUNDS) {
        return { stop: 'rounds', reason: `verification failed ${failedChecks.length} times` };
      }
      if (reviews.length >= MAX_ROUNDS && reviews.at(-1)?.verdict !== 'APPROVE') {
        return { stop: 'rounds', reason: `${reviews.length} review rounds left findings open` };
      }
      return { step: 'implement' };
    case 'verifying':
      return { step: 'verify' };
    case 'in-review':
    case 'shipped': {
      // PASS and APPROVE count only for the code they were given for.
      if (!holds('verify', 'PASS')) return { step: 'verify' };
      if (!holds('review', 'APPROVE')) {
        return reviews.length >= MAX_ROUNDS
          ? { stop: 'rounds', reason: `the code changed after ${reviews.length} review rounds` }
          : { step: 'review' };
      }
      const risky = isHighRisk(paths) || /^High risk: yes/m.test(reviews.at(-1)?.body ?? '');
      if (risky && (!hasSecondReview(text) || /^- Second review.*\bnot needed\b/m.test(text))) {
        return {
          stop: 'second-review',
          reason:
            'high-risk ticket: run /security-review or /code-review on the branch and record it in the Metrics line "Second review" as `ran (…)` or `skipped (<reason>)`',
        };
      }
      return { step: status === 'shipped' ? 'finish' : 'ship' };
    }
    default:
      return { stop: 'unknown-status', reason: `the ticket has the status "${status}"` };
  }
}
