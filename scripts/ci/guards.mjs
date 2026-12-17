// CI guards: workflow rules that every PR must follow, whoever made it.
// The Claude Code hook (scripts/hooks/guard.mjs) enforces the same rules while an agent works;
// this script enforces them on GitHub, including commits made outside Claude Code.
//
// Usage (CI, `guards` job): GUARDS_BASE_REF=main GUARDS_HEAD_REF=<branch> node scripts/ci/guards.mjs
// Only Node built-ins: the job runs it without `pnpm install`.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ACCEPTANCE_DIR = 'e2e/acceptance/';
const MIGRATIONS_DIR = 'apps/backend/drizzle/';
const TEST_BRANCH_PREFIX = 'test/';
const RELEASE_AGE_EXCLUDE = /^\s*minimumReleaseAgeExclude\s*:/m;

/**
 * @typedef {{ status: string, path: string, oldPath?: string }} Change
 *   `status` is the first letter of git's status (A, M, D, R, C, T); for R and C,
 *   `oldPath` is the source and `path` the destination.
 * @typedef {{ rule: string, path?: string, message: string }} Violation
 */

/**
 * Parses `git diff --name-status -M` output (tab-separated, one change per line).
 * @param {string} output
 * @returns {Change[]}
 */
export function parseNameStatus(output) {
  return output
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => {
      const [code = '', first = '', second] = line.split('\t');
      const status = code.charAt(0);
      return second === undefined
        ? { status, path: first }
        : { status, path: second, oldPath: first };
    });
}

/** @param {string} path */
function isEnvFile(path) {
  const name = posix.basename(path);
  return /^\.env(\..+)?$/.test(name) && name !== '.env.example';
}

/**
 * @param {{ changes: Change[], headRef: string, workspaceYaml: string }} input
 * @returns {Violation[]}
 */
export function findViolations({ changes, headRef, workspaceYaml }) {
  /** @type {Violation[]} */
  const violations = [];
  const touched = changes.flatMap((c) => (c.oldPath ? [c.oldPath, c.path] : [c.path]));
  const acceptance = touched.filter((p) => p.startsWith(ACCEPTANCE_DIR));

  if (acceptance.length > 0) {
    const outside = touched.filter((p) => !p.startsWith(ACCEPTANCE_DIR));
    if (outside.length > 0) {
      violations.push({
        rule: 'acceptance-mixed',
        path: outside[0],
        message: `A PR that changes ${ACCEPTANCE_DIR} may change nothing else. Also changed: ${outside.join(', ')}`,
      });
    }
    if (!headRef.startsWith(TEST_BRANCH_PREFIX)) {
      violations.push({
        rule: 'acceptance-branch',
        path: acceptance[0],
        message: `Acceptance scenarios change only from a ${TEST_BRANCH_PREFIX}* branch (this branch: ${headRef || 'unknown'}).`,
      });
    }
  }

  for (const change of changes) {
    const merged =
      (['M', 'D', 'T'].includes(change.status) && change.path.startsWith(MIGRATIONS_DIR)) ||
      (change.status === 'R' && change.oldPath?.startsWith(MIGRATIONS_DIR));
    if (merged) {
      const path = change.oldPath ?? change.path;
      violations.push({
        rule: 'migration-changed',
        path,
        message: `${path} is already on the base branch. Never change a merged migration; generate a new one.`,
      });
    }

    if (change.status !== 'D' && isEnvFile(change.path)) {
      violations.push({
        rule: 'env-file',
        path: change.path,
        message: `${change.path} is a secrets file and must not be committed (only .env.example is allowed).`,
      });
    }
  }

  if (RELEASE_AGE_EXCLUDE.test(workspaceYaml)) {
    violations.push({
      rule: 'release-age-exclude',
      path: 'pnpm-workspace.yaml',
      message:
        'pnpm-workspace.yaml must not contain minimumReleaseAgeExclude: pin an older version or wait until the release is old enough.',
    });
  }

  return violations;
}

/** @param {string[]} args */
function git(args) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
}

function main() {
  const baseRef = process.env.GUARDS_BASE_REF || 'main';
  const headRef = process.env.GUARDS_HEAD_REF || git(['rev-parse', '--abbrev-ref', 'HEAD']).trim();
  const changes = parseNameStatus(git(['diff', '--name-status', '-M', `origin/${baseRef}...HEAD`]));
  const workspaceYaml = readFileSync('pnpm-workspace.yaml', 'utf8');

  const violations = findViolations({ changes, headRef, workspaceYaml });
  if (violations.length === 0) {
    process.stdout.write(
      `guards: ${changes.length} changed file(s) against origin/${baseRef}, no violations\n`,
    );
    return;
  }
  for (const v of violations) {
    // GitHub annotation; `file=` points the reviewer at the offending path.
    const params = [v.path && `file=${v.path}`, `title=guards/${v.rule}`].filter(Boolean).join(',');
    process.stdout.write(`::error ${params}::${v.message}\n`);
  }
  process.exitCode = 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main();
}
