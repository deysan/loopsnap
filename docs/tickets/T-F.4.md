# T-F.4 — Autonomy review

Status: shipped
Lane: full
Branch: docs/T-F.4-autonomy-review
PR: [#124](https://github.com/deysan/loopsnap/pull/124)
Learning note: docs/learning/T-F.4-autonomy-review.md

## Roadmap entry
See `docs/roadmap.md → T-F.4`. The Epic 9 gate has passed, so the human asked for the result in a new section of `docs/tickets/EPIC-12-report.md`.

## Course findings
None: beyond the course.

## Plan
**Goal**: the human can decide between HIGH and MEDIUM from numbers that were checked, and knows what they do not show.

**Scope**: the section in the Epic 12 report, this file, the learning note, the board, one metrics row. **Out of scope**: the improvements (now T-F.6 and T-F.7) and the autonomy line in `CLAUDE.md`. Two old records were corrected after the decision.

**Acceptance criteria** (from the human's request)
1. Per epic, before and after the switch: tickets, rescues, findings by severity, review rounds, CI runs to green. "Unknown" where there is no number, never an estimate.
2. "Rescue 0" is compared with the ticket files, PRs and epic reports. Each problem found late, or by the human or their adviser, names a check that could have caught it.
3. The limits of the numbers are named.
4. A proposal with reasons and at most three improvements, none of them started.
5. An independent review of the numbers.
6. A marked place for the human's decision. No merge before it.

**Deviations from course**: none.

## Verification (round 1)
| # | Evidence |
|---|---|
| 1 | Sums by a script over the 49 rows of `docs/agent-metrics.md`, compared with the ticket files and the epic reports. CI runs from `gh run list` (547 runs) for every PR |
| 2 | Read: all epic reports, the bodies and reviews of all 123 PRs, T-F.2 and T-F.5; the other ticket files by search. The logs of the 7 red CI runs. The logs of all 189 green CI runs since the switch (173 with browser tests), for tests that passed only on the retry |
| 3, 4, 6 | The sections "What the numbers cannot show", "Proposal", "Three improvements" and "Decision on autonomy" |
| 5 | Review below |

Only documents change, so `pnpm lint`, `check-types`, `test`, `build` and `test:e2e` were not run locally. `e2e/acceptance/` is unchanged.

Verdict: **PASS**

## Review (round 1)

By the `code-reviewer` subagent on `1419a95`, shortened. Lines refer to the "Autonomy review" section of the Epic 12 report.

| # | Severity | Place | Finding |
|---|---|---|---|
| 1 | major | "When to go back to MEDIUM" | By the severity table of `docs/workflow.md`, past cases already meet the trigger (U+0000 answered 500: major; the picture address: blocker; #101 and #102 on a red `main`), and the report does not say so |
| 2 | major | "Proposal: keep HIGH" | One-sided. Missing against HIGH: the human often found what the agent's reviews had missed; red runs on `main` went from 0 to 3, all after merges by the App; #101 and #102 would have waited for a person. Two bullets contradict each other about red `main` |
| 3 | minor | "Numbers per epic" | "After HIGH: 31 tickets" is not 31 merges by the agent: 17 certainly, 5 by or for the human, 9 unknown |
| 4 | minor | #71 row, factory row | Left out: the review of #71 (1 blocker, 5 major, 5 minor, the last fix not reviewed again), and the findings on T-F.2 that come on top |
| 5 | minor | Problem tables | T-6.2 is missing: the agent stopped the human's running `pnpm dev` |
| 6 | minor | Improvement 1 | The present rule has held for 8 merges since #104, and a script that a skill asks for is also only text |
| 7 | minor | "Never done", improvement 3 | T-15.1 overlaps in part; A4.10–A4.18 have end-to-end tests; the work was in the "Done when" of T-4.3 |
| 8 | minor | Red runs on `main` | The run of #123 has finished, green: 3 of 84 |
| 9 | nit | Factory row | Hides one red run on #59 after its first green one |
| 10 | nit | A6.16 row | A6.12 had the same fault |

Recomputed by the reviewer, all matching: the table and totals from the 49 rows, the rates, CI runs to green for every ticket PR, reruns, red runs on `main`, the flaky run in 189 logs, the 59 scenarios, the model of the 7 serious findings. Not checked: the cause of the T-3.1 failures in their logs, the "Came with" column in git history, the ticket files outside a sample of 15, anything said only in chat.

Verdict: **CHANGES REQUESTED** (0 blocker / 2 major / 6 minor / 2 nit)

### Answers to round 1
All ten are right and fixed. For 1, the rule counts from the decision on, and the report names the past cases that meet it. For 6, the improvement now includes a hook rule against a direct `gh pr merge`; the 8 merges were checked one by one against the run before them.

## Review (round 2)

By the same reviewer on `3046a79`, shortened. All ten findings of round 1 are closed, and the new statements were checked against their sources.

| # | Severity | Place | Finding |
|---|---|---|---|
| 1 | minor | "Why still HIGH" | "No serious problem that a second look is known to have caught" is true only for app tickets: the hook problem was found on a green PR of T-F.2 |
| 2 | minor | "Past cases" | The caption schema was the human's code in a `· you build` ticket, so MEDIUM would not have changed that case |
| 3 | minor | "Against HIGH" | The missing second reviews are from the time of MEDIUM; the bullet does not say so |
| 4 | minor | Improvement 3 | "CI runs none of them" is too strong: A5.7 and A11.12 check route protection |
| 5 | nit | "Why still HIGH" | "Every time" is more than improvement 1 can promise: a merge through the API needs its own rule |
| 6 | nit | #71 row | "Then" gives an order that the PR does not record |

Verdict: **APPROVE** (0 blocker / 0 major / 4 minor / 2 nit), no third round needed.

### Answers to round 2
All six are right and fixed.

## Decision (2026-12-26)
The human keeps HIGH and accepts all three improvements; the full text is in the report. Done after the review, so the reviewer has not seen it: the decision block, the corrected records (T-3.1: 3 CI runs; T-12.1: 1 rescue) with the totals that depend on them, the point about using the app, and the tickets T-F.6 and T-F.7.

## Metrics
- Model: claude-opus-5-6
- Second review: not needed
- Started / shipped: 2026-12-26 / 2026-12-27, with the merge of #124 by the human
- Review rounds: 2
- Findings (blocker / major / minor / nit): 0 / 2 / 10 / 4
- Acceptance scenarios run: none for this ticket
- CI runs until green: 1
- Rescue interventions: 0
- Learning interventions: 0
