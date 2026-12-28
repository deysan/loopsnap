import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import {
  claudeArgs,
  paidVariables,
  processesOf,
  REVIEW_TOOLS,
  runClaude,
  settingsMessage,
  stepEnvironment,
} from './claude.mjs';

const FAKE = join(import.meta.dirname, 'testing/fake-claude.mjs');

describe('claudeArgs', () => {
  const input = { prompt: 'x', model: 'm', turns: 3, budgetUsd: 2 };
  /** @param {string[]} args @param {string} flag */
  const valueOf = (args, flag) => args[args.indexOf(flag) + 1] ?? '';

  it('gives the review only tools that read, and denies the rest', () => {
    const args = claudeArgs({ ...input, mode: 'review' });
    expect(valueOf(args, '--tools')).toBe('Read,Grep,Glob');
    expect(REVIEW_TOOLS).toBe('Read,Grep,Glob');
    expect(valueOf(args, '--permission-mode')).toBe('dontAsk');
  });

  it('gives a working step no tool that runs unseen, starts agents or asks somebody', () => {
    const tools = valueOf(claudeArgs({ ...input, mode: 'work' }), '--tools').split(',');
    for (const tool of ['Monitor', 'Agent', 'AskUserQuestion', 'default']) {
      expect(tools).not.toContain(tool);
    }
  });

  it.each(/** @type {const} */ (['work', 'review']))(
    'keeps hooks on and denies merging and posting (%s)',
    (mode) => {
      const args = claudeArgs({ ...input, mode });
      const settings = JSON.parse(valueOf(args, '--settings'));
      expect(settings.disableAllHooks).toBe(false);
      expect(settings.permissions.deny).toEqual([
        'Bash(node *merge-pr.mjs*)',
        'Bash(node *slack.mjs*)',
      ]);
      expect(valueOf(args, '--setting-sources')).toBe('user,project');
      expect(args).toContain('--strict-mcp-config');
      expect(args).not.toContain('--bare');
    },
  );
});

describe('the environment of a step', () => {
  it('has no background work, time for the e2e run, and nothing of an outer session', () => {
    const outer = {
      PATH: '/bin',
      CLAUDECODE: '1',
      CLAUDE_CODE_SESSION_ID: 'x',
      CLAUDE_EFFORT: 'low',
    };
    const env = stepEnvironment({ ...outer, BASH_MAX_TIMEOUT_MS: '1' }, 'run-1');
    expect(env).toMatchObject({
      PATH: '/bin',
      LOOPSNAP_FACTORY_RUN: 'run-1',
      CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: '1',
    });
    expect(Number(env.BASH_DEFAULT_TIMEOUT_MS)).toBeGreaterThan(10 * 60_000);
    expect(Number(env.BASH_MAX_TIMEOUT_MS)).toBeGreaterThan(10 * 60_000);
    for (const name of ['CLAUDECODE', 'CLAUDE_CODE_SESSION_ID', 'CLAUDE_EFFORT']) {
      expect(env).not.toHaveProperty(name);
    }
  });

  it('names variables that would make somebody else pay', () => {
    const env = { ANTHROPIC_API_KEY: 'k', ANTHROPIC_AUTH_TOKEN: '', CLAUDE_CODE_USE_BEDROCK: '1' };
    expect(paidVariables({ ...env, HOME: '/x' })).toEqual([
      'ANTHROPIC_API_KEY',
      'CLAUDE_CODE_USE_BEDROCK',
    ]);
  });
});

describe('settingsMessage', () => {
  it.each([
    'These settings did not load, so nothing in them is in effect, including hooks',
    'These settings entries were skipped; the rest of each source is in effect:',
  ])('finds: %s', (text) => {
    expect(settingsMessage(`Ignoring 1 entry\n${text}\n  /x/settings.json`)).toContain(text);
  });

  it('ignores other lines', () => {
    expect(settingsMessage('Ignoring 1 permissions.additionalDirectories entry')).toBeNull();
  });
});

// Each run has a folder of its own, so the cases can run at the same time.
describe.concurrent('runClaude', () => {
  const root = mkdtempSync(join(tmpdir(), 'factory-claude-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  /**
   * @param {import('./testing/driver.mjs').Behaviour} behaviour
   * @param {Partial<Parameters<typeof runClaude>[0]>} [more]
   */
  const start = (behaviour, more = {}) => {
    const dir = mkdtempSync(join(root, 'run-'));
    writeFileSync(join(dir, 'queue.json'), JSON.stringify([behaviour]));
    return runClaude({
      command: [process.execPath, FAKE, dir],
      args: ['-p', 'Ticket T-1.1, step "x"'],
      cwd: dir,
      env: process.env,
      runId: randomUUID(),
      minutes: 1,
      outputLeft: 1000,
      cachedLeft: 100_000,
      graceMs: 300,
      logFile: join(dir, 'log.jsonl'),
      ...more,
    });
  };

  it('reports a good run with the final numbers', async () => {
    const logFile = join(root, 'log.jsonl');
    const outcome = await start({ do: 'say-done' }, { logFile });
    expect(outcome).toMatchObject({
      kind: 'ok',
      text: 'done',
      model: 'claude-test',
      turns: 2,
      usage: { output: 100, cached: 1000, cost: 0.5 },
    });
    expect(readFileSync(logFile, 'utf8')).toContain('"type":"result"');
  });

  it.each([
    [{ do: 'crash' }, 'failed', 'without a result'],
    [{ do: 'say-done', noUsage: true }, 'failed', 'no token numbers'],
    [{ do: 'max-turns' }, 'step-limit', 'error_max_turns'],
    [{ do: 'api-error' }, 'api-error', '529'],
    [{ do: 'usage-limit' }, 'usage-limit', 'session limit'],
    [{ do: 'credits' }, 'unsafe', 'usage credits'],
    [{ do: 'say-done', apiKeySource: 'user' }, 'unsafe', 'API key'],
    [{ do: 'settings-message' }, 'unsafe', 'did not load'],
    [{ do: 'no-hook' }, 'unsafe', 'without the guard hook'],
    [{ do: 'say-done', output: 5000 }, 'ticket-limit', '5000 output'],
  ])('%j ends as %s', async (behaviour, kind, detail) => {
    const outcome = await start(behaviour);
    expect(outcome.kind).toBe(kind);
    expect(outcome.detail).toContain(detail);
  });

  it('says when a usage limit ends', async () => {
    const { resetsAt } = await start({ do: 'usage-limit' });
    expect(resetsAt).toEqual(new Date(1_800_000_000_000));
  });

  it.each(['hang', 'ignore-sigterm'])('stops a step that takes too long (%s)', async (name) => {
    const outcome = await start({ do: name }, { minutes: 0.01 });
    expect(outcome.kind).toBe('step-limit');
    expect(outcome.ms).toBeLessThan(10_000);
  });

  it('reports a program that does not exist', async () => {
    const outcome = await start({ do: 'work' }, { command: [join(root, 'missing')] });
    expect(outcome.kind).toBe('failed');
  });

  // Claude says "success" in every one of these.
  describe('a step with lost background work does not count', () => {
    it.each([
      ['task-running', 'b1 is running'],
      ['task-stopped', 'b1 is killed'],
      ['task-moved', 'b1 is running'],
      ['lost-message', 'Background tasks still running'],
    ])('%s', async (name, detail) => {
      const outcome = await start({ do: name });
      expect(outcome.kind).toBe('lost-work');
      expect(outcome.detail).toContain(detail);
    });

    it.runIf(process.platform === 'linux')('a process that outlives it is stopped', async () => {
      const runId = randomUUID();
      const outcome = await start({ do: 'leftover' }, { runId });
      expect(outcome.kind).toBe('lost-work');
      expect(outcome.detail).toContain('still running after the step');
      expect(processesOf(runId)).toEqual([]);
    });

    it('background work that ended by itself is not lost', async () => {
      expect((await start({ do: 'task-completed' })).kind).toBe('ok');
    });
  });

  it('touches no process of another run', async () => {
    const other = start({ do: 'hang' }, { minutes: 0.05 });
    await start({ do: 'say-done' });
    // The other run ends by its own limit, not by the cleanup of this one.
    expect((await other).kind).toBe('step-limit');
  });
});
