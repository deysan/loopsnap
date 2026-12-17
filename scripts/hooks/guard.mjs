// Claude Code PreToolUse hook: turns the most important workflow rules into code.
// Wired in .claude/settings.json (matcher: Edit|Write|MultiEdit|NotebookEdit|Read|Grep|Bash).
// CI enforces the same rules on every PR, including commits made outside Claude Code: scripts/ci/guards.mjs.
//
// Blocks (exit code 2, the message goes back to the agent):
// 1. Secrets: editing or reading .env files with Edit/Write/MultiEdit/NotebookEdit/Read, grepping them
//    with Grep (`path` or `glob`), or shell commands that mention them (.env.example is allowed).
// 2. Acceptance scenarios (e2e/acceptance/**) outside a test/* branch: edits with the edit tools, and
//    shell commands that write to them.
// 3. Drizzle migrations that already exist on main: edits with the edit tools, and shell commands that
//    write to them.
//
// The shell checks read the command text, so they are a heuristic: a command that writes without naming
// the path (`cd e2e && rm -r acceptance`, a script file) gets through. CI is the guard that cannot be
// talked around; this hook stops honest mistakes early.
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { basename, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const MIGRATIONS_DIR = 'apps/backend/drizzle/';
const ACCEPTANCE_DIR = 'e2e/acceptance/';

const MESSAGES = {
  envShell:
    "commands that read or write .env files are not allowed. Secrets are the human's job; use .env.example for variable names.",
  envFile: (path) =>
    `${path} is a secrets file. Ask the human to edit it; never read or write secret values.`,
  envGlob: (glob) =>
    `the Grep glob ${glob} targets .env files. Secrets are the human's job; use .env.example for variable names.`,
  acceptance: (path) =>
    `${path} is an acceptance scenario (holdout). It changes only on a test/<epic>-acceptance branch through the write-acceptance skill, with human approval. If a scenario looks wrong, write that in the ticket file and mark the ticket BLOCKED.`,
  migration: (path) =>
    `${path} is already merged into main. Never edit a merged migration; change the schema and generate a new one.`,
};

export function isEnvFile(path) {
  const name = basename(path);
  return /^\.env(\..+)?$/.test(name) && name !== '.env.example';
}

export function touchesEnvFile(text) {
  const withoutExamples = text.replaceAll('.env.example', '');
  return /(^|[^\w.])\.env(\.[\w-]+)*(?![\w-])/.test(withoutExamples);
}

/** Whether a Grep glob such as `.env*` or `**\/{.env,*.ts}` can match an env file. */
export function globTargetsEnv(glob) {
  return glob.replaceAll('.env.example', '').includes('.env');
}

// Redirects that write nothing: to /dev/null, or duplicating a descriptor (2>&1). `=>` is an arrow function.
const HARMLESS_ARROWS = /&>>?\s*\/dev\/null|\d*>>?\s*\/dev\/null|\d*>&\d+|=>/g;
const WRITE_PATTERNS = [
  />/, // any remaining output redirect
  /(^|[\s;&|(`])(rm|rmdir|mv|cp|tee|touch|truncate|ln|install|rsync|dd|unlink|shred)(?=\s|$)/,
  /\bsed\b[^|;&]*\s(-[a-zA-Z]*i|--in-place)/,
  /\bperl\b[^|;&]*\s-[a-zA-Z]*i/,
  /\bgit\b[^|;&]*\s(checkout|restore|rm|mv|apply|reset|stash|clean)\b/,
  /\b(writeFile|appendFile|unlink|rm|rmdir|rename|copyFile|truncate|cp)(Sync)?\s*\(/,
];

/** Whether a shell command may write files: a heuristic over its text, erring towards "yes". */
export function looksLikeWrite(command) {
  const text = command.replace(HARMLESS_ARROWS, ' ');
  return WRITE_PATTERNS.some((pattern) => pattern.test(text));
}

/** Converts a path from a tool input or a command to a repo-relative path with forward slashes. */
export function toRepoPath(rawPath, root) {
  const absolute = isAbsolute(rawPath) ? rawPath : resolve(root, rawPath);
  return relative(root, absolute).split('\\').join('/');
}

/** The repo-relative paths a command names, as far as plain text splitting can tell. */
export function pathsInCommand(command, root) {
  return command
    .split(/[\s;&|<>()'"`=,]+/)
    .filter((token) => token && !token.startsWith('-'))
    .map((token) => toRepoPath(token, root));
}

const inDir = (path, dir) => path === dir.slice(0, -1) || path.startsWith(dir);

/** The longest prefix of a path without glob characters, without a trailing slash. */
function globBase(path) {
  const index = path.search(/[*?[{]/);
  if (index === -1) return path;
  return path.slice(0, path.lastIndexOf('/', index)).replace(/\/$/, '');
}

/**
 * Decides one tool call. Returns the reason to block it, or null to let it run.
 * @param {{ tool_name?: string, tool_input?: Record<string, unknown> }} input the hook's stdin JSON
 * @param {{ root: string, branch: () => string, onMain: (path: string) => boolean }} ctx
 *   `branch` gives the current branch; `onMain` tells whether a repo path exists on main.
 * @returns {string | null}
 */
export function checkToolUse(input, ctx) {
  const tool = input.tool_name;
  const toolInput = input.tool_input ?? {};
  const field = (name) => (typeof toolInput[name] === 'string' ? toolInput[name] : '');

  if (tool === 'Bash') {
    const command = field('command');
    if (touchesEnvFile(command)) return MESSAGES.envShell;
    if (!looksLikeWrite(command)) return null;
    const paths = pathsInCommand(command, ctx.root);
    const scenario = paths.find((path) => inDir(path, ACCEPTANCE_DIR));
    if (scenario && !ctx.branch().startsWith('test/')) return MESSAGES.acceptance(scenario);
    const migration = paths.find(
      (path) => inDir(path, MIGRATIONS_DIR) && ctx.onMain(globBase(path)),
    );
    if (migration) return MESSAGES.migration(migration);
    return null;
  }

  if (tool === 'Read' || tool === 'Grep') {
    const rawPath = tool === 'Read' ? field('file_path') : field('path');
    if (rawPath && isEnvFile(rawPath)) return MESSAGES.envFile(toRepoPath(rawPath, ctx.root));
    const glob = field('glob');
    if (tool === 'Grep' && glob && globTargetsEnv(glob)) return MESSAGES.envGlob(glob);
    return null;
  }

  if (!EDIT_TOOLS.has(tool)) return null;

  const rawPath = field('file_path') || field('notebook_path');
  if (!rawPath) return null;
  const path = toRepoPath(rawPath, ctx.root);

  if (isEnvFile(path)) return MESSAGES.envFile(path);
  if (path.startsWith(ACCEPTANCE_DIR) && !ctx.branch().startsWith('test/')) {
    return MESSAGES.acceptance(path);
  }
  if (path.startsWith(MIGRATIONS_DIR) && ctx.onMain(path)) return MESSAGES.migration(path);
  return null;
}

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

/** A context backed by the real repository. */
export function gitContext(root) {
  return {
    root,
    branch: () => git(['rev-parse', '--abbrev-ref', 'HEAD'], root) ?? '',
    onMain: (path) => git(['cat-file', '-e', `main:${path}`], root) !== null,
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
  const reason = checkToolUse(input, gitContext(root));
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
