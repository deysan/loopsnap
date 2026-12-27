import { describe, it } from 'vitest';

import { git, setup } from './testing/driver.mjs';
import { field, readLog, rounds } from './ticket.mjs';

const finding = (severity) => ({ severity, place: 'a:1', finding: 'x', fix: 'y' });
const approve = (...severities) => ({
  do: 'work',
  step: 'review',
  review: { verdict: 'APPROVE', findings: severities.map(finding) },
});
const reject = {
  do: 'work',
  step: 'review',
  review: { verdict: 'CHANGES REQUESTED', findings: [finding('major')] },
};
const START = ['plan', 'implement', 'verify', 'review'];

describe
  .runIf(process.platform === 'linux')
  .concurrent('run: the polish step', { timeout: 60_000 }, () => {
    it('fixes minor findings of round 1 once, then verifies and reviews the new code', async ({
      expect,
    }) => {
      // The second review finds something minor too: that goes to a follow-up.
      const t = setup([approve('minor', 'nit'), approve('minor')]);
      expect(await t.go('T-F.3')).toBe(10);
      expect(t.steps()).toEqual([...START, 'polish', 'verify', 'review', 'ship']);
      expect(rounds(t.ticket(), 'Review')).toHaveLength(2);
      expect(readLog(t.ticket())[4]).toMatchObject({ step: 'polish', result: 'done' });
      const { prompt, args } = t.calls()[4];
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

    it.for([
      ['without answers', { noAnswers: true }, 'no "### Answers to round 1"'],
      ['with another status', { status: 'shipped' }, 'the status is not "in-review"'],
      [
        'with another verdict',
        {
          sh: "sed -i 's/^Verdict: ..APPROVE../Verdict: **REJECTED**/' docs/tickets/T-F.3.md && git commit -qam x && git push -q",
        },
        'the review was changed',
      ],
    ])('does not count %s', async ([, bad, reason], { expect }) => {
      const t = setup([
        approve('minor'),
        { do: 'work', step: 'polish', ...bad },
        { do: 'crash', step: 'polish' },
        { do: 'crash', step: 'polish' },
      ]);
      expect(await t.go('T-F.3')).toBe(16);
      expect(t.steps()).toEqual([...START, 'polish', 'polish', 'polish']);
      expect(t.calls()[5].prompt).toContain(reason);
      expect(git(t.root, 'status', '--porcelain')).toBe('');
    });
  });
