import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, it } from 'vitest';

import { TICKET_LIMITS } from './steps.mjs';
import { git, setup, TICKET } from './testing/driver.mjs';
import { appendLog, field, readLog, rounds, setField } from './ticket.mjs';

/**
 * @typedef {import('./testing/driver.mjs').Behaviour} Behaviour
 * @typedef {import('./testing/driver.mjs').Driver} Driver
 */

/** @param {string} severity */
const finding = (severity) => ({ severity, place: 'a:1', finding: 'x', fix: 'y' });
/** @param {string[]} severities @returns {Behaviour} */
const approve = (...severities) => ({
  do: 'work',
  step: 'review',
  review: { verdict: 'APPROVE', findings: severities.map(finding) },
});
/** The same, and the reviewer calls the ticket high-risk. @param {string[]} severities */
const approveRisky = (...severities) => {
  const good = approve(...severities);
  return { ...good, review: { ...good.review, highRisk: true } };
};
const reject = {
  do: 'work',
  step: 'review',
  review: { verdict: 'CHANGES REQUESTED', findings: [finding('major')] },
};
const START = ['plan', 'implement', 'verify', 'review'];

describe
  .runIf(process.platform === 'linux')
  // Up to 35 seconds in CI, where the backend tests run at the same time.
  .concurrent('run: the polish step', { timeout: 120_000 }, () => {
    it('fixes minor findings of round 1 once, then verifies and reviews the new code', async ({
      expect,
    }) => {
      // The second review finds something minor too: that goes to a follow-up.
      const t = setup([approve('minor', 'nit'), approve('minor')]);
      expect(await t.go('T-F.3')).toBe(10);
      expect(t.steps()).toEqual([...START, 'polish', 'verify', 'review', 'ship']);
      expect(rounds(t.ticket(), 'Review')).toHaveLength(2);
      expect(readLog(t.ticket())[4]).toMatchObject({ step: 'polish', result: 'done' });
      const { prompt = '', args = [] } = t.calls()[4] ?? {};
      expect(prompt).toContain('### Answers to round 1');
      expect(args[args.indexOf('--permission-mode') + 1]).toBe('bypassPermissions');
    });

    it('does not run when the APPROVE came in round 2', async ({ expect }) => {
      const t = setup([reject, approve('minor')]);
      expect(await t.go('T-F.3')).toBe(10);
      expect(t.steps()).toEqual([...START, 'implement', 'verify', 'review', 'ship']);
    });

    it('a new finding in the review after it does not block the ticket', async ({ expect }) => {
      const t = setup([approve('minor'), reject, approve('minor')]);
      expect(await t.go('T-F.3')).toBe(10);
      const again = ['verify', 'review'];
      expect(t.steps()).toEqual([...START, 'polish', ...again, 'implement', ...again, 'ship']);
      expect(field(t.ticket(), 'Status')).toBe('shipped');
    });

    it('goes on to ship when it left every finding open', async ({ expect }) => {
      const t = setup([approve('minor'), { do: 'work', step: 'polish', noCode: true }]);
      expect(await t.go('T-F.3')).toBe(10);
      expect(t.steps()).toEqual([...START, 'polish', 'ship']);
    });

    it('does not run after a CI fix', async ({ expect }) => {
      const t = setup([approve(), approve('minor')], { ci: ['failure'] });
      expect(await t.go('T-F.3')).toBe(10);
      expect(t.steps()).toEqual([...START, 'ship', 'fix-ci', 'verify', 'review', 'ship']);
    });

    /** @param {Driver} t */
    const results = (t) => readLog(t.ticket()).map(({ step, result }) => `${step} ${result}`);
    /** @param {string} script */
    const edit = (script) => ({
      sh: `sed -i '${script}' docs/tickets/T-F.3.md && git commit -qam x && git push -q`,
    });

    /** @type {[name: string, bad: Behaviour, reason: string][]} */
    const NOT_COUNTED = [
      ['without answers', { noAnswers: true }, 'no "### Answers to round 1"'],
      ['with another status', { status: 'shipped' }, 'the status is not "in-review"'],
      ['that writes BLOCKED', { blocked: true }, 'the status is not "in-review"'],
      [
        'with another verdict',
        edit('s/^Verdict: ..APPROVE../Verdict: **REJECTED**/'),
        'the review was changed',
      ],
      ['with another risk', edit('s/^High risk: yes/High risk: no/'), 'the review was changed'],
      [
        'that hides the risk',
        edit('s/^High risk: yes/**High risk: yes**/'),
        'the review was changed',
      ],
      ['with another finding', edit('s/| minor | a:1/| minor | b:2/'), 'the review was changed'],
    ];
    it.for(NOT_COUNTED)(
      'does not count one %s, and the retry learns why',
      async ([, bad, reason], { expect }) => {
        const t = setup([
          bad.sh?.includes('High risk') ? approveRisky('minor') : approve('minor'),
          { do: 'work', step: 'polish', ...bad },
          { do: 'crash', step: 'ship' },
        ]);
        await t.go('T-F.3');
        expect(t.steps().slice(0, 6)).toEqual([...START, 'polish', 'polish']);
        expect(t.calls()[5]?.prompt).toContain(reason);
      },
    );

    it('may format the table of the review', async ({ expect }) => {
      const t = setup([
        approve('minor'),
        {
          do: 'work',
          step: 'polish',
          ...edit('s/^| 1 | minor | a:1 |/| 1   | minor    | a:1   |/'),
        },
      ]);
      expect(await t.go('T-F.3')).toBe(10);
      expect(t.steps().filter((step) => step === 'polish')).toHaveLength(1);
    });

    /** @param {Behaviour} bad @returns {Behaviour[]} */
    const three = (bad) => Array.from({ length: 3 }, () => ({ step: 'polish', ...bad }));

    it('is skipped after three failed attempts: the approved ticket ships', async ({ expect }) => {
      const t = setup([approve('minor'), ...three({ do: 'crash' })]);
      expect(await t.go('T-F.3')).toBe(10);
      expect(t.steps()).toEqual([...START, 'polish', 'polish', 'polish', 'ship']);
      const failed = Array.from({ length: 3 }, () => 'polish failed');
      expect(results(t).slice(4)).toEqual([...failed, 'polish skipped', 'ship done']);
      expect(t.posts).toHaveLength(1);
    });

    it('never blocks the ticket, and code of a skipped one is verified and reviewed', async ({
      expect,
    }) => {
      const t = setup([approve('minor'), ...three({ do: 'work', blocked: true, code: true })]);
      expect(await t.go('T-F.3')).toBe(10);
      expect(t.steps().slice(4)).toEqual([
        ...['polish', 'polish', 'polish'],
        ...['verify', 'review', 'ship'],
      ]);
      expect(field(t.ticket(), 'Status')).toBe('shipped');
    });

    it('a skipped one leaves the review as the reviewer wrote it', async ({ expect }) => {
      const risky = approveRisky('minor');
      const bad = { do: 'work', noCode: true, ...edit('s/^High risk: yes/High risk: no/') };
      // The second and third attempt find it changed already.
      const t = setup([risky, ...three(bad).slice(0, 1), ...three({ do: 'crash' }).slice(0, 2)]);
      expect(await t.go('T-F.3')).toBe(14);
      expect(t.ticket()).toMatch(/^High risk: yes/m);
    });

    it('stops when a failed one left files, because the driver throws nothing away', async ({
      expect,
    }) => {
      const bad = { do: 'work', sh: 'echo x >> scripts/factory/dashboard.mjs' };
      const t = setup([approve('minor'), ...three(bad)]);
      expect(await t.go('T-F.3')).toBe(16);
      expect(git(t.root, 'status', '--porcelain')).not.toBe('');
    });

    it('is skipped when half of the ticket limits is used', async ({ expect }) => {
      const t = setup([approve('minor')]);
      const { log } = t.deps;
      // The numbers of the finished review, as a large ticket would have them.
      t.deps.log = (line) => {
        log(line);
        if (!line.includes('review finished')) return;
        const path = join(t.root, TICKET);
        const text = readFileSync(path, 'utf8');
        const row = readLog(text).at(-1);
        if (row === undefined) throw new Error('the finished review has no row');
        const big = { ...row, output: TICKET_LIMITS.output / 2, step: 'plan', result: 'failed' };
        writeFileSync(path, appendLog(text, [big, row]));
        git(t.root, 'commit', '-qam', 'numbers');
        git(t.root, 'push', '-q');
      };
      expect(await t.go('T-F.3')).toBe(10);
      expect(t.steps()).toEqual([...START, 'ship']);
      expect(results(t)).toContain('polish skipped');
    });

    it('is skipped when the second review is recorded: that one saw this code', async ({
      expect,
    }) => {
      const risky = approveRisky('minor');
      const t = setup([risky, { do: 'usage-limit', step: 'polish' }]);
      expect(await t.go('T-F.3')).toBe(15);
      const path = join(t.root, TICKET);
      const text = readFileSync(path, 'utf8');
      writeFileSync(path, text.replace(/^(- Second review.*?:).*$/m, '$1 ran (`/code-review`)'));
      git(t.root, 'commit', '-qam', 'by the human');
      git(t.root, 'push', '-q');
      expect(await t.go('T-F.3', '--retry')).toBe(10);
      expect(t.steps()).toEqual([...START, 'polish', 'ship']);
    });

    /**
     * A polish that the usage limit stopped, on a high-risk ticket; then the human changes the ticket.
     * @param {(text: string) => string} change
     * @param {Behaviour[]} [more]
     */
    const stopped = async (change, more = []) => {
      const risky = approveRisky('minor');
      const t = setup([risky, { do: 'usage-limit', step: 'polish' }, ...more]);
      const code = await t.go('T-F.3');
      const path = join(t.root, TICKET);
      writeFileSync(path, change(readFileSync(path, 'utf8')));
      git(t.root, 'commit', '-qam', 'by the human');
      git(t.root, 'push', '-q');
      return { t, code };
    };
    /** @param {string} text */
    const ran = (text) =>
      text.replace(/^(- Second review.*?:).*$/m, '$1 ran (`/code-review`, 1 major)');

    /** @type {[name: string, change: (text: string) => string][]} */
    const BY_THE_HUMAN = [
      ['the status', (text) => setField(text, 'Status', 'in-progress')],
      ['the second review', ran],
      ['the review', (text) => text.replace('| minor | a:1', '| major | a:1')],
    ];
    it.for(BY_THE_HUMAN)(
      'asks before it takes over a change of %s',
      async ([, change], { expect }) => {
        const { t, code } = await stopped(change);
        expect(code).toBe(15);
        expect(await t.go('T-F.3')).toBe(22);
        expect(t.lines.at(-1)).toContain('--retry');
        expect(t.steps()).toEqual([...START, 'polish']); // no Claude was started
      },
    );

    it('goes back to implement when the human says so', async ({ expect }) => {
      const { t } = await stopped((text) => setField(ran(text), 'Status', 'in-progress'));
      expect(await t.go('T-F.3', '--retry')).toBe(10);
      const again = ['implement', 'verify', 'review'];
      expect(t.steps()).toEqual([...START, 'polish', ...again, 'ship']);
    });

    it.for([[], ['--retry']])('respects a BLOCKED of the human (%j)', async (flags, { expect }) => {
      const { t } = await stopped((text) => setField(text, 'Status', 'BLOCKED: human says wait'));
      expect(await t.go('T-F.3', ...flags)).toBe(11);
      expect(t.steps()).toEqual([...START, 'polish']);
    });

    it('keeps what the human wrote when it is skipped later', async ({ expect }) => {
      const row = '| 9 | major | c:3 | by the human | z |';
      const { t } = await stopped(
        (text) =>
          text
            .replace(/^\| 1 \| minor.*$/m, (line) => `${line}\n${row}`)
            .replace('## Metrics', '## A note\nby the human\n\n## Metrics'),
        three({ do: 'work', blocked: true }),
      );
      expect(await t.go('T-F.3', '--retry')).toBe(14);
      expect(results(t)).toContain('polish skipped');
      expect(t.ticket()).toContain(row);
      expect(t.ticket()).toContain('## A note\nby the human');
      expect(field(t.ticket(), 'Status')).toBe('in-review');
    });

    it('undoes what a failed one wrote before the run ends', async ({ expect }) => {
      const bad = { do: 'work', step: 'polish', blocked: true };
      const t = setup([approve('minor'), bad, { do: 'usage-limit', step: 'polish' }]);
      expect(await t.go('T-F.3')).toBe(15);
      expect(field(t.ticket(), 'Status')).toBe('in-review');
      expect(git(t.root, 'status', '--porcelain')).toBe('');
      expect(git(t.root, 'log', '@{u}..', '--oneline')).toBe('');
      expect(await t.go('T-F.3')).toBe(10);
    });
  });
