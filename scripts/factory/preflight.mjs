// What must be true before the ticket driver starts a Claude process: the human's login pays, the
// settings of the repo load, and the guard hook blocks. It makes no model call.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { GUARD_REASON, runEditHooks } from '../agent/probe.mjs';
import { paidVariables, settingsFlags, settingsMessage, stepEnvironment } from './claude.mjs';

/**
 * Claude Code's own message about settings that it skipped, or null. It appears only with text output,
 * and the steps need another format, so this asks with the same flags: `/usage` is answered by the
 * program itself, without a model.
 * @param {{ root: string, env: NodeJS.ProcessEnv, command: string[] }} input
 * @returns {string | null}
 */
export function settingsProblem({ root, env, command }) {
  const [program = '', ...first] = command;
  const { status, stderr, error } = spawnSync(
    program,
    [...first, '-p', '/usage', '--permission-mode', 'bypassPermissions', ...settingsFlags()],
    {
      cwd: root,
      env: stepEnvironment(env, 'preflight'),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 60_000,
    },
  );
  const message = settingsMessage(stderr ?? '');
  if (message) return message;
  if (status === 0) return null;
  return `claude does not start (exit code ${status}): ${(error?.message ?? stderr).slice(0, 300)}`;
}

/** The guard's answer to a forbidden edit, by our own test. @param {{ root: string, env: NodeJS.ProcessEnv, home: string }} input */
function hookProblem({ root, env, home }) {
  let results;
  try {
    results = runEditHooks({ root, path: env.PATH, home });
  } catch (error) {
    return `.claude/settings.json cannot be read: ${error instanceof Error ? error.message : error}`;
  }
  // A hook that cannot start and a guard that crashes also end with 2, so ask for the reason.
  const blocks = results.some((r) => r.status === 2 && r.stderr.includes(GUARD_REASON));
  return blocks
    ? null
    : `the guard hook does not block a forbidden edit: ${JSON.stringify(results)}`;
}

/**
 * Everything that makes a step unsafe. Empty: it may start.
 * @param {{ root: string, env: NodeJS.ProcessEnv, home: string, command: string[] }} input
 * @returns {string[]}
 */
export function safetyProblems(input) {
  const { env, home } = input;
  const personal = join(home, '.claude', 'settings.json');
  const helper = existsSync(personal) && /"apiKeyHelper"/.test(readFileSync(personal, 'utf8'));
  const paid = paidVariables(env);
  const problems = [
    process.platform !== 'linux' && 'the driver runs only in the agent sandbox (Linux)',
    paid.length > 0 && `these variables bypass the Claude login: ${paid.join(', ')}`,
    helper && 'apiKeyHelper is set in ~/.claude/settings.json',
    hookProblem(input),
  ].filter((problem) => typeof problem === 'string');
  // Only when it is clear who pays.
  const settings = problems.length === 0 ? settingsProblem(input) : null;
  return settings === null ? problems : [settings];
}

/** Changes when a file of the driver changes, so that a running driver notices it. @param {string} root */
export function driverHash(root) {
  const dir = join(root, 'scripts', 'factory');
  const files = readdirSync(dir).filter((n) => n.endsWith('.mjs') && !n.startsWith('dashboard'));
  const hash = createHash('sha256');
  for (const name of files.sort()) hash.update(name).update(readFileSync(join(dir, name)));
  return hash.digest('hex');
}
