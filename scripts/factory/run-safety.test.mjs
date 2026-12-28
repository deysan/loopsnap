import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, it } from 'vitest';

import { settingsProblem } from './preflight.mjs';
import { git, setup, TICKET } from './testing/driver.mjs';

// The driver refuses to start outside Linux, and its cleanup needs /proc.
describe
  .runIf(process.platform === 'linux')
  .concurrent('run: what it refuses and does not believe', { timeout: 60_000 }, () => {
    it('starts nothing when a settings file does not load', async ({ expect }) => {
      const t = setup();
      writeFileSync(join(t.dir, 'broken-settings'), '');
      expect(settingsProblem(t.deps)).toContain('did not load');
      expect(await t.go('T-F.3')).toBe(19);
      expect(t.steps()).toEqual([]);
    });

    it('starts nothing when the guard hook does not block', async ({ expect }) => {
      const t = setup();
      writeFileSync(join(t.root, 'scripts/hooks/guard.mjs'), 'process.exit(0);\n');
      git(t.root, 'commit', '-q', '-a', '-m', 'weaker');
      git(t.root, 'push', '-q', 'origin', 'main');
      expect(await t.go('T-F.3')).toBe(19);
      expect(t.lines.at(-1)).toContain('does not block a forbidden edit');
      expect(t.steps()).toEqual([]);
    });

    it('starts nothing with an API key', async ({ expect }) => {
      const t = setup();
      t.deps.env = { ...t.deps.env, ANTHROPIC_API_KEY: 'k' };
      expect(await t.go('T-F.3')).toBe(19);
      expect(t.steps()).toEqual([]);
    });

    it('does not believe a step that says the ticket waits for the merge', async ({ expect }) => {
      const sh = `sed -i 's/^Status:.*/Status: waiting-for-human-merge/' ${TICKET} && git commit -qam x && git push -q`;
      const t = setup([{ do: 'work', step: 'implement', sh }]);
      expect(await t.go('T-F.3')).toBe(10);
      expect(t.steps()).toEqual(['plan', 'implement', 'implement', 'verify', 'review', 'ship']);
    });

    it('verifies and reviews again when the ship step changed code', async ({ expect }) => {
      const sh = 'echo x >> scripts/factory/dashboard.mjs && git commit -qam x && git push -q';
      const t = setup([{ do: 'work', step: 'ship', sh }]);
      expect(await t.go('T-F.3')).toBe(10);
      expect(t.steps().slice(4)).toEqual(['ship', 'verify', 'review', 'ship']);
    });

    it.for([
      [
        'the line about the second review',
        `sed -i 's/^- Second review.*/- Second review: ran (x)/' ${TICKET}`,
      ],
      ["the driver's table", `sed -i 's/^| plan | done/| review | APPROVE/' ${TICKET}`],
    ])('a step that changes %s never counts', async ([, change], { expect }) => {
      const bad = { do: 'work', sh: `${change} && git commit -qam x && git push -q` };
      const t = setup([{ ...bad, step: 'verify' }]);
      expect(await t.go('T-F.3')).toBe(16);
      expect(t.steps()).toEqual(['plan', 'implement', 'verify', 'verify', 'verify']);
    });

    it('goes back to its branch when a step left another one', async ({ expect }) => {
      const t = setup([{ do: 'work', step: 'implement', sh: 'git switch -qc other' }]);
      expect(await t.go('T-F.3')).toBe(10);
      expect(git(t.root, 'branch', '--show-current').trim()).toBe('chore/T-F.3-factory-dashboard');
      expect(git(t.root, 'ls-remote', 'origin', 'other')).toBe('');
    });

    it('the fingerprint sees a change of white space, and not a merge of main', async ({
      expect,
    }) => {
      const { root, deps } = setup();
      git(root, 'switch', '-qc', 'feat/T-1.1-x');
      /** @param {string} text */
      const commit = (text) => {
        writeFileSync(join(root, 'a.yml'), text);
        git(root, 'add', 'a.yml');
        git(root, 'commit', '-qm', 'x');
        return deps.repo.codeId();
      };
      const nested = commit('a:\n  b: 1\n');
      expect(commit('a:\nb: 1\n')).not.toBe(nested);
      expect(commit('a:\n  b: 1\n')).toBe(nested);

      git(root, 'switch', '-q', 'main');
      writeFileSync(join(root, 'other.txt'), 'x\n');
      git(root, 'add', 'other.txt');
      git(root, 'commit', '-qm', 'main moves');
      git(root, 'push', '-q', 'origin', 'main');
      git(root, 'switch', '-q', 'feat/T-1.1-x');
      expect(deps.repo.updateFrom('main')).toBe(true);
      expect(existsSync(join(root, 'other.txt'))).toBe(true);
      expect(deps.repo.codeId()).toBe(nested);
    });

    it('pushes only the branch of the ticket', ({ expect }) => {
      const { root, deps, main } = setup();
      const before = main();
      git(root, 'commit', '-q', '--allow-empty', '-m', 'x');
      expect(() => deps.repo.push('main')).toThrow('is not main');
      expect(() => deps.repo.push('feat/T-1.1-x')).toThrow('main is not feat/T-1.1-x');
      expect(main()).toBe(before);
    });

    /** @type {[id: string, code: number][]} */
    const REFUSED = [
      ['T-F.1', 18],
      ['T-7.7', 18],
      ['T-8.1', 13],
      ['T-9.2', 0],
      ['nonsense', 1],
    ];
    it.for(REFUSED)('%s ends with %i and changes nothing', async ([id, code], { expect }) => {
      const t = setup();
      const head = t.head();
      expect(await t.go(id)).toBe(code);
      expect(t.head()).toBe(head);
      expect(git(t.root, 'branch', '--show-current').trim()).toBe('main');
      expect(existsSync(join(t.root, '.factory'))).toBe(false);
      expect(t.steps()).toEqual([]);
      expect(t.posts).toEqual([]);
    });

    it('leaves uncommitted work alone', async ({ expect }) => {
      const t = setup();
      writeFileSync(join(t.root, 'CLAUDE.md'), 'mine\n');
      expect(await t.go('T-F.3')).toBe(22);
      expect(t.ticket('CLAUDE.md')).toBe('mine\n');
      expect(t.steps()).toEqual([]);
    });

    it('refuses a second run, and takes over the lock of a dead one', async ({ expect }) => {
      const t = setup();
      mkdirSync(join(t.root, '.factory'));
      const lock = join(t.root, '.factory/lock');
      const start = readFileSync('/proc/self/stat', 'utf8').split(') ')[1]?.split(' ')[19];
      writeFileSync(lock, `${process.pid} ${start}`);
      expect(await t.go('T-F.3')).toBe(22);
      expect(t.steps()).toEqual([]);
      // Another process has its number now.
      writeFileSync(lock, `${process.pid} 1`);
      expect(await t.go('T-F.3')).toBe(10);
      expect(existsSync(lock)).toBe(false);
    });
  });
