// Claude Code PreToolUse hook: turns the most important workflow rules into code.
// Wired in .claude/settings.json (matcher: Edit|Write|MultiEdit|NotebookEdit|Read|Grep|Bash).
// The command there ends with `|| exit 2`: only 2 blocks, so without it a hook that cannot start (no
// `node` on the PATH) would let everything through. `"onFailure": "block"` does the same for a hook that
// runs into its `timeout`, from Claude Code 2.1.295 on (docs/runbooks/agent-identity.md → The guard hook).
// CI enforces the same rules on every PR, including commits made outside Claude Code: scripts/ci/guards.mjs.
//
// Blocks (exit code 2, the message goes back to the agent):
// 1. Secrets: editing or reading .env files with Edit/Write/MultiEdit/NotebookEdit/Read, grepping them
//    with Grep (`path` or `glob`), or shell commands that mention them (.env.example is allowed).
// 2. Acceptance scenarios (e2e/acceptance/**) outside a test/* branch: edits with the edit tools, and
//    shell commands that write to them.
// 3. Drizzle migrations that already exist on main: edits with the edit tools, and shell commands that
//    write to them.
// 4. Merging a PR directly (`gh pr merge`, `gh api`): scripts/agent/merge-pr.mjs does it, after it has
//    checked CI on main and the PR. CI cannot enforce this one; `mergesPullRequest` in shell.mjs lists
//    the ways around it.
//
// The shell checks read the command text with a small parser (scripts/hooks/shell.mjs): for each
// simple command it works out which paths it writes (rm, mv, cp, tee, sed -i, git checkout, find -delete,
// redirects, ...); a protected folder's parents count too (`rm -rf e2e`). When the targets cannot be
// known (a variable, xargs, find -exec, Node fs calls), every word of the command counts. It is still a
// heuristic: a script file that writes gets through. CI is the guard that cannot be talked around; this
// hook stops honest mistakes early.
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { basename, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { expandBraces, mergesPullRequest, writeTargets } from './shell.mjs';

const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const MIGRATIONS_DIR = 'apps/backend/drizzle';
const ACCEPTANCE_DIR = 'e2e/acceptance';

const MESSAGES = {
  envShell:
    "commands that read or write .env files are not allowed. Secrets are the human's job; use .env.example for variable names.",
  envFile: (/** @type {string} */ path) =>
    `${path} is a secrets file. Ask the human to edit it; never read or write secret values.`,
  envGlob: (/** @type {string} */ glob) =>
    `the Grep glob ${glob} targets .env files. Secrets are the human's job; use .env.example for variable names.`,
  acceptance: (/** @type {string} */ path) =>
    `${path} is or contains acceptance scenarios (holdout). It changes only on a test/<epic>-acceptance branch through the write-acceptance skill, with human approval. If a scenario looks wrong, write that in the ticket file and mark the ticket BLOCKED.`,
  migration: (/** @type {string} */ path) =>
    `${path} is or contains a migration already merged into main. Never edit a merged migration; change the schema and generate a new one.`,
  merge:
    'a PR is merged only by `node scripts/agent/merge-pr.mjs <PR number>`, which first checks that CI on main is green. If it refuses, fix the cause or write BLOCKED. For the options of the command itself: `gh help pr merge`.',
};

/** @param {string} path */
export function isEnvFile(path) {
  // Lower-cased: on a case-insensitive file system (macOS default) `.ENV` opens the same file.
  const name = basename(path).toLowerCase();
  return /^\.env(\..+)?$/.test(name) && name !== '.env.example';
}

/** @param {string} text */
export function touchesEnvFile(text) {
  const withoutExamples = text.replaceAll('.env.example', '');
  return /(^|[^\w.])\.env(\.[\w-]+)*(?![\w-])/i.test(withoutExamples);
}

const ENV_SAMPLES = ['.env', '.env.local', '.env.development', '.env.production', '.env.test'];

/**
 * A basename glob (`*`, `?`, `[...]`) as a case-insensitive regular expression.
 * @param {string} glob
 */
function basenameGlobToRegExp(glob) {
  const source = glob
    .replace(/[.+^$()|\\]/g, '\\$&')
    .replaceAll('*', '[^/]*')
    .replaceAll('?', '[^/]');
  return new RegExp(`^${source}$`, 'i');
}

/**
 * Whether a Grep glob such as `.env*`, `*.{env,ts}` or `**\/.env.local` can match an env file.
 * @param {string} glob
 */
export function globTargetsEnv(glob) {
  return expandBraces(glob)
    .map((alternative) => alternative.split('/').pop() ?? '')
    .filter((name) => /env/i.test(name)) // a bare `*` matches dotfiles only in some tools
    .some((name) => {
      try {
        const pattern = basenameGlobToRegExp(name);
        return ENV_SAMPLES.some((sample) => pattern.test(sample));
      } catch {
        return /\.env/i.test(name); // an unparsable class like `[`: decide by the text
      }
    });
}

/**
 * Whether a shell command may write files (see `scripts/hooks/shell.mjs`).
 * @param {string} command
 */
export function looksLikeWrite(command) {
  return writeTargets(command, '/').length > 0;
}

/**
 * Converts a path from a tool input to a path relative to the repo root, with forward slashes.
 * Relative paths are resolved against `base`.
 * @param {string} rawPath
 * @param {string} root
 */
export function toRepoPath(rawPath, root, base = root) {
  const absolute = isAbsolute(rawPath) ? rawPath : resolve(base, rawPath);
  return relative(root, absolute).split('\\').join('/');
}

/**
 * Whether a repo path is the folder `dir`, inside it, or one of its parents (writing there can reach it).
 * @param {string} path
 * @param {string} dir
 */
function reaches(path, dir) {
  return path === dir || path.startsWith(`${dir}/`) || path === '' || dir.startsWith(`${path}/`);
}

/**
 * The longest leading part of a path without glob characters (`e2e/*` → `e2e`, `*` → ``).
 * @param {string} path
 */
function globBase(path) {
  const index = path.search(/[*?[]/);
  if (index === -1) return path;
  const slash = path.lastIndexOf('/', index);
  return slash === -1 ? '' : path.slice(0, slash);
}

/**
 * The shell's working folder when it is inside the repo, else the repo root.
 * @param {string | undefined} cwd
 * @param {string} root
 */
function shellBase(cwd, root) {
  if (typeof cwd !== 'string' || !cwd) return root;
  const inside = relative(root, cwd);
  return inside.startsWith('..') || isAbsolute(inside) ? root : cwd;
}

/**
 * Decides one tool call. Returns the reason to block it, or null to let it run.
 * @param {{ tool_name?: string, tool_input?: Record<string, unknown>, cwd?: string }} input
 *   the hook's stdin JSON
 * @param {{ root: string, branch: () => string, onMain: (path: string) => boolean }} ctx
 *   `branch` gives the current branch; `onMain` tells whether a repo path exists on main.
 * @returns {string | null}
 */
export function checkToolUse(input, ctx) {
  const tool = input.tool_name;
  const toolInput = input.tool_input ?? {};
  /** @param {string} name */
  const field = (name) => {
    const value = toolInput[name];
    return typeof value === 'string' ? value : '';
  };

  if (tool === 'Bash') {
    const command = field('command');
    if (touchesEnvFile(command)) return MESSAGES.envShell;
    if (mergesPullRequest(command)) return MESSAGES.merge;
    const base = shellBase(input.cwd, ctx.root);
    const paths = writeTargets(command, base).map((path) => globBase(toRepoPath(path, ctx.root)));
    const scenario = paths.find((path) => reaches(path, ACCEPTANCE_DIR));
    if (scenario !== undefined && !ctx.branch().startsWith('test/')) {
      return MESSAGES.acceptance(scenario || '.');
    }
    const migration = paths.find(
      (path) =>
        reaches(path, MIGRATIONS_DIR) &&
        ctx.onMain(path.startsWith(`${MIGRATIONS_DIR}/`) ? path : MIGRATIONS_DIR),
    );
    if (migration !== undefined) return MESSAGES.migration(migration || '.');
    return null;
  }

  if (tool === 'Read' || tool === 'Grep') {
    const rawPath = tool === 'Read' ? field('file_path') : field('path');
    if (rawPath && isEnvFile(rawPath)) return MESSAGES.envFile(toRepoPath(rawPath, ctx.root));
    const glob = field('glob');
    if (tool === 'Grep' && glob && globTargetsEnv(glob)) return MESSAGES.envGlob(glob);
    return null;
  }

  if (tool === undefined || !EDIT_TOOLS.has(tool)) return null;

  const rawPath = field('file_path') || field('notebook_path');
  if (!rawPath) return null;
  const path = toRepoPath(rawPath, ctx.root);

  if (isEnvFile(path)) return MESSAGES.envFile(path);
  if (path.startsWith(`${ACCEPTANCE_DIR}/`) && !ctx.branch().startsWith('test/')) {
    return MESSAGES.acceptance(path);
  }
  if (path.startsWith(`${MIGRATIONS_DIR}/`) && ctx.onMain(path)) return MESSAGES.migration(path);
  return null;
}

/** @param {string[]} args @param {string} cwd */
function git(args, cwd) {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

/**
 * A context backed by the real repository.
 * @param {string} root
 */
export function gitContext(root) {
  return {
    root,
    branch: () => git(['rev-parse', '--abbrev-ref', 'HEAD'], root) ?? '',
    // A clone or worktree may have only origin/main, or a stale local main: a path on either counts.
    onMain: (/** @type {string} */ path) =>
      ['main', 'origin/main'].some(
        (ref) => git(['cat-file', '-e', `${ref}:${path}`], root) !== null,
      ),
  };
}

function main() {
  let input;
  try {
    input = JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    process.exit(0);
  }
  if (!input || typeof input !== 'object') process.exit(0);

  const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  let reason;
  try {
    reason = checkToolUse(input, gitContext(root));
  } catch (error) {
    // Fail closed: an uncaught error exits 1, which Claude Code treats as "allow".
    reason = `the guard itself failed (${error instanceof Error ? error.message : String(error)}). Fix scripts/hooks/guard.mjs or write BLOCKED in the ticket.`;
  }
  if (reason) {
    process.stderr.write(`Blocked by scripts/hooks/guard.mjs: ${reason}\n`);
    process.exit(2);
  }
  process.exit(0);
}

// Run only when executed (`node guard.mjs`), not when imported by the tests. Node resolves symlinks in
// import.meta.url, so compare real paths: a symlinked project folder must not silently skip the hook.
function isEntryPoint() {
  try {
    return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint()) main();
