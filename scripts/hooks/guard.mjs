// Claude Code PreToolUse hook: turns the most important workflow rules into code.
// Wired in .claude/settings.json.
// CI enforces the same rules on every PR, including commits made outside Claude Code: scripts/ci/guards.mjs.
//
// Blocks (exit code 2, the message goes back to the agent):
// 1. Editing .env files, or shell commands that touch them (.env.example is allowed).
// 2. Editing acceptance scenarios (e2e/acceptance/**) outside a test/* branch.
// 3. Editing a Drizzle migration that already exists on main.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename, isAbsolute, relative, resolve } from 'node:path';

const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const MIGRATIONS_DIR = 'apps/backend/drizzle/';
const ACCEPTANCE_DIR = 'e2e/acceptance/';

function readInput() {
  try {
    return JSON.parse(readFileSync(0, 'utf8'));
  } catch {
    return null;
  }
}

function block(message) {
  process.stderr.write(`Blocked by scripts/hooks/guard.mjs: ${message}\n`);
  process.exit(2);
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

function isEnvFile(path) {
  const name = basename(path);
  return /^\.env(\..+)?$/.test(name) && name !== '.env.example';
}

function touchesEnvFile(command) {
  const withoutExamples = command.replaceAll('.env.example', '');
  return /(^|[^\w.])\.env(\.[\w-]+)*(?![\w-])/.test(withoutExamples);
}

const input = readInput();
if (!input) process.exit(0);

const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
const tool = input.tool_name;
const toolInput = input.tool_input ?? {};

if (tool === 'Bash') {
  const command = String(toolInput.command ?? '');
  if (touchesEnvFile(command)) {
    block(
      "commands that read or write .env files are not allowed. Secrets are the human's job; use .env.example for variable names.",
    );
  }
  process.exit(0);
}

if (!EDIT_TOOLS.has(tool)) process.exit(0);

const rawPath = String(toolInput.file_path ?? toolInput.notebook_path ?? '');
if (!rawPath) process.exit(0);
const absolute = isAbsolute(rawPath) ? rawPath : resolve(root, rawPath);
const path = relative(root, absolute).split('\\').join('/');

if (isEnvFile(path)) {
  block(`${path} is a secrets file. Ask the human to edit it; never write secret values.`);
}

if (path.startsWith(ACCEPTANCE_DIR)) {
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD'], root) ?? '';
  if (!branch.startsWith('test/')) {
    block(
      `${path} is an acceptance scenario (holdout). It changes only on a test/<epic>-acceptance branch through the write-acceptance skill, with human approval. If a scenario looks wrong, write that in the ticket file and mark the ticket BLOCKED.`,
    );
  }
}

if (path.startsWith(MIGRATIONS_DIR) && git(['cat-file', '-e', `main:${path}`], root) !== null) {
  block(
    `${path} is already merged into main. Never edit a merged migration; change the schema and generate a new one.`,
  );
}

process.exit(0);
