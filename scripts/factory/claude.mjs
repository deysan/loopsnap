// Runs one headless Claude process (`claude -p`) for the ticket driver and says how it ended.
//
// The process's own "success" is only one input. A run also fails when
// - it lost background work, or left a process running;
// - a tool ran without the guard hook, or a settings file did not load;
// - it was not paid by the Claude login;
// - it passed a limit of the driver.
//
// Checked against Claude Code 2.1.358 (docs/tickets/T-F.1.md). After an upgrade run prove.mjs again.
import { spawn } from 'node:child_process';
import { createWriteStream, readdirSync, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';

import { RUN_ID_VARIABLE } from '../agent/driver-step.mjs';

/** Tools that .claude/settings.json sends through the guard hook. */
const GUARDED_TOOLS = new Set(['Bash', 'Read', 'Grep', 'Edit', 'Write']);

/** Variables that make Claude Code use something else than the human's Claude login. */
const PAID_VARIABLES =
  /^(ANTHROPIC_(API_KEY|AUTH_TOKEN|BASE_URL|PROFILE)|CLAUDE_CODE_USE_(BEDROCK|VERTEX|FOUNDRY|MANTLE|ANTHROPIC_\w+))$/;

/** Claude Code's own words, with text output only: with json formats it stays silent (measured). */
const SETTINGS_MESSAGE = /These settings (did not load|entries were skipped)[^]*/;
const LOST_WORK_MESSAGE =
  /^.*(Background tasks still running|stopped after reaching its background time limit|Nothing reads the output any more).*$/m;
const PLAN_LIMIT = /hit your .{0,40}limit|out of usage credits|usage credits required/i;

/** git starts these by itself; they end alone and nobody waits for them. */
const HARMLESS_LEFTOVER = /\bgit\b.*\b(gc|maintenance)\b/;

/**
 * @typedef {{ output: number, cached: number, cost: number }} Usage
 *   `cached` counts all input: read from the cache, written to it, and the little that is neither.
 * @typedef {'ok' | 'usage-limit' | 'ticket-limit' | 'step-limit' | 'unsafe' | 'lost-work' | 'api-error' | 'interrupted' | 'failed'} Kind
 * @typedef {object} Outcome
 * @property {Kind} kind
 * @property {string} detail why it is not `ok`
 * @property {string} text Claude's last answer
 * @property {unknown} structured the answer to `--json-schema`
 * @property {Usage} usage
 * @property {number} turns
 * @property {number} ms
 * @property {string} model
 * @property {Date | null} resetsAt when a usage limit ends
 */

/** @param {NodeJS.ProcessEnv} env @returns {string[]} */
export const paidVariables = (env) =>
  Object.keys(env).filter((name) => PAID_VARIABLES.test(name) && env[name]);

/**
 * The environment of a step: nothing of a Claude session that started the driver, no background work,
 * and time for a long command in the foreground (the full e2e run takes 8 to 9 minutes).
 * @param {NodeJS.ProcessEnv} env
 * @param {string} runId
 * @returns {NodeJS.ProcessEnv}
 */
export function stepEnvironment(env, runId) {
  const kept = Object.entries(env).filter(
    ([name]) =>
      name === 'CLAUDE_ENV_FILE' || !/^(CLAUDE|ANTHROPIC_|AI_AGENT$|BASH_\w+_MS$)/.test(name),
  );
  return {
    ...Object.fromEntries(kept),
    [RUN_ID_VARIABLE]: runId,
    CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1',
    CLAUDE_CODE_DISABLE_CRON: '1',
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
    DISABLE_AUTOUPDATER: '1',
    BASH_DEFAULT_TIMEOUT_MS: String(20 * 60_000),
    BASH_MAX_TIMEOUT_MS: String(30 * 60_000),
  };
}

/**
 * The settings on top of the project's: the driver merges nothing and posts to Slack itself.
 * The scripts refuse inside a step by themselves; these rules say so before they start. Reading them is
 * fine. `disableAllHooks` here wins over the same key in every settings file.
 */
const EXTRA_SETTINGS = {
  disableAllHooks: false,
  permissions: { deny: ['Bash(node *merge-pr.mjs*)', 'Bash(node *slack.mjs*)'] },
};

/** Flags that decide which settings load. The check before a step uses the same ones. */
export const settingsFlags = (/** @type {Record<string, unknown>} */ settings = EXTRA_SETTINGS) => [
  '--setting-sources',
  'user,project',
  '--settings',
  JSON.stringify(settings),
  '--strict-mcp-config',
];

export const WORK_TOOLS = 'Bash,Read,Edit,Write,Grep,Glob,WebSearch,WebFetch';
export const REVIEW_TOOLS = 'Read,Grep,Glob';

/**
 * @param {object} input
 * @param {string} input.prompt
 * @param {string} input.model
 * @param {'work' | 'review'} input.mode
 * @param {number} input.turns
 * @param {number} input.budgetUsd
 * @param {object} [input.schema] for a checked JSON answer
 * @param {Record<string, unknown>} [input.settings]
 */
export function claudeArgs({ prompt, model, mode, turns, budgetUsd, schema, settings }) {
  return [
    '-p',
    prompt,
    '--model',
    model,
    '--permission-mode',
    mode === 'work' ? 'bypassPermissions' : 'dontAsk',
    '--tools',
    mode === 'work' ? WORK_TOOLS : REVIEW_TOOLS,
    '--max-turns',
    String(turns),
    '--max-budget-usd',
    String(budgetUsd),
    ...settingsFlags(settings),
    ...(schema ? ['--json-schema', JSON.stringify(schema)] : []),
    // The hook runs and the final token numbers are only in these events.
    '--output-format',
    'stream-json',
    '--verbose',
    '--include-hook-events',
    '--include-partial-messages',
  ];
}

/** Claude Code's message about a settings file that it skipped, or null. @param {string} stderr */
export const settingsMessage = (stderr) => SETTINGS_MESSAGE.exec(stderr)?.[0].trim() ?? null;

/**
 * Reads the event stream of one run.
 * @param {{ outputLeft: number, cachedLeft: number, guarded?: boolean }} limits tokens that the ticket
 *   has left; `guarded: false` is only for the control run of prove.mjs
 */
export function createMonitor({ outputLeft, cachedLeft, guarded = true }) {
  /** @type {Usage} */
  const usage = { output: 0, cached: 0, cost: 0 };
  /** @type {Map<string, string>} background tasks and their last known state */
  const tasks = new Map();
  /** @type {Map<string, string>} tool calls without a result yet, by id */
  const calls = new Map();
  /** @type {Map<string, number>} hook runs that no tool call has used up yet, by tool */
  const hooks = new Map();
  const state = {
    /** @type {any} */ result: null,
    model: '',
    turns: 0,
    /** @type {number | null} */ resetsAt: null,
    rejected: false,
    /** @type {string[]} */ tools: [],
  };

  /** @param {any} event */
  function onSystem(event) {
    if (event.subtype === 'init') {
      state.model = event.model;
      state.tools = event.tools;
      if (event.apiKeySource !== 'none') {
        return { kind: 'unsafe', detail: `an API key pays for this run (${event.apiKeySource})` };
      }
    }
    if (event.subtype === 'hook_response' && event.hook_event === 'PreToolUse') {
      const tool = String(event.hook_name).split(':')[1] ?? '';
      if (event.outcome === 'success' || event.exit_code === 2) {
        hooks.set(tool, (hooks.get(tool) ?? 0) + 1);
      }
    }
    if (event.ambient === true) return null;
    if (event.subtype === 'task_started' && event.is_backgrounded !== false) {
      tasks.set(event.task_id, 'running');
    }
    if (event.subtype === 'task_updated') {
      const { is_backgrounded: moved, status } = event.patch ?? {};
      if (moved === true || (tasks.has(event.task_id) && status)) {
        tasks.set(event.task_id, status ?? 'running');
      }
    }
    if (event.subtype === 'task_notification' && tasks.has(event.task_id)) {
      tasks.set(event.task_id, event.status);
    }
    return null;
  }

  /** @param {any} event */
  function onToolResult(event) {
    const content = Array.isArray(event.message?.content) ? event.message.content : [];
    for (const { type, tool_use_id: id, is_error: failed } of content) {
      if (type !== 'tool_result') continue;
      const tool = calls.get(id) ?? '';
      calls.delete(id);
      const runs = hooks.get(tool) ?? 0;
      if (runs > 0) hooks.set(tool, runs - 1);
      // A call that Claude Code refuses before the hook (a wrong parameter, a deny rule) did nothing.
      else if (guarded && !failed && GUARDED_TOOLS.has(tool)) {
        return { kind: 'unsafe', detail: `${tool} ran without the guard hook` };
      }
    }
    return null;
  }

  /**
   * @param {any} event
   * @returns {{ kind: string, detail: string } | null} a reason to stop the run at once
   */
  function onEvent(event) {
    if (event.type === 'system') return onSystem(event);
    if (event.type === 'user') return onToolResult(event);
    if (event.type === 'assistant') {
      for (const block of event.message.content) {
        if (block.type === 'tool_use') calls.set(block.id, block.name);
      }
    }
    if (event.type === 'stream_event' && event.event.type === 'message_delta') {
      const used = event.event.usage ?? {};
      usage.output += used.output_tokens ?? 0;
      usage.cached +=
        (used.input_tokens ?? 0) +
        (used.cache_read_input_tokens ?? 0) +
        (used.cache_creation_input_tokens ?? 0);
      state.turns += 1;
      if (usage.output > outputLeft || usage.cached > cachedLeft) {
        return {
          kind: 'ticket-limit',
          detail: `the ticket has no tokens left (this run: ${usage.output} output, ${usage.cached} cached)`,
        };
      }
    }
    if (event.type === 'rate_limit_event') {
      const info = event.rate_limit_info ?? {};
      state.resetsAt = info.resetsAt ?? state.resetsAt;
      state.rejected = info.status === 'rejected';
      if (info.isUsingOverage === true || info.overageEnabled === true) {
        return { kind: 'unsafe', detail: 'usage credits are on, so this run could cost money' };
      }
    }
    if (event.type === 'result') {
      state.result = event;
      // The whole run, also calls that the stream does not show.
      usage.output = 0;
      usage.cached = 0;
      for (const model of Object.values(event.modelUsage ?? {})) {
        usage.output += model.outputTokens;
        usage.cached +=
          model.inputTokens + model.cacheReadInputTokens + model.cacheCreationInputTokens;
      }
      usage.cost = event.total_cost_usd ?? 0;
    }
    return null;
  }

  return {
    usage,
    state,
    onEvent,
    /** Background work that did not end by itself. */
    lostTasks: () => [...tasks].filter(([, status]) => !['completed', 'failed'].includes(status)),
  };
}

/**
 * How a run ended, from everything that is known after it. The order matters: what makes the run
 * unsafe or its result worthless comes before what Claude says about it.
 * @param {object} input
 * @param {ReturnType<typeof createMonitor>} input.monitor
 * @param {{ kind: string, detail: string } | null} input.stopped why the driver stopped it
 * @param {number | null} input.code
 * @param {string} input.stderr
 * @param {string[]} input.leftovers commands of processes that outlived it
 * @returns {{ kind: Kind, detail: string }}
 */
export function judge({ monitor, stopped, code, stderr, leftovers }) {
  const settings = settingsMessage(stderr);
  if (settings) return { kind: 'unsafe', detail: settings };
  if (stopped) return /** @type {{ kind: Kind, detail: string }} */ (stopped);

  const { result, rejected } = monitor.state;
  const said = [result?.result, ...(result?.errors ?? []), stderr].filter(Boolean).join('\n');
  if (result?.is_error !== false && (rejected || PLAN_LIMIT.test(said))) {
    return { kind: 'usage-limit', detail: said.slice(0, 300) };
  }

  const lost = [
    ...monitor.lostTasks().map(([id, status]) => `background task ${id} is ${status}`),
    ...(LOST_WORK_MESSAGE.exec(stderr)?.slice(0, 1) ?? []),
    ...leftovers.map((command) => `still running after the step: ${command.slice(0, 120)}`),
  ];
  if (lost.length > 0) return { kind: 'lost-work', detail: lost.join('; ') };

  if (!result) return { kind: 'failed', detail: `it ended without a result (exit code ${code})` };
  if (result.subtype === 'error_max_turns' || result.subtype === 'error_max_budget_usd') {
    return { kind: 'step-limit', detail: result.subtype };
  }
  if (result.is_error || code !== 0) {
    const api = result.api_error_status != null || result.terminal_reason === 'api_error';
    const detail = `${result.subtype}, exit code ${code}: ${said.slice(0, 300)}`;
    return { kind: api ? 'api-error' : 'failed', detail };
  }
  // The ticket's limits count on it.
  if (!result.modelUsage) return { kind: 'failed', detail: 'the result has no token numbers' };
  return { kind: 'ok', detail: '' };
}

/**
 * Processes that carry this run's id. Linux only: the driver runs in the agent's sandbox.
 * @param {string} runId
 * @returns {{ pid: number, command: string }[]}
 */
export function processesOf(runId) {
  if (process.platform !== 'linux') return [];
  const mark = `${RUN_ID_VARIABLE}=${runId}`;
  return readdirSync('/proc')
    .filter((name) => /^\d+$/.test(name) && Number(name) !== process.pid)
    .flatMap((name) => {
      try {
        // A zombie has an empty environment, so it does not count.
        if (!readFileSync(`/proc/${name}/environ`, 'utf8').split('\0').includes(mark)) return [];
        const command = readFileSync(`/proc/${name}/cmdline`, 'utf8').replaceAll('\0', ' ').trim();
        return [{ pid: Number(name), command }];
      } catch {
        return []; // it ended in the meantime, or belongs to somebody else
      }
    });
}

/** How long a process may take to end by itself. */
const GRACE_MS = 10_000;
/** @type {NodeJS.Signals[]} */
const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];

/** @param {number} pid @param {NodeJS.Signals} signal */
function signalQuietly(pid, signal) {
  try {
    process.kill(pid, signal);
  } catch {
    // It has ended already.
  }
}

/**
 * Stops what a run left behind and reports it. A process that is just ending gets a moment first.
 * @param {string} runId
 * @param {number} [graceMs]
 */
export async function stopLeftovers(runId, graceMs = GRACE_MS) {
  const deadline = Date.now() + graceMs;
  while (processesOf(runId).length > 0 && Date.now() < deadline) await delay(100);
  const found = processesOf(runId);
  for (const { pid } of found) signalQuietly(pid, 'SIGTERM');
  const killAt = Date.now() + graceMs;
  while (processesOf(runId).length > 0 && Date.now() < killAt) await delay(100);
  for (const { pid } of processesOf(runId)) signalQuietly(pid, 'SIGKILL');
  return found.map(({ command }) => command).filter((command) => !HARMLESS_LEFTOVER.test(command));
}

/**
 * @param {object} input
 * @param {string[]} input.command the program and its first arguments (`['claude']`)
 * @param {string[]} input.args
 * @param {string} input.cwd
 * @param {NodeJS.ProcessEnv} input.env
 * @param {string} input.runId
 * @param {number} input.minutes
 * @param {number} input.outputLeft
 * @param {number} input.cachedLeft
 * @param {boolean} [input.guarded]
 * @param {string} [input.logFile]
 * @param {(event: any, usage: Outcome['usage']) => void} [input.onEvent]
 * @param {number} [input.graceMs]
 * @returns {Promise<Outcome & { tools: string[] }>}
 */
export async function runClaude(input) {
  const { command, args, cwd, env, runId, minutes, logFile, onEvent, graceMs = GRACE_MS } = input;
  const started = Date.now();
  const monitor = createMonitor(input);
  /** @type {{ kind: string, detail: string } | null} */
  let stopped = null;
  let stderr = '';

  const [program = '', ...first] = command;
  const child = spawn(program, [...first, ...args], {
    cwd,
    env: stepEnvironment(env, runId),
    detached: true, // a process group of its own, so that the driver can stop all of it
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const log = logFile ? createWriteStream(logFile, { mode: 0o600 }) : null;

  /** @type {NodeJS.Timeout | undefined} */
  let killTimer;
  /** @param {{ kind: string, detail: string }} reason */
  const stop = (reason) => {
    if (stopped) return;
    stopped = reason;
    if (child.pid === undefined) return;
    const group = -child.pid;
    signalQuietly(group, 'SIGTERM');
    killTimer = setTimeout(() => signalQuietly(group, 'SIGKILL'), graceMs);
  };
  const timer = setTimeout(
    () => stop({ kind: 'step-limit', detail: `it ran longer than ${minutes} minutes` }),
    minutes * 60_000,
  );
  // Ctrl+C or a closed terminal reaches only the driver, because the step has its own group. The
  // handlers stay until the cleanup is done, so a second Ctrl+C does not leave the step behind.
  /** @param {NodeJS.Signals} signal */
  const onSignal = (signal) => {
    stop({ kind: 'interrupted', detail: `the driver got ${signal}` });
  };
  for (const signal of SIGNALS) process.on(signal, onSignal);

  child.stderr.setEncoding('utf8').on('data', (/** @type {string} */ chunk) => {
    stderr = (stderr + chunk).slice(-20_000);
    if (settingsMessage(stderr)) stop({ kind: 'unsafe', detail: 'a settings file did not load' });
  });
  createInterface({ input: child.stdout }).on('line', (line) => {
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      return; // a line of something else; without a result event the run counts as failed
    }
    if (event.type !== 'stream_event') log?.write(`${line}\n`);
    const reason = monitor.onEvent(event);
    if (reason) stop(reason);
    onEvent?.(event, monitor.usage);
  });

  // Listen now: the stream may be closed before the process has ended.
  const outputEnd = new Promise((resolve) => child.stdout.once('close', resolve));
  /** @type {number | null} */
  const code = await new Promise((resolve) => {
    child.on('error', (error) => {
      stderr += `\n${error.message}`;
      resolve(null);
    });
    // `exit`, not `close`: a process that the step left behind can hold the pipes open for ever.
    child.on('exit', (status) => resolve(status));
  });
  clearTimeout(timer);
  clearTimeout(killTimer);
  await Promise.race([outputEnd, delay(1000)]);
  const leftovers = await stopLeftovers(runId, graceMs);
  child.stdout.destroy();
  child.stderr.destroy();
  for (const signal of SIGNALS) process.off(signal, onSignal);
  if (log) {
    const last = JSON.stringify({ type: 'driver', code, stderr, stopped, leftovers });
    await new Promise((resolve) => log.end(`${last}\n`, () => resolve(null))); // whoever reads it needs all of it
  }

  const { result, model, turns, resetsAt, tools } = monitor.state;
  return {
    ...judge({ monitor, stopped, code, stderr, leftovers }),
    text: result?.result ?? '',
    structured: result?.structured_output,
    usage: monitor.usage,
    turns: result?.num_turns ?? turns,
    ms: Date.now() - started,
    model,
    resetsAt: resetsAt === null ? null : new Date(resetsAt * 1000),
    tools,
  };
}
