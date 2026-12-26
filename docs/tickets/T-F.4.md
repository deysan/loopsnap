# T-F.4 — Autonomy review

Status: waiting-for-human-merge
Lane: full
Branch: docs/T-F.4-autonomy-review
PR: —
Learning note: docs/learning/T-F.4-autonomy-review.md

## Roadmap entry
See `docs/roadmap.md → T-F.4`. The Epic 9 gate has passed, so the human asked for the result in a new section of `docs/tickets/EPIC-12-report.md`.

## Course findings
None: beyond the course.

## Plan
**Goal**: the human can decide between HIGH and MEDIUM from numbers that were checked, and knows what they do not show.

**Scope**: the section in the Epic 12 report, this file, the learning note, the board, one metrics row. **Out of scope**: the improvements, the autonomy line in `CLAUDE.md`, corrections of old records.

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
