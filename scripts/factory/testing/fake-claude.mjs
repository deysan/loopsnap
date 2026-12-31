// A stand-in for `claude` in the tests of the ticket driver. It prints the events of a real run
// (Claude Code 2.1.358) and can do the work of each step in a git repository, or misbehave.
//
// Its first argument is a folder with `queue.json`, a list of behaviours. Each run takes the first one:
//   { "do": "<behaviour>", "step": "<only for this step>", ... }; without one it works as it should.
//   "sh": a shell command that it runs at the end of its work.
import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const [dir = '.', ...args] = process.argv.slice(2);
const prompt = args[args.indexOf('-p') + 1] ?? '';

const SETTINGS = 'These settings did not load, so nothing in them is in effect:\n  /x: Malformed\n';

if (prompt === '/usage') {
  if (existsSync(join(dir, 'broken-settings'))) process.stderr.write(SETTINGS);
  process.stdout.write('usage\n');
  process.exit(0);
}

const step = /, step "([\w-]+)"/.exec(prompt)?.[1] ?? 'review';
const id = /T-\w+\.\d+/.exec(prompt)?.[0] ?? '';

const queuePath = join(dir, 'queue.json');
/** @type {import('./driver.mjs').Behaviour[]} */
const queue = existsSync(queuePath) ? JSON.parse(readFileSync(queuePath, 'utf8')) : [];
const index = queue.findIndex((b) => !b.step || b.step === step);
/** @type {import('./driver.mjs').Behaviour} */
const behaviour = (index === -1 ? undefined : queue.splice(index, 1)[0]) ?? { do: 'work' };
writeFileSync(queuePath, JSON.stringify(queue));
// Last: a test may stop this process as soon as it sees the call, and the queue must be whole by then.
appendFileSync(join(dir, 'calls.jsonl'), `${JSON.stringify({ step, args, prompt })}\n`);

/** @param {object} event */
const emit = (event) => process.stdout.write(`${JSON.stringify(event)}\n`);
/** @param {string} subtype @param {object} more */
const system = (subtype, more) => emit({ type: 'system', subtype, ...more });

/** One Bash call as the stream shows it. */
function bash(hooked = true) {
  const tool = { type: 'tool_use', id: 'call-1', name: 'Bash', input: {} };
  emit({ type: 'assistant', message: { content: [tool] } });
  const hook = { hook_event: 'PreToolUse', hook_name: 'PreToolUse:Bash' };
  if (hooked) system('hook_response', { ...hook, exit_code: 0, outcome: 'success' });
  const result = { type: 'tool_result', tool_use_id: 'call-1', is_error: false };
  emit({ type: 'user', message: { content: [result] } });
}

/** @param {object} [more] */
function result(more = {}) {
  const usage = { inputTokens: 1, cacheReadInputTokens: 900, cacheCreationInputTokens: 99 };
  emit({
    type: 'result',
    subtype: 'success',
    is_error: false,
    num_turns: 2,
    result: 'done',
    total_cost_usd: 0.5,
    modelUsage: { 'claude-test': { ...usage, outputTokens: 100 } },
    ...more,
  });
}

/** @param {string[]} a */
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: 'pipe' });

/** Does what a good step does. */
function work() {
  const path = `docs/tickets/${id}.md`;
  let ticket = readFileSync(path, 'utf8');
  /** @param {string} status */
  const status = (status) => {
    ticket = ticket.replace(/^Status:.*$/m, `Status: ${status}`);
  };
  const note = /^Learning note: (.*)$/m.exec(ticket)?.[1] ?? '';
  const files = [path];
  /** @param {string} file @param {string} text */
  const write = (file, text) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
    files.push(file);
  };
  /** @param {string} text */
  const add = (text) => {
    ticket = ticket.replace('## Metrics', () => `${text}\n\n## Metrics`);
  };

  if (behaviour.blocked) {
    status('BLOCKED: needs a secret');
    if (behaviour.code) write('scripts/factory/dashboard.mjs', `// blocked ${Date.now()}\n`);
  } else if (step === 'analyze') {
    ticket = ticket.replace('## Course findings', '## Course findings\nA lesson.');
    status('analyzing');
    write(note, 'draft');
  } else if (step === 'plan') {
    const plan = '**Goal**: x\n\n### Tasks\n- [ ] one\n\n### Acceptance criteria\n1. x';
    ticket = ticket.replace('## Plan', () => `## Plan\n${plan}`);
    status('planned');
    write(note, 'draft');
  } else if (step === 'implement' || step === 'fix-ci') {
    ticket = ticket.replace('- [ ] one', '- [x] one');
    if (step === 'implement') status('verifying');
    const file = behaviour.file ?? 'scripts/factory/dashboard.mjs';
    write(file, `${existsSync(file) ? readFileSync(file, 'utf8') : ''}// ${step}\n`);
  } else if (step === 'polish') {
    if (!behaviour.noAnswers) add('### Answers to round 1\n1. Fixed.');
    if (behaviour.status) status(behaviour.status);
    if (!behaviour.noCode) {
      const file = 'scripts/factory/dashboard.mjs';
      write(file, `${readFileSync(file, 'utf8')}// polish\n`);
    }
  } else if (step === 'verify') {
    const verdict = behaviour.verdict ?? 'PASS';
    const round = /\(round (\d+)\)/.exec(prompt)?.[1];
    add(`## Verification (round ${round})\nAll run.\n\nVerdict: **${verdict}**`);
    status(verdict === 'PASS' ? 'in-review' : 'in-progress');
  } else if (step === 'ship') {
    status('shipped');
    write(note, 'final');
    const board = readFileSync('docs/progress.md', 'utf8');
    write('docs/progress.md', board.replace(new RegExp(`(\\| ${id} .*)todo`), '$1shipped'));
    const metrics = readFileSync('docs/agent-metrics.md', 'utf8');
    if (!metrics.includes(`| ${id} |`)) write('docs/agent-metrics.md', `${metrics}| ${id} | x |\n`);
    writeFileSync(join(dir, 'pr.json'), JSON.stringify({ number: 7, state: 'OPEN' }));
  }
  writeFileSync(path, ticket);
  git('add', '--', ...files);
  // A repeated step may find its work done.
  git('commit', '-q', '--allow-empty', '-m', step);
  git('push', '-q', '-u', 'origin', 'HEAD');
}

const REVIEW = {
  verdict: 'APPROVE',
  summary: 'ok',
  highRisk: false,
  highRiskReason: 'no',
  findings: [],
};

const init = {
  model: 'claude-test',
  apiKeySource: behaviour.apiKeySource ?? 'none',
  tools: ['Bash'],
};
system('init', init);
const used = { output_tokens: behaviour.output ?? 10, input_tokens: 1, cache_read_input_tokens: 9 };
emit({ type: 'stream_event', event: { type: 'message_delta', usage: used } });

/** Never ends by itself. */
const hang = () => setInterval(() => {}, 1000);
const task = { task_id: 'b1', task_type: 'local_bash' };

switch (behaviour.do) {
  case 'work':
    bash();
    if (step === 'review') result({ structured_output: { ...REVIEW, ...behaviour.review } });
    else {
      work();
      if (behaviour.sh) execFileSync('bash', ['-c', behaviour.sh], { stdio: 'pipe' });
      result();
    }
    break;
  case 'say-done':
    bash();
    result(behaviour.noUsage ? { modelUsage: undefined } : {});
    break;
  case 'hang':
    hang();
    break;
  case 'ignore-sigterm':
    process.on('SIGTERM', () => {});
    hang();
    break;
  case 'crash':
    process.stderr.write('boom\n');
    process.exitCode = 1;
    break;
  case 'max-turns':
    result({ subtype: 'error_max_turns', is_error: true, errors: [] });
    process.exitCode = 1;
    break;
  case 'usage-limit': {
    const info = { status: 'rejected', resetsAt: 1_800_000_000, isUsingOverage: false };
    emit({ type: 'rate_limit_event', rate_limit_info: info });
    const text = "You've hit your session limit · resets 3:45pm";
    result({ is_error: true, api_error_status: 429, result: text });
    process.exitCode = 1;
    break;
  }
  case 'credits': {
    const info = { status: 'allowed', isUsingOverage: true };
    emit({ type: 'rate_limit_event', rate_limit_info: info });
    hang();
    break;
  }
  case 'api-error':
    result({ is_error: true, api_error_status: 529, result: 'API Error: 529 Overloaded' });
    process.exitCode = 1;
    break;
  case 'settings-message':
    process.stderr.write(SETTINGS);
    hang();
    break;
  case 'no-hook':
    bash(false);
    hang();
    break;
  // Everything looks finished, but background work was lost. The step's work is there as well.
  case 'task-running':
    system('task_started', { ...task, is_backgrounded: true });
    if (behaviour.work) work();
    result();
    break;
  case 'task-stopped':
    system('task_started', { ...task, is_backgrounded: true });
    system('task_updated', { ...task, patch: { status: 'killed' } });
    result();
    break;
  case 'task-moved':
    system('task_started', { ...task, is_backgrounded: false });
    system('task_updated', { ...task, patch: { is_backgrounded: true } });
    result();
    break;
  case 'task-completed':
    system('task_started', { ...task, is_backgrounded: true });
    system('task_updated', { ...task, patch: { status: 'completed' } });
    system('task_notification', { ...task, status: 'completed' });
    result();
    break;
  case 'lost-message':
    result();
    process.stderr.write('Background tasks still running after 600s: npm test\n');
    break;
  case 'leftover':
    // Like `nohup … &` in a shell command: a session of its own, holding this process's output.
    spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
      detached: true,
      stdio: ['ignore', 'inherit', 'inherit'],
    }).unref();
    result();
    break;
  default:
    throw new Error(`unknown behaviour ${behaviour.do}`);
}
