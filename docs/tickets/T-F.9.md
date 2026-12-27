# T-F.9 — Dashboard: open review findings

Status: in-review
Lane: full
Branch: chore/T-F.9-dashboard-findings
PR: —
Learning note: docs/learning/T-F.9-dashboard-findings.md

## Roadmap entry
- **When**: before the dashboard's numbers are used in an epic report or in T-P.2.
- **Build**:
  - `checkLog` in `scripts/factory/dashboard/read.mjs` reports a driver table without its `|---|` line, and a heading or header row that is nearly the driver's. Today the first attempt, or the whole table, silently drops out of the sums.
  - The trend bars take their maximum from the app's epics only, so that Epic F does not flatten them.
  - A malformed board row gives one problem, without "not on the board" for the correct files of that ticket.
  - The text for "no notices" says only what was checked: the epic sums, and which tickets are shipped.
  - `ship-ticket` runs `pnpm factory:dashboard` after it adds the metrics row, so that a malformed row is found in the same PR.
  - The number of CI runs is recorded instead of "see PR" (by the skill, or by the driver, which sees the runs).
- **Learn**: why a check that looks at the rows must also look at the frame of the table; a scale that hides the trend.
- **Done when**: each of the first four has a test that fails on the old code, and the next shipped ticket has a number in the CI column. The PR changes owned paths, so the human merges it.

## Course findings
None: beyond the course.

## Plan
### Goal
The dashboard says something wrong in no case that the review of T-F.3 found, and every new ticket records its CI runs as a number.

### Scope
- `scripts/factory/dashboard/read.mjs`, `page.mjs`, `summary.mjs` and their tests.
- The skills `ship-ticket` and `implement-ticket`, `docs/workflow.md → Metrics`.

### Out of scope
- The driver (`run.mjs`, `steps.mjs`, `ticket.mjs`, `claude.mjs`): the human decides about it after the pilot report.
- Filling in old "see PR" cells, except T-F.3, whose number is known.

### Design
**1. The frame of the driver's table** (`checkLog`). Behind the last `## Metrics`:
- the line under the header must be `|---|`; without it the first attempt is taken for that line;
- outside the driver's own table, a line that is nearly its heading, or a row with nine cells, is a problem. This finds a changed or lost heading and a second table (`readLog` reads only the last one). Other tables there have at most five cells today.
- One problem per file for the second rule, at its first line: the rest follows from it.

**2. Trend bars.** The longest bar is the highest value of the app's epics. Epic F shows its number without a bar: a bar cut off at 100% would look like a real value.

**3. A broken board.** `parseBoard` also returns the ids, or null when a row was lost, or an id is malformed or there twice. Without the ids nobody says "not on the board". A wrong status or epic name does not lose the id, so there the check stays.

**4. "No notices"** names what was compared: the sums of the epics, and which tickets are shipped.

**5. A malformed metrics row is found in its own PR.** `ship-ticket` runs `pnpm factory:dashboard` after it adds the row, before the commit.

**6. The number of CI runs.** The row is written before CI has run, and a commit afterwards would start CI again and drop an approval. So `ship-ticket` writes `1`: a PR is merged only when CI is green, so this is true unless a run fails. Whoever fixes a red run adds 1 in the commit of the fix. That rule is in `implement-ticket`, because the driver's `fix-ci` step follows that skill; the driver itself needs no change. A run that a newer push cancelled does not count.

### Tasks
- [x] 1. Tests for 1 to 4, seen failing on the old code
- [x] 2. The four fixes
- [x] 3. Skills and `docs/workflow.md`
- [x] 4. Learning note; the paragraph about open findings in the note of T-F.3

### Test plan
- `read.test.mjs`: no `|---|` line; heading with a space at its end, in other words, or lost; a second table of the driver; another table and a sentence about the steps behind the Metrics are fine; a board row with a missing cell, a wrong id and an id twice give exactly one problem in `readDocs`; a wrong status on the board still lets an unknown ticket be reported.
- `page.test.mjs`: a huge value of Epic F changes no bar of an app epic, and Epic F has no bar; the text without notices.
- By hand: copies of the real `docs/` with the two cases that the ship step of T-F.3 reproduced.

### Acceptance criteria
1. A driver table without its `|---|` line, or whose heading or header is nearly the driver's, stops the command with file and line.
2. The bars of the app's epics do not depend on Epic F.
3. One malformed board row gives one problem.
4. The text without notices claims only what was checked.
5. Each of 1 to 4 has a test that fails on the old code.
6. `ship-ticket` runs the dashboard after it adds the metrics row.
7. The metrics row of this ticket has a number in the CI column, and the skills say how it stays right after a red run.
8. The page builds from the real `docs/`.
9. No file of the driver changes.

### Risks
- A future table with nine columns behind the Metrics of a ticket stops the command. The message names the line; the rule can then look at more than the number of cells.
- The number of CI runs relies on a rule in a skill. A forgotten `+1` shows a better number than the real one.
- Rollback: revert the PR; nothing depends on it.

### Deviations from course
None: beyond the course.

## Verification (round 1)

### Commands
| Command | Result |
|---|---|
| `pnpm turbo run lint check-types test build` | pass, 18 of 18 tasks (16 from the cache: no app code changed); tests: scripts 820, backend 494, web 496, trpc 143 |
| `pnpm format:check`, `node scripts/ci/guards.mjs` | pass, no violations, no warnings |
| Migrations, `pnpm test:e2e` | not needed: no schema, app or user flow changed; Epic F has no acceptance scenarios |
| Scan of the diff | no secrets, disabled checks or new `any`; `e2e/acceptance` is unchanged |

### Damaged copies of the real `docs/`
| Damage | Old code | New code |
|---|---|---|
| `T-F.3.md` without the `\|---\|` line | exit 0, page written | exit 1, `T-F.3.md:250` |
| A space behind the driver's heading | exit 0, page written | exit 1, `T-F.3.md:248` |
| A typo in the id of T-11.1 on the board | three errors | one error, `progress.md:45` |

### Acceptance criteria
| # | Result | Evidence |
|---|---|---|
| 1 | ✅ | table above; `read.test.mjs`: "reports a table of the driver with …" (7 cases) |
| 2 | ✅ | `page.test.mjs`: "compares the bars of the app only with each other"; the real page in Chromium |
| 3 | ✅ | table above; `read.test.mjs`: "reports only the row with …" (3 cases) |
| 4 | ✅ | `page.test.mjs`: "claims only what was compared when there are no notices" |
| 5 | ✅ | before the fixes, 14 tests failed on the old code, at least one for each point. The case "a changed header" passed there already |
| 6 | ✅ | `ship-ticket`, step 5 |
| 7 | ✅ in the skills; the row itself comes with the ship step | `ship-ticket`, steps 5 and 6; `implement-ticket`, "Before coding", 4 |
| 8 | ✅ | `pnpm factory:dashboard`: exit 0, no notices |
| 9 | ✅ | in `scripts/factory/` only `dashboard/` changed |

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
