import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, it } from 'vitest';

import { git, setup, TICKET } from './testing/driver.mjs';
import { readLog, setField } from './ticket.mjs';

// The driver refuses to start outside Linux, and its cleanup needs /proc.
describe
  .runIf(process.platform === 'linux')
  .concurrent('run: after a stop', { timeout: 60_000 }, () => {
    it('survives one failed call, and says so when GitHub stays away', async ({ expect }) => {
      let failures = 1;
      /** @param {string} file */
      const down = (file) => file === 'gh' && failures-- > 0;
      const t = setup([], { down });
      expect(await t.go('T-F.3')).toBe(10);
      failures = 3;
      expect(await t.go('T-F.3')).toBe(23);
      expect(t.posts.at(-1)).toContain('BLOCKED: HTTP 502');
      expect(await t.go('T-F.3')).toBe(10);
      expect(t.steps()).toHaveLength(5);
    });

    it('does not repeat a step whose last push failed', async ({ expect }) => {
      let fixed = false;
      // The driver's own push after the plan: the table is committed by then.
      /** @param {string} file @param {string[]} args @returns {boolean} */
      const down = (file, args) =>
        file === 'git' && args[0] === 'push' && !fixed && readLog(t.ticket()).length === 1;
      const t = setup([], { down });
      expect(await t.go('T-F.3')).toBe(23);
      fixed = true;
      expect(await t.go('T-F.3')).toBe(10);
      expect(t.steps()).toEqual(['plan', 'implement', 'verify', 'review', 'ship']);
    });

    it('after a driver that died: stops its step, and does not believe its status', async ({
      expect,
    }) => {
      const t = setup([{ do: 'usage-limit', step: 'implement' }]);
      expect(await t.go('T-F.3')).toBe(15);
      const statePath = join(t.root, '.factory/T-F.3/state.json');
      const state = JSON.parse(readFileSync(statePath, 'utf8'));
      const running = {
        step: 'implement',
        runId: `dead-${t.dir}`,
        output: 7,
        cached: 8,
        ms: 60_000,
      };
      writeFileSync(statePath, JSON.stringify({ ...state, attempts: [], running }));
      writeFileSync(join(t.root, TICKET), setField(t.ticket(), 'Status', 'verifying'));
      git(t.root, 'commit', '-qam', 'not checked');
      const env = { ...process.env, LOOPSNAP_FACTORY_RUN: running.runId };
      const step = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { env });
      const ended = new Promise((done) => step.once('exit', (_, signal) => done(signal)));

      // What it left uncommitted could be the human's.
      writeFileSync(join(t.root, 'scripts/factory/dashboard.mjs'), 'half\n');
      expect(await t.go('T-F.3')).toBe(22);
      expect(await ended).toBe('SIGTERM');
      expect(t.lines.at(-1)).toContain('--retry');
      expect(await t.go('T-F.3', '--retry')).toBe(10);
      expect(t.steps()).toEqual(['plan', 'implement', 'implement', 'verify', 'review', 'ship']);
      expect(readLog(t.ticket())[1]).toMatchObject({ step: 'implement', output: 7, minutes: 1 });
    });

    it('takes files of the last attempt, but not files that came later', async ({ expect }) => {
      const sh = 'echo half > notes.txt';
      const limit = { do: 'usage-limit', step: 'implement' };
      const t = setup([{ do: 'work', step: 'implement', sh }, limit]);
      expect(await t.go('T-F.3')).toBe(15);
      writeFileSync(join(t.root, 'mine.txt'), 'mine\n');
      expect(await t.go('T-F.3')).toBe(22);
      expect(t.lines.at(-1)).toContain('mine.txt');
      expect(t.lines.at(-1)).not.toContain('notes.txt');
      rmSync(join(t.root, 'mine.txt'));
      writeFileSync(join(t.root, 'notes.txt'), 'the human went on\n');
      expect(await t.go('T-F.3')).toBe(22);
      expect(t.steps()).toEqual(['plan', 'implement', 'implement']);
    });

    /**
     * A commit of the human from another clone.
     * @param {import('./testing/driver.mjs').Driver} t
     * @param {(other: string) => void} change
     */
    const pushFromElsewhere = (t, change) => {
      const other = join(t.dir, 'other');
      const branch = git(t.root, 'branch', '--show-current').trim();
      git(t.dir, 'clone', '-q', '--branch', branch, 'origin.git', 'other');
      change(other);
      git(other, 'add', '.');
      git(other, 'commit', '-q', '-m', 'by the human');
      git(other, 'push', '-q');
    };

    it('takes over what the human pushed to the branch, and leaves a finished PR alone', async ({
      expect,
    }) => {
      const t = setup();
      expect(await t.go('T-F.3')).toBe(10);
      git(t.root, 'switch', '-q', 'main');
      git(t.root, 'commit', '-q', '--allow-empty', '-m', 'main moves');
      git(t.root, 'push', '-q', 'origin', 'main');
      git(t.root, 'switch', '-q', '-');
      const head = t.head();
      expect(await t.go('T-F.3')).toBe(10);
      expect(t.head()).toBe(head);

      pushFromElsewhere(t, (other) => writeFileSync(join(other, 'docs/more.md'), 'x\n'));
      expect(await t.go('T-F.3')).toBe(10);
      expect(existsSync(join(t.root, 'docs/more.md'))).toBe(true);
      expect(t.steps()).toHaveLength(5);
    });

    it('goes on after the human pushed the second review', async ({ expect }) => {
      const review = { highRisk: true, highRiskReason: 'uploads' };
      const t = setup([{ do: 'work', step: 'review', review }]);
      expect(await t.go('T-F.3')).toBe(14);
      pushFromElsewhere(t, (other) => {
        const path = join(other, TICKET);
        const text = readFileSync(path, 'utf8');
        writeFileSync(path, text.replace(/^(- Second review.*?:).*$/m, '$1 ran (x)'));
      });
      expect(await t.go('T-F.3')).toBe(10);
    });

    it('stops when somebody adds a file between two attempts', async ({ expect }) => {
      const t = setup([{ do: 'api-error', step: 'implement' }]);
      t.deps.sleep = async () => writeFileSync(join(t.root, 'mine.txt'), 'mine\n');
      expect(await t.go('T-F.3')).toBe(22);
      expect(t.steps()).toEqual(['plan', 'implement']);
      expect(t.posts.at(-1)).toContain('mine.txt');
    });

    it('--retry accepts what the human changed in the ticket while a step was open', async ({
      expect,
    }) => {
      const t = setup([{ do: 'usage-limit', step: 'implement' }]);
      expect(await t.go('T-F.3')).toBe(15);
      const text = t.ticket().replace(/^(- Second review.*?:).*$/m, '$1 ran (x)');
      writeFileSync(join(t.root, TICKET), text);
      git(t.root, 'commit', '-qam', 'by the human');
      expect(await t.go('T-F.3', '--retry')).toBe(10);
      expect(t.steps()).toEqual(['plan', 'implement', 'implement', 'verify', 'review', 'ship']);
    });

    it.for(['before', 'after'])(
      'does not repeat a finished step when the driver died just %s its commit',
      async (when, { expect }) => {
        const t = setup([{ do: 'crash', step: 'plan' }]);
        const statePath = join(t.root, '.factory/T-F.3/state.json');
        const { commit } = t.deps.repo;
        let saved = '';
        t.deps.repo.commit = (paths, message) => {
          const dies = message.includes('record the step plan');
          if (!dies || when === 'after') commit(paths, message);
          if (!dies) return;
          saved = readFileSync(statePath, 'utf8');
          throw new Error('killed');
        };
        await expect(t.go('T-F.3')).rejects.toThrow('killed');
        writeFileSync(statePath, saved); // a killed driver writes nothing more
        t.deps.repo.commit = commit;
        expect(await t.go('T-F.3')).toBe(10);
        expect(t.steps()).toEqual(['plan', 'plan', 'implement', 'verify', 'review', 'ship']);
      },
    );

    it('stops at a state file that it cannot read, and keeps it', async ({ expect }) => {
      const t = setup();
      mkdirSync(join(t.root, '.factory/T-F.3'), { recursive: true });
      const statePath = join(t.root, '.factory/T-F.3/state.json');
      writeFileSync(statePath, '');
      expect(await t.go('T-F.3')).toBe(22);
      expect(readFileSync(statePath, 'utf8')).toBe('');
      expect(t.steps()).toEqual([]);
    });

    it('does not take a merge of main for a CI fix', async ({ expect }) => {
      const empty = { do: 'say-done', step: 'fix-ci' };
      const t = setup([empty, empty], { ci: ['failure', 'failure', 'failure'] });
      const { updateFrom } = t.deps.repo;
      t.deps.repo.updateFrom = (from) => {
        // `main` moves before every step.
        if (from === 'main') {
          const main = git(t.root, 'rev-parse', 'origin/main').trim();
          const tree = git(t.root, 'rev-parse', 'origin/main^{tree}').trim();
          const next = git(t.root, 'commit-tree', tree, '-p', main, '-m', 'main moves').trim();
          git(t.root, 'push', '-q', 'origin', `${next}:refs/heads/main`);
        }
        return updateFrom(from);
      };
      expect(await t.go('T-F.3')).toBe(10);
      expect(t.steps().filter((step) => step === 'fix-ci')).toHaveLength(3);
    });

    it('goes on when CI is green again without a fix', async ({ expect }) => {
      const t = setup([{ do: 'say-done', step: 'fix-ci' }], { ci: ['failure'] });
      expect(await t.go('T-F.3')).toBe(10);
      expect(t.steps()).toEqual(['plan', 'implement', 'verify', 'review', 'ship', 'fix-ci']);
    });

    it('verifies a CI fix that did not count before the PR is ready', async ({ expect }) => {
      const t = setup([{ do: 'task-running', work: true, step: 'fix-ci' }], { ci: ['failure'] });
      expect(await t.go('T-F.3')).toBe(10);
      expect(t.steps().slice(5)).toEqual(['fix-ci', 'verify', 'review', 'ship']);
    });

    it('stops when somebody adds a file while it waits for CI', async ({ expect }) => {
      const t = setup([], { ci: ['running', 'failure'] });
      t.deps.sleep = async () => writeFileSync(join(t.root, 'mine.txt'), 'mine\n');
      expect(await t.go('T-F.3')).toBe(22);
      expect(t.steps()).not.toContain('fix-ci');
    });

    it('--retry accepts what the human pushed while a step was open', async ({ expect }) => {
      const t = setup([{ do: 'usage-limit', step: 'implement' }]);
      expect(await t.go('T-F.3')).toBe(15);
      pushFromElsewhere(t, (other) => {
        const path = join(other, TICKET);
        const text = readFileSync(path, 'utf8');
        writeFileSync(path, text.replace(/^(- Second review.*?:).*$/m, '$1 ran (x)'));
      });
      expect(await t.go('T-F.3', '--retry')).toBe(10);
      expect(t.steps()).toEqual(['plan', 'implement', 'implement', 'verify', 'review', 'ship']);
    });

    // Not at the same time as the others: every driver in this process gets the signal.
    it(
      'stops the step when the terminal closes, and goes on later',
      { concurrent: false },
      async ({ expect }) => {
        const t = setup([{ do: 'ignore-sigterm', step: 'plan' }]);
        const going = t.go('T-F.3');
        await expect.poll(() => t.steps().length, { timeout: 10_000 }).toBe(1);
        process.emit('SIGHUP', 'SIGHUP');
        process.emit('SIGINT', 'SIGINT');
        expect(await going).toBe(130);
        expect(await t.go('T-F.3')).toBe(10);
        expect(t.steps().slice(0, 3)).toEqual(['plan', 'plan', 'implement']);
      },
    );
  });
