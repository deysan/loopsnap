# T-F.3 — Factory dashboard

Status: shipped
Lane: full
Branch: chore/T-F.3-factory-dashboard
PR: [#130](https://github.com/deysan/loopsnap/pull/130)
Learning note: docs/learning/T-F.3-factory-dashboard.md

## Roadmap entry
- **When**: with T-F.1 or right after it, so the per-step tokens, cost and time it records are on the page. Before that, the human writes down in the Epic reports which questions about the factory they actually ask; the dashboard answers those.
- **Build**: `scripts/factory/dashboard.mjs` reads `docs/progress.md`, `docs/agent-metrics.md`, the ticket files (`Status:`, Metrics) and the epic reports, and writes one static page `docs/factory/dashboard.html` (git-ignored, or published with the case study). No server and no database. Shows: tickets by status and epic; the current ticket and step; review rounds and findings by severity; CI runs to green; rescue vs learning interventions per epic (trend); lanes; tokens, cost and wall time per ticket and per step (from T-F.1 data). Command `pnpm factory:dashboard`.
- **Learn**: observability for an agent pipeline: which signals show the factory is getting better (fewer rescue interventions, fewer review rounds, first-pass CI) and which are vanity numbers; why the data lives in the repo next to the work.
- **Commercial bar**: the parser fails loudly on a malformed metrics row (names the file and line) instead of skipping it; unit tests on fixture files.
- **Done when**: the page builds from the real `docs/` of the repo with one command and its numbers match the tables by hand check for one epic.

## Course findings
None: beyond the course.

## Plan

### Goal
One command, `pnpm factory:dashboard`, turns the records in `docs/` into one page that shows whether the factory is getting better, what is in work now, and what a ticket costs. A broken record stops the command instead of giving a wrong number.

### Which questions the page answers
The roadmap wants the questions that the human wrote in the epic reports. The reports hold none, so this plan takes those behind the autonomy review (T-F.4, Epic 12 report) and the roadmap's own list. Assumption; the human can correct it in the PR.

| Question | Section of the page |
|---|---|
| Does the factory need me less often? | Signals and trend: rescues per epic, learning interventions apart |
| Is the first result good? | Signals and trend: review rounds, blocker and major findings, CI green on the first run |
| What is in work, and what comes next? | Now |
| Where is the project? | Tickets by epic and status; shipped tickets by lane |
| What does a ticket cost, and which step costs most? | Driver runs, per ticket and per step |
| Can I trust these numbers? | Notices, and "not recorded" next to every number that has gaps |

### Scope
- `scripts/factory/dashboard.mjs`, `scripts/factory/dashboard/`, the root script `factory:dashboard`, a line in `.gitignore`, a short section in `docs/workflow.md`.

### Out of scope
- Publishing the page (T-P.2), a server, a database, calls to GitHub, JavaScript in the page.
- Changing old records. Before and after a change of autonomy: that was T-F.4.
- Every other file in `scripts/factory/`, and all other paths with a code owner. `ticket.mjs` is imported, not changed.

### Design

**Files** (all inside what `FACTORY_TICKETS` allows for T-F.3)

| File | Job |
|---|---|
| `dashboard.mjs` | Command: read, summarize, write the page, print its path. Exit code 1 with all problems when a record is malformed |
| `dashboard/read.mjs` | Text to records, with file and line for each problem |
| `dashboard/summary.mjs` | Records to the numbers of the page; pure functions |
| `dashboard/page.mjs` | Numbers to HTML; pure function that gets the time as an argument |
| `dashboard/fixtures/docs/` | A small `docs/` folder: two app epics, one factory ticket, one ticket in work, one driver table |
| `dashboard/*.test.mjs` | Tests next to each module |

Only Node built-ins, as in the other scripts. `readDocs(docsDir)` gets the folder, so tests and the command use the same path through the code.

```mermaid
flowchart LR
  B[progress.md] --> R[read.mjs]
  M[agent-metrics.md] --> R
  T[tickets/T-*.md] --> R
  E[tickets/EPIC-*-report.md] --> R
  R -- any problem --> X[list file:line, exit 1, old page stays]
  R -- records --> S[summary.mjs] --> P[page.mjs] --> H[docs/factory/dashboard.html]
```

**Reading rules.** Line ends are normalized first (`\r\n`). All problems are collected and reported together as `docs/agent-metrics.md:23: "Findings B/M/m/n" is "0/1", expected four numbers like 0/0/2/1`.

| Source | Taken | A problem when |
|---|---|---|
| `progress.md` | epic, id, title, status | wrong number of cells, id not like `T-4.3`, id twice, status not in the list at the top of that file (`BLOCKED: …` allowed), the epic cell does not fit the id, no table |
| `agent-metrics.md` | id, lane, dates, rounds, findings, CI runs, both kinds of interventions | header differs from the expected columns; not 13 cells (split on `|` that is not escaped as `\|`); id wrong, twice or not on the board; a cell breaks its rule below |
| `T-*.md` | `Status:` (with `field`), latest review verdict (`rounds`), driver table (`readLog`), all from `ticket.mjs` | no valid status; id not on the board; a driver row without 9 cells or with a cell among turns, minutes, tokens and estimate that is not a number; the table's heading after `## Metrics` but no rows read |
| `EPIC-<n>-report.md` | rounds, findings, rescue and learning counts from `## Agent process` | the section or one of the four numbers is missing; the epic is not on the board |

Any table row under the metrics header counts as a row, also one that does not start with a ticket id: a typo in the id must not hide it.

Rules for the cells of a metrics row (all 53 rows of today fit):
- Lane starts with `full`, `light` or `you build`; what follows a comma is a remark (`full, in parts`).
- Started and Shipped start with a real date `YYYY-MM-DD`.
- Rounds, rescue and learning start with a whole number, then the end or a space (`5 (3 + 2)`).
- Findings are exactly four numbers.
- CI starts with a whole number from 1 (`1 for each PR`), or is `see PR…` (**not recorded**), or `n/a…` (**no CI yet**). An empty cell is an error.

`readLog` turns a bad cell into `NaN` and an empty one into 0, and does not know line numbers. So `read.mjs` checks the raw cells of the same lines first. It looks for the heading behind the last `## Metrics`, as the driver does, because a plan may quote it.

**Numbers**
- Per epic: tickets shipped, rescues, learning interventions, rounds, findings by severity, CI green on the first run as "x of y recorded" with the count of not recorded.
- The epic comes from the ticket id, in the order of the board. Epic F has its own row and is not in the totals of the app, as in T-F.4: these tickets change the rules, not the app.
- Rates are per shipped ticket with a metrics row. No tickets: a dash, never 0 or `NaN`.
- An unknown value is never counted as 0 or as green. 31 of the 47 app rows say "see PR" for CI, so the page has to show the gap.
- Driver runs: every attempt counts, also a failed one, because it used tokens and time. Sums per ticket and per step, with the number of attempts and failed ones. Cost is labelled "estimate at list prices, not a bill"; attempts that the driver lost have cost 0 in the table, so a sum is a lower limit.
- Now: every ticket whose file exists and is not `shipped`. The next step follows from the status: `todo` and `analyzing` plan (or analyze), `planned` and `in-progress` implement, `verifying` verify, `in-review` review or, after APPROVE, ship; `BLOCKED` and `waiting-for-…` the human. The last row of the driver table stands next to it. It is what the files say, not a live view of a process.

**Notices** (the page is still written; the command prints them too)
- the sums of an epic differ from its report, with both numbers;
- the board and the ticket file disagree about `shipped`. Other differences are normal, because the driver moves only the ticket file while it works;
- a shipped ticket has no metrics row, or a ticket with a row is not shipped.

**Page**: one HTML file, CSS inside, no JavaScript and no request to anything (`Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'`). Every text from the files is escaped. Order: Now, Notices, Signals, Trend per epic, Tickets, Driver runs, Volume. "Signals" says for each number which direction is good. "Volume" (tickets, tokens) says that it shows size, not quality. Bars are inline SVG with the number as text beside them, so colour and shape never carry the value alone. Tables have captions and header cells; light and dark follow the system. An empty section says so ("No driver runs recorded yet").

**Command**: root `package.json` → `"factory:dashboard": "node scripts/factory/dashboard.mjs"`. Output `docs/factory/dashboard.html`; `/docs/factory/` goes into `.gitignore`.

No tables, API, env variables or ADR: the page is generated, and removing it costs nothing.

### Tasks
- [x] 1. Fixture folder `dashboard/fixtures/docs/`, small enough to add up by hand.
- [x] 2. `read.mjs`: board and metrics rows with their problems; tests, one per rule.
- [x] 3. `read.mjs`: ticket files, driver tables and epic reports (both wordings of the findings line); tests.
- [x] 4. `summary.mjs`: per epic, signals, lanes, now, driver runs; tests against sums written by hand.
- [x] 5. `summary.mjs`: the notices; tests.
- [x] 6. `page.mjs`: all sections, empty states, escaping; tests.
- [x] 7. `dashboard.mjs`, the root script and the `.gitignore` line; test of the command on the fixtures, good and broken.
- [x] 8. Run it on the real `docs/` and fix what the fixtures did not show.
- [x] 9. `docs/workflow.md`: how to run the page, what it reads, what stops it.

### Test plan
Vitest in `scripts/`. All expected numbers are written by hand in the tests, not computed with the code under test. Tests change a copy of the fixture text in memory or in a temporary folder.
- **Metrics**: a good row; escaped `\|` in Notes; missing cell; extra cell; findings with three numbers; empty CI; CI as words; impossible date; id twice; id not on the board; a row whose id has a typo; changed header; two broken rows give two problems with the right lines; `\r\n` gives the same result.
- **Board**: unknown status; `BLOCKED: reason`; id twice; no table.
- **Ticket**: no `Status:`; no driver table; a table quoted in the plan is not read; a word and an empty cell in a number column; a heading without rows.
- **Report**: both wordings; a missing rescue line.
- **Summary**: "see PR" and "n/a" are not green and not 0; Epic F is outside the totals; an epic without shipped tickets shows a dash; failed attempts count in tokens and time; next step for every status, `in-review` with and without APPROVE.
- **Notices**: each of the three kinds, and none for a clean fixture.
- **Page**: `<script>` and `&` in a title come out escaped; no `http` source, `<script>` or `NaN`; "not recorded" is visible; empty states.
- **Command**: writes the page and creates the folder; with a broken row exit code 1, `file:line` on stderr, an older page unchanged.

No browser test in the repo: the page is not part of the app. Verification opens the file once in Chromium with a temporary Playwright script, in light and dark, at desktop and phone width.

### Acceptance criteria
1. `pnpm factory:dashboard` builds `docs/factory/dashboard.html` from the real `docs/` with exit code 0 and prints the path. Git does not see the file.
2. A malformed metrics row stops the command with exit code 1, names file, line, column and value, and leaves an older page as it was. Several broken rows are all named.
3. The same holds for a malformed board row, ticket status, driver row or epic report.
4. The page shows tickets by status and epic, and shipped tickets by lane.
5. It shows each ticket in work with its status, next step and last driver step.
6. It shows per epic: rounds, findings by severity, CI green on the first run, rescue and learning interventions as two separate series.
7. It shows tokens, estimated cost and minutes per ticket and per step from the driver tables, failed attempts included.
8. A value that was not recorded is shown as such and is in no rate.
9. **Hand check of Epic 11** against `docs/agent-metrics.md` and its report: 7 tickets shipped (all full), 9 rounds, findings 1 / 1 / 20 / 14, 1 rescue, 0 learning, CI: 1 recorded (T-11.6 with 2 runs, so 0 of 1 green on the first run), 6 not recorded.
10. The driver rows of this ticket on the page match the table in this file.
11. No notice about an epic's sums: today all 13 reports agree with the table (checked while planning).
12. The page loads nothing from outside and has no JavaScript; text from the files is escaped.
13. Unit tests on fixture files cover the rules above; `pnpm lint`, `check-types`, `test` and `build` pass.
14. Among the paths with a code owner, only `scripts/factory/dashboard.mjs`, `dashboard.test.mjs` and `dashboard/` change.

There are no acceptance scenarios for Epic F.

### Risks
- **The page can stop working because of a record nobody looked at.** That is wanted. CI does not run it on the real `docs/`: a PR with only documents skips `checks`, so a broken row would make `main` red one PR later. Follow-up below.
- **Free text in reports.** A new wording breaks the reading of the four numbers; the error names the file and what was expected.
- **`ticket.mjs` changes its table.** The reading then stops with an error; the test with a table written by `appendLog` shows it in CI.
- **Numbers that look better than they are.** The agent writes its own metrics. The page says so once, next to Signals.
- Rollback: delete the files; nothing depends on them.

### Deviations from course
None: beyond the course.

### Follow-ups to suggest when shipping
- `ship-ticket` runs `pnpm factory:dashboard` after it adds the metrics row, so that a broken row is found in the same PR (skill, needs the human's approval).
- Record the number of CI runs instead of "see PR": without it the first-run rate rests on few tickets (same skill, or the driver, which sees the runs).

## For the human
<!-- only for `· you build` tickets: the parts the human writes, their files and tests, and pointers -->

## Review (round 1)
<!-- review-change: findings table · verdict -->

## Verification (round 1)

`origin/main` has no commits that this branch lacks.

### Commands
| Command | Result |
|---|---|
| `pnpm lint` | pass, 8 of 8 tasks (all from the Turbo cache, same inputs) |
| `pnpm check-types` | pass, 5 of 5 tasks (from the cache) |
| `pnpm test` | pass: scripts 806 (run now), backend 494, web 496, trpc 143 (these three from the cache) |
| `pnpm build` | pass, 4 of 4 tasks (from the cache) |
| `pnpm format:check` | pass |
| `node scripts/ci/guards.mjs` | pass, 1 warning: `package.json` got the script `factory:dashboard`; the PR body must say so |
| Migrations | not needed: no schema or migration changed |
| `pnpm test:e2e` | not needed: no app UI, auth, uploads or user flow changed; Epic F has no acceptance scenarios |
| Scan of the diff | no secrets, disabled checks or new `any`; `e2e/acceptance` is unchanged |

### Acceptance criteria
"Own count" is a separate throwaway Python script that adds up the Markdown tables without the code under test. "Broken copies" are copies of the real `docs/` with one edit each, run through the command.

| # | Result | Evidence |
|---|---|---|
| 1 | ✅ | `pnpm factory:dashboard`: exit 0, path printed; `git check-ignore` names `/docs/factory/`, `git status` clean |
| 2 | ✅ | Broken copies: two bad rows gave `agent-metrics.md:46` and `:52` with column and value; an id typo gave `:47`, a missing cell `:48`. Exit 1 each time, older page unchanged |
| 3 | ✅ | Broken copies: `progress.md:45`, `T-11.1.md:3` (status), `T-F.3.md:188` (a word, an empty cell), `EPIC-11-report.md:46`. Exit 1, older page unchanged |
| 4 | ✅ | 85 tickets, 53 shipped, as on the board; lanes 40 full / 8 light / 5 you build, equal to the own count |
| 5 | ✅ | T-F.3: `verifying`, next step `verify`, last step `implement: done (6.4 min)` |
| 6 | ✅ | All 14 epics with metrics rows equal the own count; rescue and learning are separate columns |
| 7 | ✅ | Per ticket and per step on the page; failed attempts are covered by the tests in `summary.test.mjs` (the real table has none yet) |
| 8 | ✅ | App CI: 11 of 13 recorded, 31 not recorded, 3 before there was CI, equal to the own count; epics without tickets show a dash |
| 9 | ✅ | Epic 11: 7 shipped (all full), 9 rounds, 1 / 1 / 20 / 14, 1 rescue, 0 learning, CI 0 of 1 with 6 not recorded; same in the table and in the report |
| 10 | ✅ | 2 attempts, 9.3 min, 65,551 output and 2,220,325 cached tokens, $3.90: the sums of the two rows below |
| 11 | ✅ | "Notices: None", with 13 reports read |
| 12 | ✅ | Chromium: 1 request (the file), 0 scripts, empty console; no URL in the source; escaping is covered by `page.test.mjs` |
| 13 | ✅ | The commands above; a copy of the metrics table with `\r\n` also builds |
| 14 | ✅ | Owned paths in the diff: only `scripts/factory/dashboard.mjs`, `dashboard.test.mjs` and `dashboard/` |

### Page in the browser
Opened with a temporary Playwright script outside the repo at 1440 and 390 px, light and dark. The page itself never scrolls sideways; on a phone the wide tables scroll inside their own box.
- `docs/tickets/assets/T-F.3-desktop-light.png`
- `docs/tickets/assets/T-F.3-mobile-dark.png`

Verdict: **PASS**

## Review (round 1)

Headless reviewer with Read, Grep and Glob only.

Summary: Read: the plan, the verification, the whole diff, ticket.mjs, the parts of run.mjs that write the driver's table, CODEOWNERS, the real board and metrics table, the "Agent process" lines of the epic reports, and the desktop screenshot. Checked by reading: - The parsing rules match the plan, and the summary keeps Epic F and unrecorded CI values out of the app's rates. - Epic 11 on the screenshot matches the metrics table and its report: 7 tickets, 9 rounds, 1/1/20/14, 1 rescue, 0 learning, CI 0 of 1 with 6 not recorded. - File texts are escaped by the `html` tag; the page has a strict CSP and no script. - An older page stays when a record is malformed, because nothing is written before all problems are collected. - Among the owned paths, only the dashboard files change. `e2e/acceptance/**` is unchanged, and the `package.json` script is the one that the plan names. - The tests use expected numbers written by hand and cover the rules in the test plan. There are no blocker or major findings. The three minor ones are a silent gap in the driver-table check, trend bars flattened by Epic F, and misleading follow-on errors after a broken board row. Not checked, because I could not run commands: the tests, lint, type check, build and guards (taken from the verification), the command on the real or broken docs, the page in a browser, and the mobile dark screenshot, which I did not open. I found the failure cases by reading the code and did not reproduce them. The page on the screenshot was built before the verify step was recorded, so I did not see the current three driver rows on a page.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | minor | scripts/factory/dashboard/read.mjs:257 | `checkLog` never checks the two lines under the driver's heading. `first = heading + 3` (like `findLog` in ticket.mjs) assumes a `\|---\|` line. If that line is lost, for example in a merge or a manual edit, the first attempt is taken for the separator: its tokens, minutes and cost disappear from every sum, and the command exits 0. `readTable` does check this line for the board and the metrics table. A second silent case: a heading that differs by one character, such as a trailing space, is not found by `lastIndexOf`, so line 260 returns early and the ticket shows no driver runs. Both contradict the header comment of this file ("never a value that was left out") and acceptance criterion 3. | Report a problem when `lines[heading + 2]` is not a separator line. Also report a line behind the last `## Metrics` that looks like the driver's heading or its `\| Step \| Result \|` header when no exact heading is found. Add a test for each. |
| 2 | minor | scripts/factory/dashboard/page.mjs:206 | The bars of the trend table are scaled to the maximum over all epics, Epic F included. On the real data Epic F has 4.50 blocker and major findings per ticket and 4.33 rounds, while the app epics have at most 1.00 and 1.80. In the committed screenshot the app's bars for these two signals are therefore short stubs (0.17, 0.25 and 0.29 are nearly the same sliver), so the trend that the section exists for is hard to see. It also lets Epic F influence how the app is shown, although the page says that it is never part of the app's numbers. | Take the maximum over the app epics only. Show Epic F without a bar or in its own small table, or clamp its bar at 100. Add a test that a large Epic F value does not change the bar width of an app epic. |
| 3 | minor | scripts/factory/dashboard/read.mjs:384 | `known` holds only the board rows that parsed. When a board row has a missing cell or a typo in its id, the real ticket is absent from the set. The command then also reports "T-1.2 is not on the board" for the correct row in agent-metrics.md and for line 1 of the correct ticket file (and "Epic N is not on the board" if it was the only row of its epic). docs/workflow.md tells the reader to fix the records that are named, so two of the three messages point at records that are fine. The tests miss it, because the command test breaks only a status on the board. | Skip the "not on the board" checks when the board itself had a row problem (pass `known = null`, as is already done for an unreadable board), and add a readDocs test with a malformed board row that expects exactly one problem. |
| 4 | nit | scripts/factory/dashboard/page.mjs:149 | With no notices the page says that the board and the ticket files "agree". The committed screenshot shows this while T-F.3 is `verifying` in its file and `todo` on the board (the Tickets table has only `shipped` and `todo`). The code allows that difference on purpose, so the sentence is not true. | Say what was checked, for example: "None: the epic sums match the reports, and the records agree on which tickets are shipped." |

High risk: no — A local, read-only report script that writes one git-ignored HTML file. It touches no auth, authorization, uploads, migrations, infrastructure or Motion cost control. The PR still waits for the human's merge, because `scripts/factory/` has a code owner.

Verdict: **APPROVE**. Findings (blocker / major / minor / nit): 0 / 0 / 3 / 1.

### Findings when shipping
The ship step changes only `docs/`, so all four stay open and go to T-F.9. Each one is right:
- 1: reproduced on a copy of the real `docs/`. Without the `|---|` line the `plan` attempt is missing (3 attempts and $4.10 instead of 4 and $5.94); with a space after the heading the page says "No driver runs recorded yet". Exit code 0 both times.
- 2 and 4: visible in the committed screenshot.
- 3: reproduced. A typo in the id of T-11.1 on the board gives three errors, two of them about correct files.

## Metrics
- Model: claude-opus-5-6
- Second review (`/security-review` or `/code-review`, high-risk tickets only): not needed
- Started / shipped: 2026-12-27 / 2026-12-27 (PR open)
- Review rounds: 1
- Findings (blocker / major / minor / nit): 0 / 0 / 3 / 1, all open: T-F.9
- Acceptance scenarios run (passed / total): none for this ticket
- CI runs until green: see the PR
- Rescue interventions (count, reasons): 0
- Learning interventions (count, what): 0

### Steps run by the driver
| Step | Result | Code | Model | Turns | Minutes | Output tokens | Cached tokens | Estimate, $ |
|---|---|---|---|---|---|---|---|---|
| plan | done | e3b0c44298fc | claude-opus-5-6 | 23 | 2.9 | 20439 | 1116737 | 1.84 |
| implement | done | 3c143d86aa67 | claude-opus-5-6 | 22 | 6.4 | 45112 | 1103588 | 2.06 |
| verify | PASS | 3c143d86aa67 | claude-opus-5-6 | 18 | 1.5 | 7423 | 397331 | 0.8 |
| review | APPROVE | 3c143d86aa67 | claude-opus-5-6 | 21 | 1 | 6302 | 361112 | 1.24 |
| ship | done | 3c143d86aa67 | claude-opus-5-6 | 19 | 1.5 | 8962 | 588973 | 0.83 |
