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
// The shell checks read the command text, so they are a heuristic. A command counts as writing to every
// path it names when it runs a writing command (rm, mv, cp, tee, sed -i, git checkout, fs writes, ...),
// otherwise only to its redirect targets; a protected folder's parents count too (`rm -rf e2e`).
// A command that writes without naming the path (a script file, a variable) gets through. CI is the guard that cannot be
// talked around; this hook stops honest mistakes early.
import { execFileSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { basename, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const MIGRATIONS_DIR = 'apps/backend/drizzle';
const ACCEPTANCE_DIR = 'e2e/acceptance';

const MESSAGES = {
  envShell:
    "commands that read or write .env files are not allowed. Secrets are the human's job; use .env.example for variable names.",
  envFile: (path) =>
    `${path} is a secrets file. Ask the human to edit it; never read or write secret values.`,
  envGlob: (glob) =>
    `the Grep glob ${glob} targets .env files. Secrets are the human's job; use .env.example for variable names.`,
  acceptance: (path) =>
    `${path} is or contains acceptance scenarios (holdout). It changes only on a test/<epic>-acceptance branch through the write-acceptance skill, with human approval. If a scenario looks wrong, write that in the ticket file and mark the ticket BLOCKED.`,
  migration: (path) =>
    `${path} is or contains a migration already merged into main. Never edit a merged migration; change the schema and generate a new one.`,
};

export function isEnvFile(path) {
  // Lower-cased: on a case-insensitive file system (macOS default) `.ENV` opens the same file.
  const name = basename(path).toLowerCase();
  return /^\.env(\..+)?$/.test(name) && name !== '.env.example';
}

export function touchesEnvFile(text) {
  const withoutExamples = text.replaceAll('.env.example', '');
  return /(^|[^\w.])\.env(\.[\w-]+)*(?![\w-])/i.test(withoutExamples);
}

const ENV_SAMPLES = ['.env', '.env.local', '.env.development', '.env.production', '.env.test'];

/** A basename glob (`*`, `?`, `[...]`) as a case-insensitive regular expression. */
function basenameGlobToRegExp(glob) {
  const source = glob
    .replace(/[.+^$()|\\]/g, '\\$&')
    .replaceAll('*', '[^/]*')
    .replaceAll('?', '[^/]');
  return new RegExp(`^${source}$`, 'i');
}

/** Whether a Grep glob such as `.env*`, `*.env` or `**\/{.env,*.ts}` can match an env file. */
export function globTargetsEnv(glob) {
  return glob
    .split(/[{},]/)
    .map((alternative) => alternative.split('/').pop() ?? '')
    .filter(Boolean)
    .some((name) => {
      try {
        const pattern = basenameGlobToRegExp(name);
        return ENV_SAMPLES.some((sample) => pattern.test(sample));
      } catch {
        return name.includes('.env'); // an unparsable class like `[`: decide by the text
      }
    });
}

// Text that never writes: redirects to /dev/null, descriptor copies (2>&1), arrow functions (=>),
// and quoted commit messages (`-m "…"`), which often name paths in prose.
const NOT_WRITES = [
  /&>>?\s*\/dev\/null/g,
  /\d*>>?\s*\/dev\/null/g,
  /\d*>&\d+/g,
  /=>/g,
  /(\s-m\s*)"[^"]*"/g,
  /(\s-m\s*)'[^']*'/g,
];
// Output redirects: the target is the only path they write.
const REDIRECT = /(?:\d|&)?>>?\|?\s*([^\s;&|<>()]+)/g;
// Commands that write to the paths they are given. Command words count only in command position.
const WRITE_COMMANDS = [
  /(^|[;&|(`]|\$\(|\bsudo|\bxargs|-exec)\s*(rm|rmdir|mv|cp|tee|touch|truncate|ln|install|rsync|dd|unlink|shred)(?=\s|$)/,
  /\bsed\b[^|;&]*\s(-[a-zA-Z]*i|--in-place)/,
  /\bperl\b[^|;&]*\s-[a-zA-Z]*i/,
  /\bgit\b[^|;&]*\s(checkout|restore|rm|mv|apply|reset|stash|clean)\b/,
  /\b(writeFile|appendFile|unlink|rm|rmdir|rename|copyFile|truncate|cp)(Sync)?\s*\(/,
];

function withoutNonWrites(command) {
  return NOT_WRITES.reduce(
    // Keeps the `-m` of a commit message; patterns without a group get the offset as `prefix`.
    (text, pattern) =>
      text.replace(pattern, (_match, prefix) =>
        typeof prefix === 'string' ? `${prefix}"" ` : ' ',
      ),
    command,
  );
}

/**
 * The raw paths a shell command may write, as far as its text tells: every word when it runs a
 * writing command, otherwise only the targets of its output redirects. Errs towards "yes".
 */
export function writeTargets(command) {
  const text = withoutNonWrites(command);
  const redirects = [...text.matchAll(REDIRECT)].map((match) => match[1]);
  if (WRITE_COMMANDS.some((pattern) => pattern.test(text))) return words(text);
  return redirects.flatMap(words);
}

/** Whether a shell command may write files. */
export function looksLikeWrite(command) {
  return writeTargets(command).length > 0;
}

/** The words of a command that could be paths: split on shell punctuation, flags dropped. */
function words(text) {
  return text.split(/[\s;&|<>()'"`=,{}]+/).filter((token) => token && !token.startsWith('-'));
}

/**
 * Converts a path from a tool input or a command to a path relative to the repo root, with
 * forward slashes. Relative paths are resolved against `base` (the shell's working folder).
 */
export function toRepoPath(rawPath, root, base = root) {
  const absolute = isAbsolute(rawPath) ? rawPath : resolve(base, rawPath);
  return relative(root, absolute).split('\\').join('/');
}

/** Whether a repo path is the folder `dir`, inside it, or one of its parents (writing there can reach it). */
function reaches(path, dir) {
  return path === dir || path.startsWith(`${dir}/`) || path === '' || dir.startsWith(`${path}/`);
}

/** The longest prefix of a path without glob characters, without a trailing slash. */
function globBase(path) {
  const index = path.search(/[*?[]/);
  if (index === -1) return path;
  return path.slice(0, path.lastIndexOf('/', index)).replace(/\/$/, '');
}

/** The shell's working folder when it is inside the repo, else the repo root. */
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
  const field = (name) => (typeof toolInput[name] === 'string' ? toolInput[name] : '');

  if (tool === 'Bash') {
    const command = field('command');
    if (touchesEnvFile(command)) return MESSAGES.envShell;
    const base = shellBase(input.cwd, ctx.root);
    const paths = writeTargets(command).map((token) => toRepoPath(token, ctx.root, base));
    const scenario = paths.find((path) => reaches(path, ACCEPTANCE_DIR));
    if (scenario !== undefined && !ctx.branch().startsWith('test/')) {
      return MESSAGES.acceptance(scenario || '.');
    }
    const migration = paths.find(
      (path) =>
        reaches(path, MIGRATIONS_DIR) &&
        ctx.onMain(path.startsWith(`${MIGRATIONS_DIR}/`) ? globBase(path) : MIGRATIONS_DIR),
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

  if (!EDIT_TOOLS.has(tool)) return null;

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
    // A clone or worktree may have only origin/main, or a stale local main: a path on either counts.
    onMain: (path) =>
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
