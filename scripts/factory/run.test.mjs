import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, it } from 'vitest';

import { git, setup } from './testing/driver.mjs';
import { field, readLog, rounds } from './ticket.mjs';

// The driver refuses to start outside Linux, and its cleanup needs /proc.
describe
  .runIf(process.platform === 'linux')
  .concurrent('run: the steps', { timeout: 60_000 }, () => {
    it('takes a ticket from todo to waiting-for-human-merge, and a second run changes nothing', async ({
      expect,
    }) => {
      const t = setup([], { ci: ['running'] });
      const main = t.main();
      expect(await t.go('T-F.3')).toBe(10);
      expect(t.steps()).toEqual(['plan', 'implement', 'verify', 'review', 'ship']);
      expect(field(t.ticket(), 'Status')).toBe('shipped');
      expect(readLog(t.ticket()).map(({ step, result }) => `${step} ${result}`)).toEqual([
        'plan done',
        'implement done',
        'verify PASS',
        'review APPROVE',
        'ship done',
      ]);
      expect(t.ticket()).toMatch(/^- Second review.*: not needed$/m);
      expect(t.posts).toHaveLength(1);
      expect(t.posts[0]).toMatch(/^:eyes: T-F\.3 waits for your merge: A title\n/);

      const head = t.head();
      expect(await t.go('T-F.3')).toBe(10);
      expect(t.steps()).toHaveLength(5);
      expect(t.head()).toBe(head);
      expect(git(t.root, 'status', '--porcelain')).toBe('');
      expect(t.posts).toHaveLength(1);
      // The driver never merges.
      expect(t.main()).toBe(main);
    });

    it('analyzes the lessons of a course ticket first', async ({ expect }) => {
      const t = setup([{ do: 'work', step: 'implement', file: 'apps/x.ts' }]);
      expect(await t.go('T-9.1')).toBe(10);
      expect(t.steps().slice(0, 3)).toEqual(['analyze', 'plan', 'implement']);
      expect(git(t.root, 'branch', '--show-current').trim()).toBe('feat/T-9.1-comments');
    });

    it('gives the reviewer the diff, the commits and the verification, and no Bash', async ({
      expect,
    }) => {
      const t = setup();
      await t.go('T-F.3');
      const { args = [], prompt } = t.calls().find(({ step }) => step === 'review') ?? {};
      expect(args[args.indexOf('--tools') + 1]).toBe('Read,Grep,Glob');
      const dir = join(t.root, '.factory/T-F.3/review-1');
      expect(readFileSync(join(dir, 'changes.diff'), 'utf8')).toContain('+// implement');
      expect(readFileSync(join(dir, 'commits.txt'), 'utf8')).toMatch(
        /implement\n[^]*dashboard\.mjs/,
      );
      expect(readFileSync(join(dir, 'verification.md'), 'utf8')).toContain('Verdict: **PASS**');
      expect(readdirSync(dir)).toHaveLength(3);
      expect(prompt).toContain('.factory/T-F.3/review-1/changes.diff');
    });

    it('goes back to implement after findings, then verifies and reviews again', async ({
      expect,
    }) => {
      const finding = { severity: 'major', place: 'a:1', finding: 'x', fix: 'y' };
      const review = { verdict: 'CHANGES REQUESTED', findings: [finding] };
      const t = setup([{ do: 'work', step: 'review', review }]);
      expect(await t.go('T-F.3')).toBe(10);
      const again = ['implement', 'verify', 'review'];
      expect(t.steps()).toEqual(['plan', ...again, ...again, 'ship']);
      expect(rounds(t.ticket(), 'Review')).toHaveLength(2);
    });

    it('blocks the ticket after three failed verifications', async ({ expect }) => {
      const fail = { do: 'work', step: 'verify', verdict: 'FAIL' };
      const t = setup([fail, fail, fail]);
      expect(await t.go('T-F.3')).toBe(11);
      expect(field(t.ticket(), 'Status')).toBe('BLOCKED: verification failed 3 times');
      expect(t.ticket('docs/progress.md')).toContain('| BLOCKED: verification failed 3 times |');
      expect(git(t.root, 'status', '--porcelain')).toBe('');
    });

    it('repairs a red CI, and then verifies and reviews the new code', async ({ expect }) => {
      const t = setup([], { ci: ['failure'] });
      expect(await t.go('T-F.3')).toBe(10);
      expect(t.steps().slice(4)).toEqual(['ship', 'fix-ci', 'verify', 'review', 'ship']);
      expect(t.calls().find(({ step }) => step === 'fix-ci')?.prompt).toContain(
        '"checks" ended with',
      );
    });

    it('stops when CI stays red', async ({ expect }) => {
      const t = setup([], { ci: ['failure', 'failure', 'failure'] });
      expect(await t.go('T-F.3')).toBe(21);
      expect(t.steps().filter((step) => step === 'fix-ci')).toHaveLength(2);
    });

    /** @type {[name: string, bad: import('./testing/driver.mjs').Behaviour, reason: string][]} */
    const NOT_FINISHED = [
      ['a false "done"', { do: 'say-done' }, 'the status is not "verifying"'],
      ['lost background work', { do: 'task-running', work: true }, 'background task b1 is running'],
      ['a crash', { do: 'crash' }, 'without a result'],
    ];
    it.for(NOT_FINISHED)(
      '%s does not finish a step; the retry learns why',
      async ([, bad, reason], { expect }) => {
        const t = setup([{ ...bad, step: 'implement' }]);
        expect(await t.go('T-F.3')).toBe(10);
        // Not `verify` next, even if the lost step had already written "verifying".
        expect(t.steps().slice(0, 4)).toEqual(['plan', 'implement', 'implement', 'verify']);
        expect(t.calls()[2]?.prompt).toContain(reason);
        const results = readLog(t.ticket()).map(({ step, result }) => `${step} ${result}`);
        expect(results.slice(1, 3)).toEqual(['implement failed', 'implement done']);
      },
    );

    it('gives up after two retries, says so once, and goes on with --retry', async ({ expect }) => {
      const bad = { do: 'say-done', step: 'plan' };
      const t = setup([bad, bad, bad]);
      expect(await t.go('T-F.3')).toBe(16);
      expect(t.steps()).toEqual(['plan', 'plan', 'plan']);
      expect(await t.go('T-F.3')).toBe(16);
      expect(t.steps()).toHaveLength(3);
      expect(t.posts).toHaveLength(1);
      expect(await t.go('T-F.3', '--retry')).toBe(10);
    });

    it('a usage limit costs no retry, and the same command goes on', async ({ expect }) => {
      const limit = { do: 'usage-limit', step: 'plan' };
      const t = setup([limit, limit, limit, limit]);
      for (let i = 0; i < 4; i += 1) expect(await t.go('T-F.3')).toBe(15);
      expect(t.lines.at(-1)).toContain('resets at 2027-01-15T08:00:00.000Z');
      expect(await t.go('T-F.3')).toBe(10);
    });

    it('waits before it repeats a step after an API error', async ({ expect }) => {
      const t = setup([{ do: 'api-error', step: 'plan' }]);
      expect(await t.go('T-F.3')).toBe(10);
      expect(t.sleeps).toContain(300_000);
    });

    it('stops when a step writes BLOCKED', async ({ expect }) => {
      const t = setup([{ do: 'work', step: 'implement', blocked: true }]);
      expect(await t.go('T-F.3')).toBe(11);
      expect(t.posts[0]).toMatch(/^:no_entry: T-F\.3 BLOCKED: needs a secret\n/);
      expect(await t.go('T-F.3')).toBe(11);
      expect(t.steps()).toEqual(['plan', 'implement']);
      expect(t.posts).toHaveLength(1);
    });

    it.for(['scripts/factory/run.mjs', 'scripts/hooks/guard.mjs', 'CLAUDE.md', '.claude/x.md'])(
      'stops when a step changes %s',
      async (file, { expect }) => {
        const t = setup([{ do: 'work', step: 'implement', file }]);
        expect(await t.go('T-F.3')).toBe(19);
        expect(t.lines.at(-1)).toContain(file);
        expect(await t.go('T-F.3', '--retry')).toBe(19);
        expect(t.steps()).toEqual(['plan', 'implement']);
      },
    );
  });
