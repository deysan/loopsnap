# T-F.10 — Driver: polish step, and merge-pr.mjs can be read

Status: shipped
Lane: full
Branch: chore/T-F.10-polish-step
PR: [#134](https://github.com/deysan/loopsnap/pull/134)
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

**After review round 1: the polish is optional.** The driver records it as `skipped` and goes on when it failed three times, when half of a ticket limit is used, or when the second review is already recorded. Code that a failed polish changed is verified and reviewed.

**After review round 2: whose change is it?** Right after a failed attempt the driver undoes what the polish wrote into the status, the reviews, the line "Second review" or its own table. So a polish cannot write `BLOCKED`, and every later difference is the human's: the driver stops before it starts anything and asks for `--retry`, and then follows the ticket as it is. It never overwrites it.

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
- A polish uses one of the three review rounds. After it, a ticket can take at most one CI fix that changes code, and none if the review after the polish asks for changes. Without the polish it can take two.
- A polish still stops the driver when it leaves uncommitted files (it throws no work away, except text of the polish in the ticket file), commits a file with a code owner, or uses up a ticket limit. If the driver itself dies during a polish, nobody knows who changed the ticket, so it stops. A `BLOCKED` after that may come from the polish: `docs/workflow.md` says how to go on.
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

## Review (round 1)

Reviewed `916981c...HEAD` at `d275e1c`. I ran 12 whole-path scenarios with the fake `claude`, in a temporary clone. I also ran the `factory` and `agent` tests with `LOOPSNAP_FACTORY_RUN` set (426 pass), and both scripts as commands inside a simulated step. As asked, I did not run `prove.mjs`. I only read its cases.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | major | `scripts/factory/steps.mjs:65-67`, `:97`, `:277`; `scripts/factory/run.mjs:388-390` | **A polish can block an approved ticket because of a minor finding.** `WORK_RULES` applies to polish too. It says that if the work needs a file with a code owner, "write BLOCKED", and that if only the human can help, set `Status: BLOCKED`. The polish task says to leave open a finding that "needs a decision of the human", but it does not mention owned files, so the two instructions conflict. A likely trigger is a minor finding such as "the commands in `CLAUDE.md` are out of date" or one that needs `vitest.config.*`. `missingWork` skips every polish check when the status is `BLOCKED`, and the driver records the step as `blocked`. Reproduced: APPROVE with one minor finding, then a polish that writes `BLOCKED`, ends with exit 11 and a Slack message. The goal of the plan is "without a small fix ever blocking the ticket". No test covers this. | Tell the polish step that it never writes `BLOCKED`: a finding that needs the human or an owned file stays open, with the reason in the answers. Enforce it in the driver, so that a `BLOCKED` status from polish does not count as a finished step. `decide()` also believes a `BLOCKED` status from an open step, so it needs the same exception. Add a whole-path test. |
| 2 | minor | `scripts/factory/run.mjs:421-425`, `:570` | **A polish that keeps failing has no way forward except more polish.** After three failed attempts the approved ticket stops with exit 16. `--retry` only runs polish again: six attempts in my run, never `ship`, although no code had changed. The plan names the stop as a risk, but not that `--retry` cannot get past it, and the workflow text does not mention either. | When the attempts are used up, the tree is clean and the code still has its PASS and APPROVE, record the polish as skipped and go on to `ship`. If the code did change, go on to `verify`. Otherwise, document how the human skips it. |
| 3 | minor | `scripts/factory/ticket.mjs:300-307`; `scripts/factory/run.mjs:426-431` | **Polish ignores what is left of the ticket's token and time limits.** It adds up to three steps (polish, verify, review) to a ticket that only needed `ship`. If they use up the limit, the ticket ends with exit 17. Reproduced: the next start and `--retry` both give 17 again, so it has to be finished by hand. The pilot used 35% of the output tokens, so this affects large tickets only. The plan's risks do not mention it. | Start polish only while a clear reserve is left, for example less than half of each ticket limit used. Otherwise go to `ship`, and the findings become follow-ups. |
| 4 | minor | `scripts/factory/steps.mjs:234-246` | **The check "the review was changed" misses changes that matter.** It compares only the round number, the verdict and the number of minor findings. A polish that rewrites `High risk: yes` to `no`, or edits the findings table, counts as done. Reproduced: with that line changed, the driver wrote "Second review: not needed" after round 2 and went on to exit 10. The control run without the edit stopped at 14, as it must. Paths that match `isHighRisk` are still caught. A risk that only the reviewer named is lost. | Require that the old text of the review is unchanged and only followed by the answers: every earlier round is identical, and `now.at(-1).body.startsWith(old.at(-1).body)`. Add the `High risk` case to the "does not count" tests. |
| 5 | minor | `scripts/factory/ticket.mjs:300-307` | **Polish also runs when the second review is already recorded.** The design puts polish first "so that this review sees the final code". If the human records `ran (…)` before polish finishes, polish still changes the code and the ticket ships with a second review of older code. Reproduced with a usage limit during polish, the Metrics line pushed by the human, then `--retry`: exit 10. The same holds for a ticket that stopped at exit 14 under the old driver. | For a high-risk ticket, do not start polish when `hasSecondReview(text)` is true and the line is not `not needed`. Add that row to the table in `ticket.test.mjs`. |
| 6 | minor | `docs/workflow.md:171`; `docs/tickets/T-F.10.md` (Risks) | **The number of CI fixes after a polish is too optimistic.** The text says that "only one CI fix that changes code fits in". That holds only when round 2 approves. If round 2 finds a major, round 3 is used up and the first CI fix that changes code blocks the ticket. Reproduced: polish, major in round 2, APPROVE in round 3, one red CI run, exit 11 "the code changed after 3 review rounds". | Say "at most one, and none if the review after the polish asks for changes", in both files. Self-check question 4 of the learning note needs the same answer. |
| 7 | nit | `scripts/factory/prove.mjs:2` | The second line of the header is now about 125 characters long, because the new sentence was put in without wrapping the comment again. | Wrap it. |

**Checked and in order**
- **The human's decision 1**: no polish after an APPROVE in round 2. It is tested as a rule and as a whole path. Nits alone, a second polish and a finished ticket are covered too.
- **Unverified or unreviewed code**: I found no path to the PR, apart from the second review in findings 4 and 5. Code from a polish attempt that did not count is still verified and reviewed, because the comparison starts at the first attempt. A `main` merged before a repeated polish also led to verify and review.
- **CI fix after a polish**: one fix ships when round 2 approved.
- **The refusal**: both scripts refuse before they do anything, however they are started, as long as the variable is there. The driver posts through `postMessage`, which the check does not touch. Removing the variable on purpose is outside the guard, as the plan says.
- **Proof cases**: the cases without the deny rule accept only the script's own message, so the rule cannot hide a broken check. With the rule missing, the rule cases become "unclear" and the exit code is 1.
- **Scope**: `e2e/acceptance/**` is unchanged, and nothing in the diff is unrelated to the ticket.

**Not checked**: a polish by the real `claude`, and the proof runs themselves. I rely on the verification section for those.

Verdict: **CHANGES REQUESTED**. Findings (blocker / major / minor / nit): 0 / 1 / 5 / 1.

### Answers to round 1
All seven are right and fixed. 1: the prompt says so, and the driver does not count or believe a `BLOCKED` of a polish. 2, 3 and 5: one new way out, `skipPolish` in `run.mjs`. 4: `keepsReviews` compares the text of every review; only formatting may differ. 6 and 7: texts. The new tests failed on the code of round 1 (8 of them) and pass now.

## Verification (round 2)
2026-12-28, on `b6f1ec5`.

| Check | Result |
|---|---|
| `pnpm turbo run lint check-types test build` | 18 of 18 tasks (16 from the cache); tests: scripts 855, backend 494, web 496, trpc 143 |
| `pnpm format:check`, `guards.mjs` | pass, no warnings |
| `node scripts/factory/prove.mjs` | exit code 0, all 15 lines pass |

The criteria of round 1 hold; the same tests ran again. New: a polish that writes `BLOCKED`, fails three times, meets a large ticket or a recorded second review does not stop the ticket (`run-polish.test.mjs`).

Verdict: **PASS**

## Review (round 2)

Reviewed `d275e1c..b6f1ec5`, and the documents at `c7a12d8`. In a temporary clone I repeated my scenarios from round 1 and added 12 whole-path runs aimed at the new code. I also ran the `run-polish`, `ticket` and `driver-step` tests with `LOOPSNAP_FACTORY_RUN` set (81 pass). I did not run `prove.mjs`, and did not merge or post anything.

**Findings of round 1**

| # | Result |
|---|---|
| 1 | Fixed. A polish that writes `BLOCKED` three times is skipped. Its code is verified and reviewed, and the ticket ships. The way it was fixed causes finding 1 below. |
| 2 | Fixed. Three failed attempts lead to `polish skipped`, then `ship`. |
| 3 | Fixed. Half of a limit is a sensible threshold: past sessions used 40–120k of the 250k output tokens. |
| 4 | Fixed for the cases I named. Finding 2 is a remaining gap. |
| 5 | Fixed with `--retry` only, see finding 3. |
| 6, 7 | Fixed. |

**New findings**

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | major | `scripts/factory/run.mjs`: `skipPolish` (the `approved` text and `setField(…, 'in-review')`), `decide()` (`open === 'polish'`) | **What the human wrote while a polish was open is ignored or deleted, and the ticket ships.** The driver assumes that every change since the first attempt came from the polish. Each run below: APPROVE with one minor finding, usage limit during polish, a commit by the human, `--retry`. **(a)** High-risk ticket: the human records a second review with one major, adds the finding and sets `Status: in-progress`. The skip sets `in-review` again and the ticket ships (exit 10), with the major open. **(b)** The human adds the major as a row in the findings table and a note elsewhere in the file. `keepsReviews` is false, so the whole old ticket text comes back: both the row and the note are gone, and the ticket ships (exit 10). **(c)** The human sets `Status: BLOCKED: human says wait`. The driver runs polish again, skips it and ships (exit 10). On `d275e1c`, (c) stopped with 11 and `in-progress` stopped with 16, so this is new. `docs/workflow.md` promises that `--retry` "takes all of that as right". | Undo the polish's changes when its attempt fails, not when it is skipped. Right after a failed attempt, put back only the status and the review sections, and commit that. Every later difference is then the human's: `decide()` can believe the status again, and `skipPolish` no longer has to change the text. If a recorded second review comes with a status other than `in-review`, follow that status. Add (a), (b) and (c) as tests. |
| 2 | minor | `scripts/factory/steps.mjs`, `keepsReviews` | **Formatting can still remove the high-risk mark.** The comparison ignores `*`, `_`, `-` and spaces, but `saysHighRisk` needs a line that starts with `High risk: yes`. A polish that turns it into `**High risk: yes**` counts as done. Reproduced: "Second review: not needed" is written after round 2, exit 10 instead of 14. Unlikely, but it is the gate that finding 4 of round 1 was about. | Also require that `saysHighRisk` and `minorFindings` give the same answer before and after. |
| 3 | minor | `scripts/factory/run.mjs`, `skipPolish` (`secondReviewLine(text) !== before.secondReview`) | **Without `--retry`, a recorded second review does not skip an open polish.** The line differs from the one before the step, so `skipPolish` returns false. Polish then runs three more times, each failing with 'the Metrics line "Second review" was changed', and stops with 16. These attempts can commit code. After `--retry` the skip gives the reason "it saw this code", but the code is newer than the second review. Reproduced: it then ships (exit 10). | Compare the line before the attempt starts. If it changed while no step was running, take it as the human's and skip, or stop at once and ask for `--retry` without starting Claude. In the skip, claim "it saw this code" only when the code is still the approved one; otherwise ask for a new second review. |
| 4 | minor | `docs/workflow.md:171` | **"Only files that it left uncommitted stop the ticket" is not true.** I also saw a stop when a polish commits a file with a code owner (exit 19, also with `--retry`), when it changes the driver's table (16), and when it uses up the ticket limit itself (17). These stops are reasonable, but the human reads this text to understand a stop. | Name them: uncommitted files, a changed driver's table, a file with a code owner, a used-up ticket limit. Update the Risks in the ticket file too. |

**Checked and in order**
- **Endless loops**: none found. A skip writes the row `polish skipped`, and `nextStep` never starts polish after such a row.
- **Unverified code**: a skip does not let any through. Its row holds no PASS or APPROVE, so changed code goes to verify and review. A major in that review is fixed and the ticket ships in round 3.
- **Driver dies during a skip**: tried before the write, after the write and after the commit. Each time the next start ends with one `skipped` row, a clean tree and `ship`.
- **Failed push in `recordStep`**: exit 23 with the row already committed. The next start pushes it and goes on to `ship`.
- **Other steps**: moving the code from `finishStep` to `recordStep` changes nothing for them.
- **Two failed verifications after a polish**: a ticket with one earlier failure still blocks after two more. That is the design in the plan, not a new finding.
- **Scope**: `e2e/acceptance/**` is unchanged.

**Not checked**: a polish by the real `claude`, and the proof runs. I rely on the verification section for those.

Verdict: **CHANGES REQUESTED**. Findings (blocker / major / minor / nit): 0 / 1 / 3 / 0.

### Answers to round 2
All four are right and fixed. 1 and 3: `undoPolish` and `checkPolish` in `run.mjs`; a status that the human set with `--retry` is followed. (b) is kept in full, but a finding added to the table does not send the ticket back by itself: `Status: in-progress` does, and `docs/workflow.md` says so. 2: `keepsReviews` also compares what code reads, the risk and the number of minor findings. 4: text. The new tests failed on the code of round 2 (9 of them) and pass now.

## Verification (round 3)
2026-12-28, on `1646cb1` (the fix is in that commit, together with this file), with `main` after #133 merged in.

| Check | Result |
|---|---|
| `pnpm turbo run lint check-types test build` | 18 of 18 tasks (16 from the cache); tests: scripts 864, backend 494, web 496, trpc 143 |
| `pnpm format:check`, `guards.mjs` | pass, no warnings |
| `node scripts/factory/prove.mjs` | exit code 0, all 15 lines pass |

The criteria of round 1 hold; the same tests ran again.

Verdict: **PASS**

## Review (round 3)

Reviewed `dccdcf5..1646cb1` (the later `9f60e81` changes one line of the ticket file). In a temporary clone I repeated the scenarios you named and added about 25 whole-path cases against the new code. I also ran the `run*`, `ticket` and `driver-step` tests with `LOOPSNAP_FACTORY_RUN` set (142 pass). I did not run `prove.mjs`, and did not merge or post anything.

**Findings of round 2**

| # | Result |
|---|---|
| 1 | Fixed. **(a)** Without a flag the driver stops with 22 before it starts Claude. With `--retry` it goes to implement, verify, review and ship. **(b)** The added row and the note are both kept. The ticket still ships, because only `Status: in-progress` sends it back; `docs/workflow.md` now says so. **(c)** The human's `BLOCKED` stops the run with 11, with and without `--retry`. |
| 2 | Fixed. The bold "High risk" attempt does not count, and the ticket stops at 14. |
| 3 | Fixed. Without `--retry` it stops with 22 and starts no Claude. With `--retry` the polish is skipped and the ticket ships. |
| 4 | Fixed. The remaining stops are named. |

**New findings**

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | minor | `scripts/factory/run.mjs`, `undoPolish` | **The undo writes to whatever branch the polish left checked out.** Reproduced with a polish that writes `BLOCKED` and leaves another branch, or a detached HEAD, checked out. The undo is committed there, then `repo.push` throws a plain `Error` and the run ends with an unexpected error. The ticket branch still says `BLOCKED`, so the next start and `--retry` both end with 11. It takes two broken instructions at once, nothing ships, and setting the status by hand repairs it. | Call `backToBranch()` at the start of `undoPolish`, and undo on the ticket branch. Add a test. |
| 2 | minor | `scripts/factory/run.mjs`, `attempt()`: `snapshot(step)` runs before `undoPolish` | **When GitHub does not answer right after a polish that wrote `BLOCKED`, the undo is never done.** `snapshot` asks GitHub and throws, so the run ends with 23. The next start takes the `BLOCKED` of the polish for the human's and ends with 11, also with `--retry`. A driver that dies before the undo leaves the same state. For that case the Risks say it "stops and asks", but for a `BLOCKED` it reports 11 and does not say who may have written it. | Remember in the state that an undo is due, and do it at the next start before `decide()`. At least say in `docs/workflow.md` that a `BLOCKED` after such a stop may come from the polish, and that `Status: in-review` with `--retry` goes on. |
| 3 | nit | `scripts/factory/run.mjs`, `undoPolish` | The undo puts back the whole ticket file. Text that the polish left uncommitted in it is lost, although the Risks say the driver "never throws work away". It is the polish's own text, and the retry writes it again. | Say "except in the ticket file". |

**Checked and in order**
- **The human's status after `--retry`**: `in-progress` and `planned` go to implement, `verifying` to verify, `todo` to plan. `shipped` goes on to ship, because the code still has its PASS and APPROVE. An unknown status stops with 20. After the human corrects it, one more `--retry` goes on.
- **Human edits**: none were lost in any run where the human wrote between two starts.
- **Driver dies inside the undo**: before the commit, the next start stops with 22 and `--retry` goes on. After the commit, it goes on by itself.
- **Failed push in `undoPolish`**: exit 23 with the undo committed. The next start goes on to ship.
- **Loops**: none found. Three failures lead to one `skipped` row, and polish does not start again after it.
- **Unverified or unreviewed code**: none got through. Code from three failed polishes was verified and reviewed, and a major in that review was fixed before the ticket shipped.
- **The driver's table**: a change by the polish is undone, and the retry goes on.
- **Scope**: `e2e/acceptance/**` is unchanged.

Findings 1 and 2 are minor because each needs two faults at once, both stop the run safely, and one edit of the status repairs them. They can be fixed now or become a follow-up.

**Not checked**: a polish by the real `claude`, and the proof runs. I rely on the verification section for those.

Verdict: **APPROVE**. Findings (blocker / major / minor / nit): 0 / 0 / 2 / 1.

### Answers to round 3
Findings 1 and 2 are right and stay open as T-F.11: a fix changes code and would need a fourth review. Until then `docs/workflow.md` says how to go on after such a stop. 3 is fixed in the Risks.

## Metrics
- Model: claude-opus-5-6
- Second review (`/security-review` or `/code-review`, high-risk tickets only): not needed
- Started / shipped: 2026-12-28 / 2026-12-28 (PR open)
- Review rounds: 3
- Findings (blocker / major / minor / nit): 0 / 2 / 10 / 2
- Acceptance scenarios run (passed / total): none for this ticket
- CI runs until green: 1
- Rescue interventions (count, reasons): 0
- Learning interventions (count, what): 0
