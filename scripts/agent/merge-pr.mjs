// Merges a PR of the agent, but only on a green `main`. The guard hook refuses the direct ways
// (`gh pr merge`, `gh api`), so that this check cannot be forgotten.
//
//   node scripts/agent/merge-pr.mjs <PR number>
//   node scripts/agent/merge-pr.mjs <PR number> --fixes-red-main "<reason>"
//
// It refuses (exit 1) unless
// 1. the PR is open, not a draft, no review is asked for or rejects it, and every check that the ruleset requires is green on its head commit;
// 2. the PR does not wait for the human (CLAUDE.md → Autonomy and human gates);
// 3. the `CI` run of the commit that is the head of `main` right now has finished and is green. It waits
//    for a running one, for up to 30 minutes, so start the script as a background command.
// Then it merges exactly the commit it checked. An error or an unknown answer also means "refuse".
//
// Inside a step of the ticket driver it refuses everything: the human merges the driver's PRs.
//
// `--fixes-red-main` is for the PR that repairs a `main` whose run has failed. It lifts only rule 3, and
// writes the reason to the PR as a comment.
//
// What it cannot see: a gate that leaves no trace in the diff, the title, the branch or the ticket file
// (a product decision, a cost), and a merge by somebody else in the seconds before its own.
import { execFileSync } from 'node:child_process';
import { posix, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

import { isDocsOnly } from '../ci/docs-only.mjs';
import { parseNameStatus } from '../ci/guards.mjs';
import { ownedPaths } from '../ci/owners.mjs';
import { refuseInDriverStep } from './driver-step.mjs';
import { OWNER, REPO } from './github-app.mjs';

const REPO_PATH = `repos/${OWNER}/${REPO}`;
const MIGRATIONS_DIR = 'apps/backend/drizzle/';
/** A CI run may take 25 minutes: `e2e` up to 20, then `checks` up to 5 (ci.yml). */
export const WAIT_LIMIT_MS = 30 * 60 * 1000;
const POLL_MS = 30 * 1000;

/** Tickets about cloud and production: epics 13, 14 and 16, and "Deploy Motion". */
export const INFRA_TICKET = /^T-(13|14|16)\.|^T-B\.10$/;
const INFRA_PATH =
  /(^|\/)(infra|terraform|\.ebextensions|\.platform)\/|\.(tf|tfvars|hcl)$|(^|\/)(Dockerfile[^/]*|[^/]*\.Dockerfile|(docker-)?compose[^/]*\.ya?ml|vercel\.json|buildspec[^/]*\.ya?ml|Procfile)$/i;
/** A table, column or type in SQL. */
const NAME = String.raw`("[^"]+"|\w+)(\.("[^"]+"|\w+))?`;
/**
 * Statements that cannot lose or rewrite rows. Every other one waits for the human: a list of the
 * dangerous ones would always miss a spelling (`DROP "caption"` without `COLUMN`, `UPDATE "post" p SET`).
 */
const SAFE_SQL = [
  /^CREATE\s+(TABLE|(UNIQUE\s+)?INDEX|TYPE|SEQUENCE|SCHEMA|EXTENSION)\b/i,
  /^DROP\s+INDEX\b/i,
  new RegExp(String.raw`^ALTER\s+TYPE\s+${NAME}\s+ADD\s+VALUE\b`, 'i'),
  new RegExp(
    String.raw`^ALTER\s+TABLE\s+(IF\s+EXISTS\s+)?(ONLY\s+)?${NAME}\s+` +
      String.raw`(ADD\b|DROP\s+CONSTRAINT\b|ALTER\s+COLUMN\s+${NAME}\s+(SET|DROP)\s+(DEFAULT|NOT\s+NULL)\b)` +
      // A second action after a comma could be anything.
      String.raw`(?![^]*,\s*(DROP|ALTER|RENAME)\b)`,
    'i',
  ),
];

/**
 * The first statement of a migration that is not known to be safe. Drizzle ends a statement at its
 * marker too, with or without a `;`. Comments are allowed only in front of a statement: inside one they
 * could hide a second action.
 * @param {string} sql
 */
function unsafeStatement(sql) {
  return sql
    .split(/--> statement-breakpoint|;/)
    .map((statement) => statement.replace(/^(\s*--.*(\n|$))+/, '').trim())
    .find(
      (statement) =>
        statement !== '' &&
        (/--|\/\*/.test(statement) ||
          // Cut inside a string: the rest of the statement is in another piece.
          statement.split("'").length % 2 === 0 ||
          !SAFE_SQL.some((rule) => rule.test(statement))),
    );
}

/**
 * @typedef {import('../ci/guards.mjs').Change} Change
 * @typedef {{ head_sha: string, head_branch: string, event: string, status: string, conclusion: string | null, html_url: string }} Run
 * @typedef {{ name: string, status: string, conclusion: string | null, started_at: string | null, app: { id: number } }} CheckRun
 * @typedef {{ context: string, integration_id?: number }} RequiredCheck
 * @typedef {{ state: 'green' | 'running' | 'failed' | 'other' | 'missing', detail: string }} MainState
 */

/** An expected "no": its message is for the reader, without a stack. */
export class Refusal extends Error {}

/**
 * What CI says about one commit of `main`. Runs of other commits, branches and events do not count.
 * @param {string} sha
 * @param {Run[]} runs
 * @returns {MainState}
 */
export function mainState(sha, runs) {
  const own = runs.filter(
    (run) => run.head_sha === sha && run.head_branch === 'main' && run.event === 'push',
  );
  if (own.length === 0) return { state: 'missing', detail: 'it has no CI run' };
  const running = own.find((run) => run.status !== 'completed');
  if (running) {
    return { state: 'running', detail: `its CI run is ${running.status}: ${running.html_url}` };
  }
  const bad = own.find((run) => run.conclusion !== 'success');
  if (!bad) return { state: 'green', detail: `its CI run is green: ${own[0]?.html_url}` };
  const failed = ['failure', 'timed_out', 'startup_failure'].includes(bad.conclusion ?? '');
  return {
    state: failed ? 'failed' : 'other',
    detail: `its CI run ended with "${bad.conclusion}": ${bad.html_url}`,
  };
}

/**
 * What is wrong with the PR's own required checks.
 * @param {RequiredCheck[]} required from the ruleset, so that a check that never started is noticed
 * @param {CheckRun[]} checkRuns of the PR's head commit
 * @param {boolean} docsOnly whether ci.yml skips `checks` for this diff
 * @returns {string[]}
 */
export function checkProblems(required, checkRuns, docsOnly) {
  if (required.length === 0) return ['the ruleset of main names no required checks'];
  return required.flatMap(({ context, integration_id: appId }) => {
    const own = checkRuns.filter(
      (run) => run.name === context && (appId === undefined || run.app.id === appId),
    );
    if (own.length === 0) return [`the required check "${context}" is missing`];
    if (own.some((run) => run.status !== 'completed')) {
      return [`the required check "${context}" has not finished`];
    }
    // An edited title or a new push cancels the older run of the same commit: the newest one counts.
    const newest = own.reduce((a, b) => ((b.started_at ?? '') > (a.started_at ?? '') ? b : a));
    if (newest.conclusion === 'success') return [];
    if (newest.conclusion === 'skipped' && context === 'checks' && docsOnly) return [];
    return [`the required check "${context}" ended with "${newest.conclusion}"`];
  });
}

/**
 * Who asked for changes and has not approved since. GitHub's own summary (`reviewDecision`) is always
 * empty in this repo, because the ruleset asks for no approvals.
 * @param {{ user: { login: string } | null, state: string }[]} reviews oldest first, as GitHub sends them
 */
export function rejectedBy(reviews) {
  /** @type {Map<string, string>} */
  const latest = new Map();
  for (const { user, state } of reviews) {
    // A later comment does not take the request back.
    if (state !== 'COMMENTED' && state !== 'PENDING') latest.set(user?.login ?? 'unknown', state);
  }
  return [...latest].filter(([, state]) => state === 'CHANGES_REQUESTED').map(([login]) => login);
}

/** The ticket ids in a text. @param {string} text */
const ticketIds = (text) => [...new Set(text.match(/\bT-(?:\d+|[A-Z])\.\d+\b/g) ?? [])];

/** Whether the ticket's Metrics say what became of the second review. @param {string} ticket */
export function hasSecondReview(ticket) {
  // The template's own text ("ran / not needed / skipped (why)") is not an answer.
  const answer = /^- Second review.*?:[ \t]*(.*)$/m.exec(ticket)?.[1] ?? '';
  const open = /^ran \/|\bnot (run|yet)\b|\brequested\b|\bpending\b/i.test(answer);
  return !open && /\b(ran|skipped) \(|\bnot needed\b/.test(answer);
}

/** @param {string} id @param {string} roadmap */
function isYouBuild(id, roadmap) {
  const heading = roadmap.split('\n').find((line) => line.startsWith(`### ${id} `));
  return /· you build\b/.test(heading ?? '');
}

/**
 * Why a PR waits for the human by `CLAUDE.md → Autonomy and human gates`. Empty: the agent may merge.
 * @param {{ title: string, branch: string, changes: Change[], readMain: (path: string) => string | null, readHead: (path: string) => string | null }} pr
 *   `readMain` and `readHead` give a file's text on `main` and on the PR's head commit. The rules are
 *   read from `main`, so that a PR cannot change the rules that judge it.
 * @returns {string[]}
 */
export function humanGates({ title, branch, changes, readMain, readHead }) {
  const reasons = [];
  const paths = changes.flatMap(({ path, oldPath }) => (oldPath ? [oldPath, path] : [path]));

  if (!/^Autonomy: \*\*HIGH\*\*/m.test(readMain('CLAUDE.md') ?? '')) {
    reasons.push('CLAUDE.md on main does not say "Autonomy: **HIGH**"');
  }

  const codeowners = readMain('.github/CODEOWNERS');
  if (codeowners === null) reasons.push('there is no .github/CODEOWNERS on main');
  const owned = codeowners === null ? [] : ownedPaths(paths, codeowners);
  if (owned.length > 0) reasons.push(`it changes paths with an owner: ${owned.join(', ')}`);

  const infra = paths.filter((path) => INFRA_PATH.test(path));
  if (infra.length > 0) reasons.push(`it changes infrastructure files: ${infra.join(', ')}`);
  if (branch.startsWith('infra/')) reasons.push(`its branch is ${branch}`);

  for (const { status, path } of changes) {
    if (status === 'D' || !path.startsWith(MIGRATIONS_DIR) || posix.extname(path) !== '.sql')
      continue;
    const sql = readHead(path);
    const unsafe = sql === null ? 'a file that cannot be read' : unsafeStatement(sql);
    if (unsafe) reasons.push(`the migration ${path} may lose data: ${unsafe.slice(0, 80)}`);
  }

  // Prose that belongs to no ticket (an epic report, the roadmap) has no lane.
  const onlyDocs = paths.every((path) => path.startsWith('docs/') || path === 'README.md');
  const ids = ticketIds(`${title} ${branch}`);
  if (ids.length === 0 && !onlyDocs) {
    reasons.push('neither its title nor its branch names a ticket, so its lane is unknown');
  }
  for (const id of ids) {
    const ticket = readHead(`docs/tickets/${id}.md`);
    const roadmaps = [readMain('docs/roadmap.md'), readHead('docs/roadmap.md')];
    if (
      /^Lane:.*you build/im.test(ticket ?? '') ||
      roadmaps.some((roadmap) => isYouBuild(id, roadmap ?? ''))
    ) {
      reasons.push(`${id} is a "you build" ticket`);
    }
    if (INFRA_TICKET.test(id)) reasons.push(`${id} is an infrastructure ticket`);
    const status = /^Status:\s*(BLOCKED|waiting-for-human).*/m.exec(ticket ?? '');
    if (status) reasons.push(`${id} has "${status[0]}"`);
    if (onlyDocs) continue;
    if (ticket === null) {
      reasons.push(`${id} has no ticket file`);
      continue;
    }
    if (!hasSecondReview(ticket)) {
      reasons.push(`${id} has no recorded result of the second review`);
    }
  }
  return reasons;
}

/** @param {string[]} argv */
export function parseArgs(argv) {
  const usage = 'usage: merge-pr.mjs <PR number> [--fixes-red-main "<reason>"]';
  const [number = '', flag, reason = '', ...rest] = argv;
  if (!/^[1-9]\d*$/.test(number) || rest.length > 0) throw new Refusal(usage);
  if (flag === undefined) return { number, reason: null };
  if (flag !== '--fixes-red-main') throw new Refusal(usage);
  if (reason.trim() === '' || reason.startsWith('--')) {
    throw new Refusal(`--fixes-red-main needs a reason. ${usage}`);
  }
  return { number, reason: reason.trim() };
}

/**
 * @typedef {object} Tools
 * @property {(args: string[]) => string} gh
 * @property {(args: string[]) => string} git
 * @property {(ms: number) => Promise<unknown>} sleep
 * @property {() => number} now
 * @property {(line: string) => void} log
 */

/** @param {string} title @param {string[]} reasons */
const refuse = (title, reasons) => new Refusal([title, ...reasons.map((r) => `- ${r}`)].join('\n'));

/**
 * One full look at the PR and at `main`. Throws a Refusal when the PR itself may not be merged.
 * @param {string} number
 * @param {Tools} tools
 */
function inspect(number, { gh, git }) {
  /** @param {string} path */
  const api = (path) => JSON.parse(gh(['api', `${REPO_PATH}/${path}`]));
  const fields = 'state,isDraft,baseRefName,headRefName,headRefOid,title,reviewRequests';
  const pr = JSON.parse(gh(['pr', 'view', number, '--repo', `${OWNER}/${REPO}`, '--json', fields]));
  const head = pr.headRefOid;
  /** @type {string} */
  const main = api('git/ref/heads/main').object.sha;

  const wrong = [];
  if (pr.state !== 'OPEN') wrong.push(`it is ${pr.state}, not open`);
  if (pr.isDraft) wrong.push('it is a draft');
  if (pr.baseRefName !== 'main') wrong.push(`it goes into ${pr.baseRefName}, not main`);
  if (pr.reviewRequests.length > 0) wrong.push('it waits for a requested review');
  const reviews = api(`pulls/${number}/reviews?per_page=100`);
  if (reviews.length === 100) wrong.push('it has more reviews than this script reads');
  const rejecting = rejectedBy(reviews);
  if (rejecting.length > 0) wrong.push(`changes are requested by ${rejecting.join(', ')}`);
  if (wrong.length > 0) throw refuse(`PR #${number} cannot be merged:`, wrong);

  git(['fetch', '--quiet', 'origin', 'main', `refs/pull/${number}/head`]);
  const diff = git(['diff', '--name-status', '-z', '-M', `${main}...${head}`]);
  const changes = parseNameStatus(diff);
  if (changes.length === 0) throw new Refusal(`PR #${number} changes nothing.`);

  /** @param {string} commit */
  const reader = (commit) => (/** @type {string} */ path) => {
    // An empty answer means "no such file"; every other failure throws.
    const found = git(['ls-tree', '--full-tree', '--name-only', commit, '--', path]).trim() !== '';
    return found ? git(['show', `${commit}:${path}`]) : null;
  };
  const gates = humanGates({
    title: pr.title,
    branch: pr.headRefName,
    changes,
    readMain: reader(main),
    readHead: reader(head),
  });
  if (gates.length > 0) throw refuse(`PR #${number} waits for the human:`, gates);

  const required = api('rules/branches/main').flatMap(
    (
      /** @type {{ type: string, parameters?: { required_status_checks: RequiredCheck[] } }} */ rule,
    ) =>
      rule.type === 'required_status_checks' ? (rule.parameters?.required_status_checks ?? []) : [],
  );
  const checks = api(`commits/${head}/check-runs?filter=latest&per_page=100`);
  if (checks.total_count > checks.check_runs.length) {
    throw new Refusal(`PR #${number} has more check runs than this script reads.`);
  }
  const problems = checkProblems(required, checks.check_runs, isDocsOnly(changes));
  if (problems.length > 0) throw refuse(`The checks of PR #${number} are not green:`, problems);

  const query = `head_sha=${main}&branch=main&event=push&per_page=100`;
  const runs = api(`actions/workflows/ci.yml/runs?${query}`).workflow_runs;
  return { head, main, ...mainState(main, runs) };
}

/**
 * @param {string[]} argv
 * @param {Tools} tools
 */
export async function mergePr(argv, tools) {
  const { gh, sleep, now, log } = tools;
  const { number, reason } = parseArgs(argv);
  const deadline = now() + WAIT_LIMIT_MS;

  let seen = inspect(number, tools);
  while (seen.state === 'running') {
    if (now() >= deadline) {
      throw new Refusal(`main (${seen.main}) is not green after 30 minutes: ${seen.detail}`);
    }
    log(`Waiting for main (${seen.main}): ${seen.detail}`);
    await sleep(POLL_MS);
    // Everything again: the PR and main may have moved.
    seen = inspect(number, tools);
  }

  const { head, main, state, detail } = seen;
  log(`main is ${main}: ${detail}`);
  if (state === 'failed' && reason !== null) {
    log(`EXCEPTION: main is red and this PR fixes it. Reason: ${reason}`);
    const comment = `Merging on a red \`main\` with \`--fixes-red-main\`.\n\nReason: ${reason}\n\n\`main\` is ${main}: ${detail}\nThis PR's own required checks are green on ${head}.`;
    gh(['pr', 'comment', number, '--repo', `${OWNER}/${REPO}`, '--body', comment]);
  } else if (state !== 'green') {
    const hint =
      state === 'failed'
        ? 'Fix main first. Only the PR that fixes it may use --fixes-red-main "<reason>".'
        : 'A commit without a finished run is not checked. Get its run to finish, or write BLOCKED.';
    throw new Refusal(`main (${main}) is not green: ${detail}\n${hint}`);
  } else if (reason !== null) {
    log('--fixes-red-main was not needed: main is green.');
  }

  // With --repo, gh leaves the local checkout alone.
  const merge = [
    'pr',
    'merge',
    number,
    '--repo',
    `${OWNER}/${REPO}`,
    '--squash',
    '--delete-branch',
  ];
  /** @type {unknown} */
  let failure;
  try {
    gh([...merge, '--match-head-commit', head]);
  } catch (error) {
    failure = error; // for example: merged, but the branch could not be deleted
  }
  const fields = 'state,mergeCommit';
  let after;
  try {
    after = JSON.parse(gh(['pr', 'view', number, '--repo', `${OWNER}/${REPO}`, '--json', fields]));
  } catch (error) {
    throw new Refusal(
      `The merge of PR #${number} was sent, but its result is UNKNOWN. Look at the PR; if it is merged, go on with the CI run on main (ship-ticket, step 8).`,
      { cause: failure ?? error },
    );
  }
  if (after.state !== 'MERGED') {
    throw new Refusal(`PR #${number} is not merged (${after.state}).`, { cause: failure });
  }
  log(`Merged PR #${number} at ${head} as ${after.mergeCommit?.oid}.`);
  if (failure) log(`gh also reported: ${describe(failure)}`);
  log('Now check the CI run of that commit on main (ship-ticket, step 8).');
}

/** @param {unknown} error */
function describe(error) {
  const { stderr, message } = /** @type {{ stderr?: string, message?: string }} */ (error);
  return (stderr || message || String(error)).trim();
}

async function main() {
  refuseInDriverStep('merge-pr.mjs');
  /** @param {string} file */
  const command = (file) => (/** @type {string[]} */ args) =>
    execFileSync(file, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: 'pipe' });
  await mergePr(process.argv.slice(2), {
    gh: command('gh'),
    git: command('git'),
    sleep: delay,
    now: Date.now,
    log: (line) => process.stdout.write(`${line}\n`),
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((error) => {
    const cause = error.cause ? `\n${describe(error.cause)}` : '';
    process.stderr.write(`merge-pr: STOPPED. ${describe(error)}${cause}\n`);
    process.exitCode = 1;
  });
}
