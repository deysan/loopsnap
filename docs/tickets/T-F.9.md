# T-F.9 — Dashboard: open review findings

Status: shipped
Lane: full
Branch: chore/T-F.9-dashboard-findings
PR: [#132](https://github.com/deysan/loopsnap/pull/132)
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

**6. The number of CI runs.** The row is written before CI has run, and a commit afterwards would start CI again and drop an approval. So `ship-ticket` writes 1 for the green run to come, because a PR is merged only when CI is green, plus the red runs so far (changed after review round 1). Whoever fixes a red run adds 1 in the commit of the fix. That rule is in `implement-ticket`, because the driver's `fix-ci` step follows that skill; the driver itself needs no change. A run that a newer push cancelled does not count.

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

## Review (round 1)

Reviewed `git diff origin/main...HEAD` against the plan. I did not repeat the suite, lint, types or build. I ran:
- `parseTicket` on ten variants of a driver table (two intact or harmless, eight damaged)
- the dashboard on the real `docs/`: exit 0, no notices
- the CI history of five PRs
- a read of the driver's step order, to check the new CI rule

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | major | `.claude/skills/ship-ticket/SKILL.md:30` (also `.claude/skills/implement-ticket/SKILL.md:13`) | The rule "CI runs to green is `1`, although CI has not run yet" is wrong in two real paths, and both make the number look better than it is. **(a) Ship runs a second time after a red run.** When `fix-ci` changes code, `run.mjs` (`finishStep`) sets `Status: verifying`. Then come verify, review and, from `in-review`, `ship` again. That fresh context is told to do steps 1 to 5, and step 5 says the value is `1`. Followed literally, it turns the `2` that `fix-ci` wrote back into `1`. The manual flow does the same when the fix goes through verify and review again. **(b) CI is red before the row exists.** Step 3 opens the PR and so starts CI. Step 4 can then wait a long time for the human's second review. If that run is red, `implement-ticket` says "No row yet: `ship-ticket` writes it", and ship writes `1`. This breaks acceptance criterion 7 ("how it stays right after a red run"), and `docs/workflow.md` says that this data must stay honest. | In step 5, say: "If the row already exists, keep its number. Otherwise write 1 plus the red `CI` runs that the PR already has (`gh run list --workflow CI --branch <branch>`; cancelled runs do not count)." In `implement-ticket`, "No row yet" can then stay. The driver needs no change. |
| 2 | minor | `docs/workflow.md:230` | "Every red run adds 1, in the commit that fixes it" does not cover a red run that no commit fixes, such as a broken runner or a red `main`. The driver has this path: `decide()` in `run.mjs` goes back to `shipped` when CI "may be green by now without a fix". The definition counts that run, but the procedure never records it. | Name the case. Either say that a red run without a fix commit is not counted, or say that it is noted in the PR and added by the next commit, if there is one. |
| 3 | minor | `scripts/factory/dashboard/read.mjs:271-290` | One damaged frame is still silent. If the last `## Metrics` line comes after the driver's table (the section was moved, or a second `## Metrics` was added), `parseTicket` returns 0 runs and no problem. I reproduced both cases. All attempts drop out of the sums, which is the failure this ticket is about. The old code did the same, and every ticket file today has exactly one `## Metrics`, so it does not block. | Report a second `## Metrics` line. For a moved section, also report an exact driver heading with its header between the last Verification or Review section and the Metrics. Add a test for each, or record a follow-up. |
| 4 | nit | `scripts/factory/dashboard/page.mjs:161-164` | "The records agree on which tickets are shipped" claims slightly too much. `findNotices` compares a ticket file only if it exists, so a ticket that is `shipped` on the board without a file gives no notice. No such ticket exists today. | Add a notice for a shipped ticket without a file, or leave it. |

**Checked, no finding**
- **Table frame:** a missing `\|---\|` line, a heading that is changed, indented or lost, a changed header and a second table are all reported once, with a line number. Rows without a border or with a space in front are also reported.
- **Board:** `ids` is null after a lost row, a wrong id or a duplicate, and all three users of the ids respect that. A wrong status or epic name keeps the check, as planned.
- **Trend:** the maximum comes from the app's epics only. Epic F shows its number without a bar, and the page explains why.
- **Tests:** they check behaviour through the public functions. The one case that already passed on the old code is stated openly in the verification.
- **Scope:** `run.mjs`, `steps.mjs`, `ticket.mjs`, `claude.mjs` and `e2e/acceptance/**` are unchanged. There is no course text, and no unrelated change.
- **Merge:** the PR changes `.claude/` and `scripts/factory/`, so it waits for the human's merge.

High risk: no. No auth, uploads, migrations, infra or Motion cost control.

Verdict: **CHANGES REQUESTED**

CHANGES REQUESTED: 0 blocker, 1 major, 2 minor, 1 nit

### Answers to round 1
All four are right and fixed.
1. Step 5 now counts: 1 for the green run to come, plus the red runs that the branch already has. So it gives the same number when it runs again, and a higher number that is already there stays.
2. Such a run is named in the PR, and the next commit adds it, if there is one.
3. Only the plan may quote the driver's table. Its heading in any other section in front of the last `## Metrics` is a problem, which covers both cases with one rule. The test failed on the code of round 1.
4. A shipped ticket without a file gives a notice. The test failed on the code of round 1.

## Verification (round 2)
Only what the fixes can affect; CI runs everything again on the PR.

| Command | Result |
|---|---|
| `pnpm turbo run lint test --filter=@repo/scripts` | pass, 822 tests |
| `pnpm format:check`, `node scripts/ci/guards.mjs` | pass, no violations, no warnings |
| `pnpm factory:dashboard` on the real `docs/` | exit 0, no notices |

The acceptance criteria hold as in round 1.

Verdict: **PASS**

## Review (round 2)

Reviewed commit `ddbb3e0` against the four findings of round 1. I ran the dashboard on the real `docs/` (exit 0, no notices) and the same ten variants of a driver table as in round 1. I did not repeat the tests, lint or format check.

**Findings of round 1**

| # | Severity | State | Evidence |
|---|---|---|---|
| 1 | major | closed | `ship-ticket` step 5 now writes 1 plus the red runs the branch already has, and a higher number stays. A second ship after `fix-ci` keeps the `2`. A red run before the row exists is counted. "No row yet: `ship-ticket` writes it" in `implement-ticket` is now correct. |
| 2 | minor | closed | `docs/workflow.md:230` names the red run that needed no commit: it is named in the PR, and the next commit adds it, if there is one. Without a next commit the row stays one too low, which is a stated choice. |
| 3 | minor | closed | A second `## Metrics` behind the table and a moved table each gave 0 runs and no problem in round 1. Both now give one problem with its line. The new test covers both cases. |
| 4 | nit | closed | `summary.mjs` gives a notice for a shipped ticket without a file, with a test. |

**New findings**

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | nit | `.claude/skills/ship-ticket/SKILL.md:30` | Step 5 counts all red runs of the branch, but `docs/workflow.md:230` counts only up to the first green one. If the run of step 3 is green and a later push is red, the skill gives 2 and the definition gives 1. The number is then too high, never too good. | Drop "up to and including the first green one" from the definition, or leave it. |
| 2 | nit | `scripts/factory/dashboard/read.mjs:278` | `isQuote` takes the nearest line above that starts with `## `, also inside a code block. By reading the code: a plan that quotes `## Metrics` together with the driver's heading would stop the command, although the file is right. The error is loud and names the line, and no ticket file does this today. | Leave it until it happens, or skip fenced blocks. |

**Checked, no finding**
- **Scope:** the driver files and `e2e/acceptance/**` are still unchanged on the branch.
- **Quoted table:** a driver heading directly in `## Plan` is still allowed, and every real ticket file passes.
- **Learning note:** it describes the new rule and why the first version was wrong.

Neither nit needs a change before shipping. The PR changes `.claude/` and `scripts/factory/`, so it waits for the human's merge.

High risk: no.

Verdict: **APPROVE**

APPROVE: 0 blocker, 0 major, 0 minor, 2 nit

### Answers to round 2
1. Right and fixed in the definition (one sentence, not reviewed again).
2. Right and left as it is: the error is loud, and no file does this.

## Metrics
- Model: claude-opus-5-6
- Second review (`/security-review` or `/code-review`, high-risk tickets only): not needed
- Started / shipped: 2026-12-28 / 2026-12-28 (PR open)
- Review rounds: 2
- Findings (blocker / major / minor / nit): 0 / 1 / 2 / 3
- Acceptance scenarios run (passed / total): none for this ticket
- CI runs until green: 1
- Rescue interventions (count, reasons): 0
- Learning interventions (count, what): 0
