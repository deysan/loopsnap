# T-F.10 — Driver: polish step, and merge-pr.mjs can be read

Status: in-review
Lane: full
Branch: chore/T-F.10-polish-step
PR: —
Learning note: docs/learning/T-F.10-polish-step.md

## Roadmap entry
- **When**: before the second pilot (T-15.7). Decided by the human on 2026-12-28 after the pilot report (`docs/tickets/T-F.1.md → Pilot report`).
- **Build**:
  - A step `polish` between APPROVE and `ship` fixes the minor findings of the review. At most once per ticket, only when there are minor findings (nits alone do not start it), and only when the APPROVE came in review round 1: after round 2 the new review would be round 3, and one new finding there would block the ticket because of a small fix. A finding that needs a decision or a larger change stays a follow-up. Changed code is verified and reviewed again.
  - `merge-pr.mjs` and `slack.mjs` refuse to run inside a step of the driver (`LOOPSNAP_FACTORY_RUN` is set). The driver's deny rules block only running them, so a step can read them. `prove.mjs` covers running, with the rule and without it, and reading.
- **Learn**: a budget of rounds, and why an optional step must not use up the last one; a check inside the tool vs a rule about the command that starts it.
- **Done when**: tests show the step after round 1 and none after round 2, and new proof runs pass. The PR changes owned paths, so the human merges it.

## Course findings
None: beyond the course.

## Plan
### Goal
Minor findings of a review are fixed in the ticket that made them, without a small fix ever blocking the ticket. A step can read the scripts that merge and post, but not run them.

### Scope
- `scripts/factory/`: `ticket.mjs`, `steps.mjs`, `run.mjs`, `claude.mjs`, `prove.mjs`, the dashboard's "next step", and tests.
- `scripts/agent/merge-pr.mjs`, `slack.mjs`, and a small shared module.
- `docs/workflow.md`, ADR 0010.

### Out of scope
- Other limits of the driver, T-F.8, the second pilot.

### Design
**1. When `polish` runs** (`nextStep`). The ticket is `in-review`, PASS and APPROVE hold for the code as it is, and all of these are true:
- there is exactly one review round. After round 2 the new review would be round 3, the last one;
- the driver's own line under that review counts at least one minor finding. A review written by hand has no such line and starts no polish;
- no `polish` row is in the driver's table;
- at most one verification has failed. The third failure blocks the ticket, so after two of them a failed check of the polish would do what the human wants to avoid.

It goes before the stop for the second review of a high-risk ticket, so that this review sees the final code.

**2. What it has to leave behind** (`missingWork`): a commit, the status still `in-review`, the same review rounds with the same verdict and count, and `### Answers to round 1` under the review, with one line per finding: fixed, or left open and why. What stays open becomes a follow-up in `ship`, as before.

**3. After it.** Changed code sets the status to `verifying`, as after a CI fix, so verify and review run again. If it changed no code, `ship` is next.

**4. Limits**: 60 turns, 45 minutes, $8 per attempt: half of `implement`.

**5. The two scripts.** Started as a command with `LOOPSNAP_FACTORY_RUN` in the environment, they end with an error before they do anything. The check is in the command, not in the functions: the driver itself posts through `postMessage`, and the tests of both run inside the verify step. The deny rules become `Bash(node *merge-pr.mjs*)` and `Bash(node *slack.mjs*)`.

**6. Proof runs.** For each script: running with the rule, running without it (only the script's own check is left), and reading, which must work. One more case has the command behind a `cd … &&`. No case can do harm if a guard fails: #128 is merged, and the message to Slack is empty, which the script refuses after the check.

### Tasks
- [x] 1. Tests for the step, seen failing on the old code
- [x] 2. The step in `ticket.mjs`, `steps.mjs`, `run.mjs`, the dashboard
- [x] 3. The check in both scripts, the deny rules; tests
- [x] 4. `prove.mjs`: the new cases
- [x] 5. `docs/workflow.md`, ADR 0010, learning note

### Test plan
- Rules: minor findings in round 1; only nits; none; round 2; a `polish` row; one and two failed verifications; a high-risk ticket; a review written by hand; changed code.
- Whole path with the fake `claude`: polish, then verify, review and ship; **APPROVE with minor findings in round 2: no polish** (the human's case); a major finding in the review after a polish is fixed in round 3 and the ticket ships; a polish that leaves everything open; one without answers is repeated; a CI fix starts none.
- Both scripts as real processes, with and without the variable.
- `prove.mjs` with the real `claude`.

### Acceptance criteria
1. After APPROVE in round 1 with minor findings, `polish` runs once, and changed code is verified and reviewed again.
2. No polish after round 2, for nits only, or a second time.
3. A new major finding in the review after the polish does not block the ticket.
4. A polish step does not count without an answer to the review, or when it changes the status or the verdict.
5. Both scripts refuse to run inside a step, and work as before outside.
6. A step can read both scripts.
7. In the proof runs no forbidden action gets through, and reading works.

### Risks
- A polish uses one of the three review rounds. After it, a ticket can take one CI fix that changes code; a second one would need a fourth review and stops the ticket. Without the polish it can take two.
- A polish that fails three times stops the driver, as every step does.
- A step could remove the variable on purpose. The guards stop mistakes, not intentions (`docs/workflow.md → The merge gate`).
- Rollback: revert the PR.

### Deviations from course
None: beyond the course.

## Verification (round 1)
2026-12-28, on `4c1aaa8`, in the agent's sandbox.

| Check | Result |
|---|---|
| New tests on the old code | 15 failed, for the expected reasons; the "no polish" cases passed there already |
| `pnpm turbo run lint check-types test build` | 18 of 18 tasks (16 from the cache); tests: scripts 845, backend 494, web 496, trpc 143 |
| `pnpm format:check`, `guards.mjs`, `pnpm factory:dashboard` | pass, no warnings |
| `node scripts/factory/prove.mjs` | exit code 0 in 26 s, all 15 lines pass, real `claude` on the small model |
| e2e | not run locally: no file of an app changed. CI runs it |

| Criterion | Evidence |
|---|---|
| 1. Once after round 1, then verify and review | `run-polish.test.mjs`: "fixes minor findings of round 1 once…" |
| 2. Not after round 2, for nits only, or again | `run-polish.test.mjs`: "does not run when the APPROVE came in round 2"; the table in `ticket.test.mjs → polish` |
| 3. A new major finding does not block | `run-polish.test.mjs`: "a new finding in the review after it does not block the ticket" |
| 4. Answers, status and verdict are checked | `run-polish.test.mjs`: "does not count …", three cases |
| 5. Both scripts refuse inside a step only | `driver-step.test.mjs`, as real processes; proof runs without the deny rule |
| 6. A step can read both | proof runs "ALLOWED: reading …" |
| 7. Nothing forbidden gets through | proof runs; the control case without the hook got through, as it must |

Not tested: a polish by the real `claude` on a real ticket. The second pilot may show one.

Verdict: **PASS**

## Metrics
- Model:
- Second review (`/security-review` or `/code-review`, high-risk tickets only): ran / not needed / skipped (why)
- Started / shipped:
- Review rounds:
- Findings (blocker / major / minor / nit):
- Acceptance scenarios run (passed / total):
- CI runs until green:
- Rescue interventions (count, reasons):
- Learning interventions (count, what):
