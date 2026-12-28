// CI guards: workflow rules that every PR must follow, whoever made it.
// The Claude Code hook (scripts/hooks/guard.mjs) enforces most of the same rules while an agent works (`path-case` runs only here);
// this script enforces them on GitHub, including commits made outside Claude Code.
//
// Usage (CI, `guards` job): GUARDS_BASE_REF=main GUARDS_HEAD_REF=<branch> node scripts/ci/guards.mjs
// Only Node built-ins: the job runs it without `pnpm install`.
//
// Some changes only give a warning, which does not fail the job: files that run code or decide what
// the checks check, and that change too often for a code owner (`runs-code`).
//
// "Already merged" means "exists on the PR's base branch". For a stacked PR (base is not main)
// that is stricter than main, which is safe: the final PR into main is checked against main.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ACCEPTANCE_DIR = 'e2e/acceptance/';
const MIGRATIONS_DIR = 'apps/backend/drizzle/';
/** drizzle-kit appends one entry here per new migration, so it may grow but never change. */
export const MIGRATION_JOURNAL = `${MIGRATIONS_DIR}meta/_journal.json`;
const TEST_BRANCH_PREFIX = 'test/';
/** Names that steer Claude Code in any folder; CODEOWNERS protects exactly these spellings. */
const AGENT_NAMES = ['CLAUDE.md', 'CLAUDE.local.md', '.claude', '.mcp.json'];
/** Configs that change often. The rarely changed ones have a code owner (.github/CODEOWNERS). */
const RUNS_CODE = /^(turbo\.jsonc?|pnpm-workspace\.yaml|\.npmrc|\.pnpmfile\.[cm]?js)$/;
const RELEASE_AGE_EXCLUDE = /^\s*minimumReleaseAgeExclude\s*:/m;

/**
 * @typedef {{ status: string, path: string, oldPath?: string }} Change
 *   `status` is the first letter of git's status (A, M, D, R, C, T); for R and C,
 *   `oldPath` is the source and `path` the destination.
 * @typedef {{ rule: string, path?: string, message: string }} Violation
 * @typedef {{ base: string | null, head: string | null }} ManifestVersions
 *   A package.json at the merge base and at HEAD; null where it does not exist.
 * @typedef {{ base: string, head: string }} JournalVersions
 *   The migration journal's text at the merge base and at HEAD.
 */

/**
 * True when `head` only appends entries to `base`: every other field is unchanged and the
 * base entries are an unchanged prefix of the head entries. Anything unparsable is false.
 * @param {JournalVersions} journal
 */
export function isJournalAppend({ base, head }) {
  try {
    const { entries: baseEntries, ...baseRest } = JSON.parse(base);
    const { entries: headEntries, ...headRest } = JSON.parse(head);
    if (!Array.isArray(baseEntries) || !Array.isArray(headEntries)) return false;
    if (JSON.stringify(baseRest) !== JSON.stringify(headRest)) return false;
    if (headEntries.length < baseEntries.length) return false;
    return baseEntries.every(
      (entry, i) => JSON.stringify(entry) === JSON.stringify(headEntries[i]),
    );
  } catch {
    return false;
  }
}

/**
 * Parses `git diff --name-status -z -M` output. With -z, git prints paths verbatim
 * (no C-style quoting of non-ASCII bytes, quotes or backslashes) and ends every field
 * with NUL: `STATUS\0path\0`, or `Rnnn\0old\0new\0` for renames and copies.
 * @param {string} output
 * @returns {Change[]}
 */
export function parseNameStatus(output) {
  const fields = output.split('\0');
  /** @type {Change[]} */
  const changes = [];
  let i = 0;
  while (i < fields.length) {
    const code = fields[i++] ?? '';
    if (code === '') continue;
    const status = code.charAt(0);
    if (status === 'R' || status === 'C') {
      const oldPath = fields[i++] ?? '';
      const path = fields[i++] ?? '';
      changes.push({ status, path, oldPath });
    } else {
      changes.push({ status, path: fields[i++] ?? '' });
    }
  }
  return changes;
}

/**
 * Formats a violation as a GitHub workflow command, escaped as GitHub requires
 * (`%`, CR, LF everywhere; also `:` and `,` in properties).
 * @param {Violation} violation
 * @param {'error' | 'warning'} [level]
 */
export function formatAnnotation({ rule, path, message }, level = 'error') {
  /** @param {string} value */
  const escapeData = (value) =>
    value.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
  /** @param {string} value */
  const escapeProperty = (value) => escapeData(value).replaceAll(':', '%3A').replaceAll(',', '%2C');
  const params = [
    path && `file=${escapeProperty(path)}`,
    `title=${escapeProperty(`guards/${rule}`)}`,
  ]
    .filter(Boolean)
    .join(',');
  return `::${level} ${params}::${escapeData(message)}`;
}

/**
 * The name a case-insensitive disk (macOS, Windows) sees. Upper-casing first also folds letters
 * such as `ſ`, which lower-casing alone keeps.
 * @param {string} path
 */
const foldCase = (path) => path.normalize('NFD').toUpperCase().toLowerCase().normalize('NFD');

/**
 * Paths that a case-insensitive disk takes for another file or folder of the repo, or for one of
 * Claude Code's own files. CODEOWNERS is case-sensitive, so a new `Claude.md` has no owner, but a
 * `git pull` on macOS writes it over `CLAUDE.md`.
 * @param {string[]} tracked every file at HEAD
 * @returns {{ path: string, clash: string }[]}
 */
export function findCaseClashes(tracked) {
  /** @type {Map<string, string>} */
  const seen = new Map(AGENT_NAMES.map((name) => [foldCase(name), name]));
  /** @type {Map<string, { path: string, clash: string }>} */
  const clashes = new Map();
  for (const file of tracked) {
    const parts = file.split('/');
    parts.forEach((name, i) => {
      const path = parts.slice(0, i + 1).join('/');
      const agentName = AGENT_NAMES.find((known) => foldCase(known) === foldCase(name));
      const other = seen.get(foldCase(path)) ?? path;
      seen.set(foldCase(path), other);
      const clash = agentName !== undefined && agentName !== name ? agentName : other;
      if (clash !== path) clashes.set(path, { path, clash });
    });
  }
  return [...clashes.values()];
}

/** @param {string} path */
function isEnvFile(path) {
  const name = posix.basename(path);
  return /^\.env(\..+)?$/.test(name) && name !== '.env.example';
}

/**
 * @param {{ changes: Change[], headRef: string, workspaceYaml: string, journal?: JournalVersions, tracked: string[] }} input
 *   `journal` is needed only when the diff modifies the migration journal; `tracked` is every file
 *   at HEAD.
 * @returns {Violation[]}
 */
export function findViolations({ changes, headRef, workspaceYaml, journal, tracked }) {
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
    const journalAppend =
      change.status === 'M' &&
      change.path === MIGRATION_JOURNAL &&
      journal !== undefined &&
      isJournalAppend(journal);
    if (merged && !journalAppend) {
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

  for (const { path, clash } of findCaseClashes(tracked)) {
    violations.push({
      rule: 'path-case',
      path,
      message: `${path} is the same as ${clash} on a case-insensitive disk (macOS, Windows). Use the exact spelling or another name.`,
    });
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

/**
 * The fields of a package.json that decide which code runs (each script, and `packageManager`: the
 * pnpm that CI and setup.sh install) and differ between two versions, or null when a version cannot
 * be read as one.
 * @param {ManifestVersions} manifest
 * @returns {string[] | null}
 */
export function changedCommands({ base, head }) {
  try {
    /** @param {string | null} text */
    const commands = (text) => {
      const { scripts = {}, packageManager } = text === null ? {} : JSON.parse(text);
      /** @type {Map<string, unknown>} */
      const fields = new Map();
      for (const [name, script] of Object.entries(scripts)) fields.set(`scripts.${name}`, script);
      return fields.set('packageManager', packageManager);
    };
    const before = commands(base);
    const after = commands(head);
    const names = new Set([...before.keys(), ...after.keys()]);
    return [...names].filter((name) => before.get(name) !== after.get(name));
  } catch {
    return null;
  }
}

/**
 * Changes that a reader of the PR should notice, but that block nothing.
 * @param {{ changes: Change[], manifests: Map<string, ManifestVersions> }} input
 *   `manifests` has every changed package.json by its path in `changes`.
 * @returns {Violation[]}
 */
export function findWarnings({ changes, manifests }) {
  const reason =
    'It runs code or decides what the checks check, and it has no code owner. Say in the PR body what changed here and why.';
  /** @type {Violation[]} */
  const warnings = [];
  for (const { path, oldPath } of changes) {
    if ([path, oldPath].some((p) => p !== undefined && RUNS_CODE.test(posix.basename(p)))) {
      warnings.push({ rule: 'runs-code', path, message: `${path} changed. ${reason}` });
    }
    const manifest = manifests.get(path);
    const fields = manifest ? changedCommands(manifest) : [];
    if (fields === null || fields.length > 0) {
      const names = fields ? `: ${fields.join(', ')}` : ' (the file cannot be read)';
      warnings.push({
        rule: 'runs-code',
        path,
        message: `${path} changed${names}. ${reason}`,
      });
    }
  }
  return warnings;
}

/**
 * @param {string[]} args
 * @param {string} [cwd]
 */
function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
}

/**
 * The PR's net changes: everything since the merge base of `baseRef` and HEAD.
 * @param {string} baseRef e.g. `origin/main`
 * @param {string} [cwd]
 */
export function diffChanges(baseRef, cwd) {
  return parseNameStatus(git(['diff', '--name-status', '-z', '-M', `${baseRef}...HEAD`], cwd));
}

/**
 * Every file at HEAD.
 * @param {string} [cwd]
 */
export function listTracked(cwd) {
  return git(['ls-tree', '-r', '-z', '--full-tree', '--name-only', 'HEAD'], cwd)
    .split('\0')
    .filter(Boolean);
}

/**
 * The migration journal at the merge base (what the PR's diff compares against) and at HEAD.
 * @param {string} baseRef
 * @param {string} [cwd]
 * @returns {JournalVersions}
 */
export function readJournalVersions(baseRef, cwd) {
  const mergeBase = git(['merge-base', baseRef, 'HEAD'], cwd).trim();
  return {
    base: git(['show', `${mergeBase}:${MIGRATION_JOURNAL}`], cwd),
    head: git(['show', `HEAD:${MIGRATION_JOURNAL}`], cwd),
  };
}

/**
 * Both versions of every changed package.json, by its path in `changes`.
 * @param {string} baseRef
 * @param {Change[]} changes
 * @param {string} [cwd]
 * @returns {Map<string, ManifestVersions>}
 */
export function readManifests(baseRef, changes, cwd) {
  /** @param {string | undefined} path */
  const isManifest = (path) => path !== undefined && posix.basename(path) === 'package.json';
  const changed = changes.filter(({ path, oldPath }) => isManifest(path) || isManifest(oldPath));
  if (changed.length === 0) return new Map();
  const mergeBase = git(['merge-base', baseRef, 'HEAD'], cwd).trim();
  return new Map(
    changed.map(({ status, path, oldPath }) => {
      const before = status === 'R' ? oldPath : path;
      const isNew = status === 'A' || status === 'C';
      return [
        path,
        {
          base: !isNew && isManifest(before) ? git(['show', `${mergeBase}:${before}`], cwd) : null,
          head: status !== 'D' && isManifest(path) ? git(['show', `HEAD:${path}`], cwd) : null,
        },
      ];
    }),
  );
}

function main() {
  const baseRef = process.env.GUARDS_BASE_REF || 'main';
  const headRef = process.env.GUARDS_HEAD_REF || git(['rev-parse', '--abbrev-ref', 'HEAD']).trim();
  const changes = diffChanges(`origin/${baseRef}`);
  const workspaceYaml = readFileSync('pnpm-workspace.yaml', 'utf8');
  const journal = changes.some((c) => c.status === 'M' && c.path === MIGRATION_JOURNAL)
    ? readJournalVersions(`origin/${baseRef}`)
    : undefined;

  const warnings = findWarnings({
    changes,
    manifests: readManifests(`origin/${baseRef}`, changes),
  });
  for (const warning of warnings) {
    process.stdout.write(`${formatAnnotation(warning, 'warning')}\n`);
  }

  const violations = findViolations({
    changes,
    headRef,
    workspaceYaml,
    journal,
    tracked: listTracked(),
  });
  if (violations.length === 0) {
    process.stdout.write(
      `guards: ${changes.length} changed file(s) against origin/${baseRef}, no violations, ${warnings.length} warning(s)\n`,
    );
    return;
  }
  for (const violation of violations) {
    process.stdout.write(`${formatAnnotation(violation)}\n`);
  }
  process.exitCode = 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main();
}
