// The steps of a ticket: what Claude is told, what it may use up, and how the driver checks that the
// work is really there. Claude's own "done" is never enough.
import {
  field,
  MAX_ROUNDS,
  minorFindings,
  readLog,
  rounds,
  saysHighRisk,
  secondReviewLine,
  section,
} from './ticket.mjs';

/**
 * First values from 9 past sessions (docs/tickets/T-F.1.md → Limits). The budget is a second brake,
 * about three times what such a step would have cost at list prices. It is an estimate, not a bill:
 * the login's plan pays.
 * @type {Record<string, { mode: 'work' | 'review', skill: string, turns: number, minutes: number, budgetUsd: number }>}
 */
export const STEPS = {
  analyze: { mode: 'work', skill: 'analyze-lesson', turns: 40, minutes: 30, budgetUsd: 5 },
  plan: { mode: 'work', skill: 'plan-ticket', turns: 40, minutes: 30, budgetUsd: 5 },
  implement: { mode: 'work', skill: 'implement-ticket', turns: 120, minutes: 90, budgetUsd: 15 },
  verify: { mode: 'work', skill: 'verify-change', turns: 80, minutes: 60, budgetUsd: 8 },
  review: { mode: 'review', skill: 'review-change', turns: 40, minutes: 20, budgetUsd: 5 },
  polish: { mode: 'work', skill: 'implement-ticket', turns: 60, minutes: 45, budgetUsd: 8 },
  ship: { mode: 'work', skill: 'ship-ticket', turns: 40, minutes: 20, budgetUsd: 5 },
  'fix-ci': { mode: 'work', skill: 'implement-ticket', turns: 120, minutes: 90, budgetUsd: 15 },
};

/** All attempts of all steps of one ticket. T-B.3 and T-B.4 each used about 190,000 output tokens. */
export const TICKET_LIMITS = { output: 400_000, cached: 30_000_000, minutes: 300 };

const SEVERITIES = ['blocker', 'major', 'minor', 'nit'];

/** The reviewer's answer; the driver writes the section from it. */
export const REVIEW_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['verdict', 'findings', 'highRisk', 'highRiskReason', 'summary'],
  properties: {
    verdict: { enum: ['APPROVE', 'CHANGES REQUESTED'] },
    summary: { type: 'string', description: 'What you checked and what you could not check' },
    highRisk: {
      type: 'boolean',
      description:
        'The change touches auth, authorization, uploads, migrations on existing data, infrastructure or Motion cost control',
    },
    highRiskReason: { type: 'string' },
    findings: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['severity', 'place', 'finding', 'fix'],
        properties: {
          severity: { enum: SEVERITIES },
          place: { type: 'string', description: 'file:line' },
          finding: { type: 'string', description: 'A concrete failure, not a vague worry' },
          fix: { type: 'string' },
        },
      },
    },
  },
};

const WORK_RULES = `
You run without a chat: nobody can answer a question. These rules win over the skill where they differ.
- The branch is checked out. Do not switch, create, rebase or force-push branches. If you need the latest main, merge origin/main into the branch.
- Do only this step, then stop. Another process does the next one.
- Every command runs in the foreground. A long one (the full e2e run takes 8 to 9 minutes) gets a timeout of up to 1800000 ms. Never leave a process running: no "&", nohup or setsid. The driver throws the step away if something is still running at its end.
- Do not run "pnpm dev" yourself. When scenario A2.3 is due, run "node scripts/check-dev.mjs": it starts and stops the servers itself. For a smoke test in the browser write a temporary Playwright test, as verify-change → "Extra worktree" says, run it and delete it.
- Do not merge, and do not post to Slack: the driver posts.
- Files with a code owner (.github/CODEOWNERS) are not yours to change, except those that the ticket names as its own output. If the work needs one, write BLOCKED.
- Leave the table "Steps run by the driver" and the Metrics line "Second review" in the ticket file alone.
- If only the human can help, set "Status: BLOCKED: <what the human must do>" in the ticket file and in docs/progress.md, commit, push and stop.
- At the end everything is committed (files staged by name) and pushed, and the working tree is clean.`;

/**
 * @typedef {object} Context
 * @property {import('./ticket.mjs').Entry} entry
 * @property {string} branch
 * @property {number} round the number of the next verification or review
 * @property {string} problems of CI
 * @property {string} lastFailure why the attempt before this one did not count
 * @property {string} inputDir the reviewer's files, relative to the repo
 */

/** @type {Record<string, (ctx: Context) => string>} */
const TASKS = {
  analyze: () =>
    'Write "## Course findings" in the ticket file and the draft of the learning note, at the path that the ticket file names. End with "Status: analyzing".',
  plan: ({ entry }) => {
    const before = !entry.hasLessons
      ? 'The ticket has no lessons: write "None: beyond the course." under Course findings and create the draft of the learning note yourself, at the path that the ticket file names. '
      : entry.lane === 'light'
        ? 'This is a light ticket: first do the light form of .claude/skills/analyze-lesson/SKILL.md, then the light form of the plan. '
        : '';
    return `${before}Write "## Plan" in the ticket file, with Goal, Tasks and Acceptance criteria among its headings. Each task is a "- [ ]" line, and only work of the implement step is a task. End with "Status: planned".`;
  },
  implement: () =>
    'Do the open tasks of the plan, or fix the findings of the latest verification or review. Tick each finished task. End with "Status: verifying".',
  verify: ({ round }) =>
    `Write "## Verification (round ${round})" as the last section before "## Metrics", with the results of the commands and one line "Verdict: **PASS**" or "Verdict: **FAIL**". After PASS set "Status: in-review", after FAIL "Status: in-progress". A check that you could not run is a FAIL.`,
  polish: () =>
    'The review approved the branch, but left minor findings. Check each finding of "## Review (round 1)" against the code and fix the small ones, with a test for each change of behaviour. Fix a nit only if it is as small. Change nothing else. Leave a finding open when it is wrong, needs the human or a file with a code owner, or is a larger change: it becomes a follow-up when the ticket ships. At the end of that review section, after its verdict, add "### Answers to round 1" with one line for each finding: fixed, or left open and why. Do not change the text of the review itself. Keep the status "in-review" and never write BLOCKED in this step, whatever the rules below say: the ticket is approved, and an open finding does not stop it. If you changed code, it is verified and reviewed again after you.',
  ship: () =>
    'Do steps 1 to 5 of the skill: final learning note, PR, and the bookkeeping on the branch (ticket file, docs/progress.md, docs/agent-metrics.md, follow-ups). Change only files under docs/: findings that are still open become follow-ups. The second review is settled in the Metrics; do not ask for it. Stop after the push: the driver waits for CI, and the human merges. End with "Status: shipped" and the PR\'s link in the ticket file.',
  'fix-ci': ({ problems }) =>
    `CI is red on the pull request of this branch: ${problems}. Read the log of the failed run (gh run list --branch <branch>, gh run view <id> --log-failed), find the cause and fix it on the branch. Do not only run it again: a test that passes the second time is flaky, and that is a failure too. Keep the status as it is.`,
};

/** @param {string} step @param {Context} ctx */
export function promptFor(step, ctx) {
  const { entry, branch, round, lastFailure, inputDir } = ctx;
  const ticket = `docs/tickets/${entry.id}.md`;
  const skill = `.claude/skills/${STEPS[step]?.skill}/SKILL.md`;
  const failure =
    lastFailure === ''
      ? ''
      : `\n\nAn earlier attempt at this step did not count: ${lastFailure}\nIts files may still be there, also uncommitted. Look at them first and go on from there.`;
  if (step === 'review') {
    return `Review ticket ${entry.id} on the branch ${branch}. You did not write the code. Follow ${skill} and "Review severity" in docs/workflow.md, with these differences: you cannot run commands, and you return JSON instead of a section.
Read first:
- ${ticket}: plan, acceptance criteria, earlier rounds
- ${inputDir}/verification.md: the results of the latest verification
- ${inputDir}/commits.txt: the commits, and the list of changed files
- ${inputDir}/changes.diff: the whole diff against main (without the lock file); read all of it, in parts if it is long
Then read the changed files where you need more context. This is round ${round} of at most ${MAX_ROUNDS}. If the author rejected an earlier finding, judge the reason.
Say in the summary what you could not check without running a command. APPROVE means: no blocker and no major finding.${failure}`;
  }
  return `Ticket ${entry.id}, step "${step}". Read ${ticket}, then follow ${skill}.
Branch: ${branch}
Your task: ${TASKS[step]?.(ctx)}
${WORK_RULES}${failure}`;
}

/**
 * The review section, or what is wrong with the answer.
 * @param {any} answer matches REVIEW_SCHEMA, as Claude Code has checked
 * @param {number} round
 * @returns {{ problem: string } | { verdict: string, text: string }}
 */
export function reviewSection(answer, round) {
  if (!answer) return { problem: 'the reviewer gave no answer in the asked form' };
  /** @type {{ severity: string, place: string, finding: string, fix: string }[]} */
  const findings = answer.findings;
  const counts = SEVERITIES.map((s) => findings.filter(({ severity }) => severity === s).length);
  const blocking = (counts[0] ?? 0) + (counts[1] ?? 0);
  if ((answer.verdict === 'APPROVE') !== (blocking === 0)) {
    return {
      problem: `the verdict ${answer.verdict} does not fit ${blocking} blocker or major findings`,
    };
  }
  /** @param {string} text */
  const cell = (text) =>
    text
      .replaceAll('|', '\\|')
      .replaceAll('<!--', '&lt;!--') // would hide the rest of the section
      .replaceAll(/\s*\n\s*/g, ' ');
  const rows = findings.map(
    (f, i) =>
      `| ${i + 1} | ${f.severity} | ${cell(f.place)} | ${cell(f.finding)} | ${cell(f.fix)} |`,
  );
  const head = '| # | Severity | File:line | Finding | Suggested fix |\n|---|---|---|---|---|';
  const text = [
    `## Review (round ${round})`,
    'Headless reviewer with Read, Grep and Glob only.',
    // On one line, so that nothing in it can look like a heading or a verdict of its own.
    `Summary: ${cell(answer.summary)}`,
    rows.length > 0 ? [head, ...rows].join('\n') : 'No findings.',
    `High risk: ${answer.highRisk ? 'yes' : 'no'} — ${cell(answer.highRiskReason)}`,
    `Verdict: **${answer.verdict}**. Findings (blocker / major / minor / nit): ${counts.join(' / ')}.`,
  ];
  return { verdict: answer.verdict, text: `${text.join('\n\n')}\n` };
}

/** Puts a section in front of the Metrics. @param {string} ticket @param {string} text */
export const insertSection = (ticket, text) =>
  /^## Metrics$/m.test(ticket)
    ? ticket.replace(/^## Metrics$/m, () => `${text}\n## Metrics`)
    : `${ticket.trimEnd()}\n\n${text}`;

/**
 * @typedef {object} Snapshot what the driver sees before and after a step
 * @property {string} ticket
 * @property {string} head
 * @property {number} commits of the branch without merges: the driver merges `main` between attempts
 * @property {string} branch
 * @property {string} code
 * @property {string[]} dirty
 * @property {boolean} pushed
 * @property {string} log the driver's own rows
 * @property {string} secondReview the Metrics line about it, which only the driver and the human write
 * @property {boolean} note the learning note exists
 * @property {string} board docs/progress.md
 * @property {string} metrics docs/agent-metrics.md
 * @property {{ number: number, state: string, headRefOid: string } | null} pr only for `ship`
 */

/** @param {string} text */
const hasOpenTask = (text) => /^\s*- \[ \] /m.test(text);

/**
 * Whether the reviews still say what they said, with text added only after the last one. Formatting the
 * file is fine, so spaces and the characters that Prettier changes do not count.
 * @param {string} text
 * @param {string} old
 */
export function keepsReviews(text, old) {
  /** @param {string} from */
  const read = (from) =>
    rounds(from, 'Review').map((review) => ({
      key: `${review.n} ${review.verdict} ${minorFindings(review)}`,
      body: review.body.replace(/[\s\\*_-]/g, ''),
    }));
  const now = read(text);
  const before = read(old);
  return (
    now.length === before.length &&
    // Read by code, so exactly.
    saysHighRisk(text) === saysHighRisk(old) &&
    before.every(({ key, body }, i) => {
      const review = now[i];
      if (review?.key !== key) return false;
      return i === before.length - 1 ? review.body.startsWith(body) : review.body === body;
    })
  );
}

/**
 * What changed in the parts of the ticket that decide how it goes on. A polish may change none of them.
 * @param {string} text
 * @param {string} old
 * @returns {string[]}
 */
export function decidingChanges(text, old) {
  /** @param {string} from */
  const table = (from) => JSON.stringify(readLog(from));
  return [
    field(text, 'Status') !== field(old, 'Status') && 'the status',
    !keepsReviews(text, old) && 'a review',
    secondReviewLine(text) !== secondReviewLine(old) && 'the line "Second review"',
    table(text) !== table(old) && "the driver's table",
  ].filter((change) => change !== false);
}

/** @type {Record<string, (after: Snapshot, before: Snapshot, id: string) => (string | false)[]>} */
const CHECKS = {
  analyze: ({ ticket, note }) => [
    field(ticket, 'Status') !== 'analyzing' && 'the status is not "analyzing"',
    section(ticket, 'Course findings') === '' && 'there are no Course findings',
    !note && 'the learning note does not exist',
  ],
  plan: ({ ticket, note }) => {
    const plan = section(ticket, 'Plan');
    const headings = ['Goal', 'Tasks', 'Acceptance criteria'];
    return [
      field(ticket, 'Status') !== 'planned' && 'the status is not "planned"',
      ...headings.map(
        (name) => !new RegExp(`^[^a-z\\n]*${name}`, 'im').test(plan) && `the plan has no "${name}"`,
      ),
      !hasOpenTask(plan) && 'the plan has no open task',
      !note && 'the learning note does not exist',
    ];
  },
  implement: ({ ticket, code, commits }, before) => [
    field(ticket, 'Status') !== 'verifying' && 'the status is not "verifying"',
    hasOpenTask(section(ticket, 'Plan')) && 'the plan still has open tasks',
    commits === before.commits && 'there is no new commit',
    // Later rounds may only reject a finding, which changes no code.
    code === before.code &&
      rounds(ticket, 'Verification').length === 0 &&
      'nothing outside docs/ has changed',
  ],
  verify: ({ ticket }, before) => {
    const old = rounds(before.ticket, 'Verification');
    const now = rounds(ticket, 'Verification');
    const verdict = now.at(-1)?.verdict ?? '';
    const expected = verdict === 'PASS' ? 'in-review' : 'in-progress';
    return [
      now.length !== old.length + 1 && 'there is not exactly one new Verification round',
      !['PASS', 'FAIL'].includes(verdict) && 'the new round has no verdict PASS or FAIL',
      field(ticket, 'Status') !== expected && `the status is not "${expected}"`,
    ];
  },
  polish: ({ ticket, commits }, before) => [
    field(ticket, 'Status') !== 'in-review' && 'the status is not "in-review"',
    commits === before.commits && 'there is no new commit',
    !keepsReviews(ticket, before.ticket) && 'the review was changed',
    !/^### Answers to round 1$/m.test(rounds(ticket, 'Review').at(-1)?.body ?? '') &&
      'there is no "### Answers to round 1" under the review',
  ],
  ship: ({ ticket, code, note, board, metrics, pr, head }, before, id) => [
    field(ticket, 'Status') !== 'shipped' && 'the status is not "shipped"',
    code !== before.code && 'files outside docs/ changed after the review',
    !note && 'the learning note does not exist',
    !board.split('\n').some((row) => row.includes(`| ${id} |`) && row.includes('| shipped |')) &&
      'docs/progress.md does not say "shipped"',
    !metrics.includes(`| ${id} |`) && 'docs/agent-metrics.md has no row for the ticket',
    pr?.state !== 'OPEN' && 'there is no open pull request',
    pr?.state === 'OPEN' && pr.headRefOid !== head && 'the pull request is not on the last commit',
  ],
  'fix-ci': ({ commits }, before) => [commits === before.commits && 'there is no new commit'],
};

/**
 * What is missing after a step. Empty: the step is done.
 * @param {string} step
 * @param {Snapshot} after
 * @param {Snapshot} before
 * @param {string} id
 * @returns {string[]}
 */
export function missingWork(step, after, before, id) {
  const common = [
    after.branch !== before.branch && `the branch is now ${after.branch}`,
    after.dirty.length > 0 && `not committed: ${after.dirty.slice(0, 10).join(', ')}`,
    !after.pushed && 'the last commit is not pushed',
    after.log !== before.log && "the driver's own table was changed",
    after.secondReview !== before.secondReview && 'the Metrics line "Second review" was changed',
  ];
  // A polish may not block the ticket: it is approved.
  const blocked = step !== 'polish' && field(after.ticket, 'Status').startsWith('BLOCKED');
  const own = blocked ? [] : (CHECKS[step]?.(after, before, id) ?? [`unknown step ${step}`]);
  return [...common, ...own].filter((problem) => problem !== false);
}
