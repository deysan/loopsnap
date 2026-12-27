# T-F.7 — Playwright specs for the scenarios of Epics 1–4

Status: shipped
Lane: full
Branch: test/T-F.7-epics-1-4 (specs), docs/T-F.7-close (closing)
PR: [#126](https://github.com/deysan/loopsnap/pull/126)
Learning note: docs/learning/T-F.7-regression-net.md

## Roadmap entry
See `docs/roadmap.md → T-F.7`. The human added six points (2026-12-27); they are the acceptance criteria below. A PR on a `test/` branch may change only `e2e/acceptance/`, so this file, the board, the metrics and the learning note come in a second PR, after the human merged the first.

## Course findings
None: beyond the course. The scenarios were written from the course in their own epics.

## Plan

**Goal**: CI runs the approved scenarios of Epics 1–4, so a later change that breaks sign-up, sign-in, sign-out or route protection turns red.

**Scope**: `e2e/acceptance/epic-1.spec.ts` to `epic-4.spec.ts`, their helpers, and `checked-elsewhere.md` for the scenarios without a test.
**Out of scope**: the text of the scenarios, app code, the skills.

### Design
- One test per scenario, tagged with its ticket. All these tickets are shipped, so CI runs every test from the first day.
- Scenarios about a broken backend (A2.6, A2.7, A3.3, A3.10) use a second copy of the built backend on a free port. The other tests keep the normal one.
- A scenario that would stop or empty the database or the servers of the other tests gets a written reason and the name of what checks it.

### Acceptance criteria
1. Each scenario has a test tagged with its ticket, or a written reason; what a scenario expects does not change.
2. A difference between a scenario and today's app goes to the human as a question.
3. The check named in a written reason exists and checks the same thing.
4. The important tests are seen failing on a broken app; nothing of that is committed.
5. The whole e2e suite runs twice; flaky tests and the CI time are reported.
6. The PR changes only `e2e/acceptance/`, has an independent review and green CI, and waits for the human.

## Verification (round 1)

**59 scenarios = 52 tests + 7 written reasons + 0 open questions.**

| Epic | Scenarios | Tests | Written reasons |
|---|---|---|---|
| 1 | 17 | 17 | 0 |
| 2 | 9 | 4 | 5 (A2.1, A2.2, A2.3, A2.8, A2.9) |
| 3 | 15 | 13 | 2 (A3.4, A3.15) |
| 4 | 18 | 18 | 0 |

| Run | Result |
|---|---|
| Lint, types, Prettier, `guards` | pass |
| Whole e2e suite, first run | 240 passed in 8.4 min, none flaky |
| Whole e2e suite, second run | 240 passed in 8.6 min, none flaky |
| CI on the PR, run [52125683459](https://github.com/deysan/loopsnap/actions/runs/52125683459) | green, 240 passed (188 before), none flaky |

The two full runs were on the final version, at the same time, each in its own worktree with its own ports and database. Two earlier runs were stopped half-way without a failure, because the specs changed.

**CI time**: the 52 new tests take 28 s together. That is less than the difference between two runs, so the total shows no change:

| `checks` | Time |
|---|---|
| #125 | 8m27s |
| `main` after #125 | 8m54s |
| #126, with the new tests | 8m39s |
| `main` after #126, run [52140265192](https://github.com/deysan/loopsnap/actions/runs/52140265192): green, 240 passed | 8m01s |

| # | Evidence |
|---|---|
| 1 | ✅ The table above; `epic-1.md` to `epic-4.md` are unchanged |
| 2 | ✅ No difference found. A4.9 (a made-up cookie) says the page "may load"; today the visitor is sent to `/login`, because the home page asks the backend who the user is. The wording allows both, and the human agreed (2026-12-27) |
| 3 | ✅ `checked-elsewhere.md`. The CI steps and tests it names were opened and compared. A2.2 and A2.3 have **no automated check**. Both were run by hand on 2026-12-27 and passed. A2.3 is a new exception, accepted by the human |
| 4 | ✅ 19 faults, one at a time, in a throwaway worktree: every one turned its tests red, and all 52 were green after the last one was undone. The table is in [#126](https://github.com/deysan/loopsnap/pull/126) |
| 5 | ✅ The tables above |
| 6 | ✅ 9 new files, all in `e2e/acceptance/`; merged by the human as `cf5c950` |

What the tests do not show:
- A2.7 and A4.14 simulate the outage, because the other tests need the database and the backend. A4.14 was also tried by hand with the backend really stopped, with the same result.
- "Pages open without a session" turned only A4.5 red. A4.8 and A4.18 stayed green, because the home page also checks the session itself.
- No test names the table for verifications (A3.4). All four auth tables were seen by hand.

Verdict: **PASS**

## Review (round 1)

Reviewed `main...HEAD` (`ef11854`, `e277e4a`; 9 new files, all in `e2e/acceptance/`) by reading only. As instructed, I ran no tests, servers or containers, so whether the specs pass and how stable they are must come from your runs and CI. `epic-1.md` to `epic-4.md` are unchanged. The branch is `test/*`, so the "acceptance files changed" blocker does not apply.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | minor | `e2e/acceptance/checked-elsewhere.md:5` (also rows A2.2 and A2.3) | "`verify-change` runs it when a ticket touches that part" is not true. The skill has no such step. It walks scenarios by hand only "if there is only Markdown (epics 1–4)", and otherwise takes the results of the e2e run. These specs end the Markdown-only case, so after the merge nothing asks anyone to repeat A2.2 or A2.3. | Say here that no process repeats them today. List a `chore(factory)` follow-up: `verify-change` reads `checked-elsewhere.md`, and its "epics 1–4" line goes. That file cannot change in this PR. |
| 2 | minor | `e2e/acceptance/helpers/backend.ts:67-75` | The second backend uses the developer's database but not their uploads folder. `UPLOAD_DIR` is unset, so it defaults to `<temp>/uploads`. `StoriesCleanup` runs every hour on the hour in every backend. If the hour turns while this one is up, it can delete expired `story` and `upload` rows, then "delete" the photo in the wrong folder (`rm` with `force` succeeds). The real file stays with nothing pointing to it. It is rare and loses no live data, but it is a side effect on developer data. | Pass `UPLOAD_DIR: join(ROOT, 'uploads')` in `settings()`. That is right for the default folder. A custom one in the root env file would still differ, so note that in the comment. |
| 3 | minor | `e2e/acceptance/epic-1.spec.ts:211-215`, `:242-245` | In the second half of A1.9 and A1.12, "the form is not submitted" is barely proven. After a first submit the form validates on every change, so the expected error is already there before the click. `submitRefused` can then count requests before a wrong one would leave. The first submits are fine, because their error appears only after the click. | After the click, wait for something only the submit causes, such as focus on the first invalid field, then count. |
| 4 | minor | `e2e/acceptance/epic-4.spec.ts:233-238` | A4.9 does not change the expectation: "may load" also allows a redirect. But the comment says only "may load or not", and nothing in the diff says that the app now always goes to `/login` (`getSessionUser` in `apps/web/src/app/(app)/page.tsx`). The check is also weak if the page ever loads: `main` is visible at once, and the "no name or email" checks pass before late data arrives. | State today's behaviour in the comment and tell the human in the PR. Before the text checks, wait for a settled state: the sign-in form, or the loaded home page. |
| 5 | minor | `e2e/acceptance/checked-elsewhere.md:11` | The approved intro of `epic-2.md` names A2.1, A2.2, A2.8 and A2.9 as the scenarios that stay outside Playwright. A2.3 is not on that list. The reason given (fixed ports) is sound, but this is a new exception that the human has not approved yet. | Name A2.3 in the PR as an addition to the approved list. |
| 6 | nit | `e2e/acceptance/epic-4.spec.ts:281` | A4.12 says "any 8-character password"; `anything8` has 9. | Use an 8-character value. |
| 7 | nit | `e2e/acceptance/helpers/backend.ts:110-118` | `ended()` returns on process exit, not when its output is fully read, so the output checks of A2.6 and A3.3 could in theory miss the last lines. A process killed by a signal returns `null`, which passes `not.toBe(0)`. | Wait for the child's `close` event and expect exit code 1. |
| 8 | nit | `e2e/acceptance/helpers/backend.ts:81-85` | Cleanup depends on `finally`. If the Playwright worker is killed, the second backend and its temp folder stay behind, connected to the developer's database. | Also kill the child in a `process.once('exit')` handler. |
| 9 | nit | `e2e/acceptance/checked-elsewhere.md:14` | A3.4: creating the tables needs an empty database, but checking that all four exist does not. | Optionally, one test with the existing `query()` helper. It would close the "no test names the verifications table" gap. |

**1. Then/And lines**
- All 52 tests exist, one per scenario, and each tag matches its `Tickets:` line. All those tickets are `shipped`, so CI runs them.
- I found no Then/And line without an assertion, except the A4.15 part below. These are weaker than written, besides findings 3 and 4:
  - **A1.1**: "middle of the screen" is checked horizontally only.
  - **A1.3**: "nothing is cut off" is checked per element for headings, fields and the button. The description and link line have only the page-wide overflow check.
  - **A1.10, A1.13, A1.16**: "no field shows an error" is checked only if the user stays on the form. After a redirect home it holds by itself.
  - **A2.7, A4.14**: the failure is simulated. Both are declared in `checked-elsewhere.md`. I checked the A4.14 stand-in against the installed Next.js proxy code: it does answer 500 "Internal Server Error".
  - **A4.12**: the unknown-email step starts on a fresh page, not the same form. The reason is in the comment and makes the check stronger.
  - **A4.15**: "the form can be used again" is asserted on `/login` only. A4.14 shows it for `/signup` after a server error.

**2. Changed expectations:** none found. The only app behaviour to report is A4.9 (finding 4).

**3. `checked-elsewhere.md`**
- The CI steps named for A2.1, A2.8, A2.9 and A3.4 exist in job `checks` and do what the table says.
- `auth-flow.http.test.ts` covers sign-up, sign-in, session and sign-out on PostgreSQL, in several tests rather than one flow.
- There are 10 migrations, as stated.
- Not checked: the results of the runs by hand, and that the rules of `main` require `checks` (that setting is on GitHub).
- The one false claim is finding 1. The count is right: 52 + 7 + 0 = 59.

**4. Stability**
- Ports, container name and addresses come from `loadStack()`, so the main checkout and an extra worktree each reach their own stack.
- The copied backend finds no root env file and gets only the given settings.
- CI does not set `NODE_ENV=production`, so the auth library's production-only rate limit should not start.
- The start and stop limits (20 s each) fit inside the `test.slow()` timeout.
- A free port could be taken between picking and using it; the chance is very small.

**5. Side effects**
- Tests that need an account use fresh emails. A1.10 leaves a fixed `ada@example.com` account in the developer's database. The scenario requires that address, and a rerun handles it.
- `deleteSessionsOf` touches only the test's own user.
- For finding 2, see the table.

**Verdict: APPROVE**, on condition that your two full runs and CI are green. I recommend fixing 1 to 4 before the human reads the PR: 1 corrects a false statement in a file the human approves, and the others are small. 5 needs only a line in the PR.

APPROVE: 0 blocker, 0 major, 5 minor, 4 nit

### Answers to round 1
Findings 1 to 8 are fixed in `144cad8`. Finding 9 (a test that names the four auth tables) was optional and is a follow-up. The fixes were not reviewed again; both full runs, the faults and CI ran on the fixed version.

## Follow-ups
- `verify-change` still says that Epics 1–4 have only Markdown. It should read `checked-elsewhere.md`, so that A2.2 and A2.3 are repeated by hand when `docker-compose.yml` or the `dev` scripts change. Own `chore(factory)` PR, which waits for the human.
- Optional: one acceptance test that names the four auth tables (A3.4). It needs a `test/` branch and the human's merge.

## Metrics
- Model: claude-opus-5-6
- Second review (`/security-review` or `/code-review`, high-risk tickets only): not needed (tests only)
- Started / shipped: 2026-12-27 / 2026-12-27
- Review rounds: 1
- Findings (blocker / major / minor / nit): 0 / 0 / 5 / 4
- Acceptance scenarios run (passed / total): 52 / 52 of Epics 1–4 with a test; the other 7 are in `checked-elsewhere.md`
- CI runs until green: 1
- Rescue interventions (count, reasons): 0
- Learning interventions (count, what): 0
