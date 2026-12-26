# T-F.6 — Merge gate on `main` and no hidden flaky tests

Status: shipped
Lane: full
Branch: chore/T-F.6-merge-gate
PR: [#125](https://github.com/deysan/loopsnap/pull/125)
Learning note: docs/learning/T-F.6-merge-gate.md

## Roadmap entry
See `docs/roadmap.md → T-F.6`. The human added six points for the plan (2026-12-27); they are the acceptance criteria below. The human approves and merges this PR. T-F.7 does not start before that.

## Course findings
None: beyond the course.

## Plan

**Goal**: the agent cannot merge on a `main` that is not green by forgetting a rule, and a test that passes only on the retry makes CI red.

**Scope**: `scripts/agent/merge-pr.mjs`, a rule in the guard hook, `failOnFlakyTests`, `ship-ticket`, the hands-on check at the epic gate, tests, docs.
**Out of scope**: changes to the ruleset or to `.github/workflows/`; guarding tools other than Bash; T-F.7.

### Design

**The script**: `node scripts/agent/merge-pr.mjs <PR number> [--fixes-red-main "<reason>"]`. It reads everything from GitHub, and the rules (`CLAUDE.md`, `CODEOWNERS`) from the head commit of `main`, not from the working copy. Any error or unknown answer means "refuse" (exit 1).

1. **The PR** is refused unless all of this is true:
   - open, not a draft, into `main`, no review requested and none that asks for changes;
   - every check that the ruleset of `main` requires has finished green on the PR's head commit. The list comes from the ruleset, so a check that never started counts as missing. A skipped `checks` is accepted only when the diff is documentation only (`isDocsOnly`), which is when `ci.yml` skips it.
2. **PRs that wait for the human** are refused. From the diff between `main` and the PR's head:

   | `CLAUDE.md` says | How the script sees it |
   |---|---|
   | Autonomy is not HIGH | the `Autonomy:` line on `main` |
   | Factory rules, acceptance scenarios | any path with an owner in `CODEOWNERS` (both paths of a rename) |
   | `· you build` ticket | the roadmap heading or `Lane:` of each ticket named in the title or branch |
   | Infra, production | tickets of epics 13, 14, 16 and B.10, `infra/*` branches, Terraform, Docker and hosting files |
   | Destructive migration | any statement in the changed migrations that is not on a short list of safe ones (changed after review round 1) |
   | Second review not recorded | the Metrics line of the ticket file |
   | `BLOCKED` or waiting for the human | `Status:` of the ticket file |

   A PR that changes more than `docs/` and names no ticket is refused too: the script cannot tell its lane.
3. **`main`**: ask GitHub for the head commit of `main`, then for the `CI` push runs of exactly that SHA.

   | Run of that commit | Result |
   |---|---|
   | finished, success | go on |
   | queued or running | wait, at most 30 minutes (`checks` may take 25), then refuse |
   | missing | refuse |
   | cancelled or skipped | refuse |
   | failed | refuse, unless `--fixes-red-main` |

   After every wait all steps run again from the start, because `main` or the PR may have moved.
4. **The exception** works only for a run that has failed. It needs a reason, prints it, and writes it to the PR as a comment before the merge; no comment, no merge. Steps 1 and 2 stay. A missing or cancelled run is not "red": that run has to be started again.
5. **Merge**: `gh pr merge --squash --delete-branch --match-head-commit <the checked SHA>`. Then the script asks GitHub whether the PR is really merged.

**The hook** reads each simple command with the parser of `scripts/hooks/shell.mjs` and refuses:
- `gh pr merge` in every form (`--auto`, `gh pr -R … merge`, after `cd … &&`, `sudo`, `env`, `xargs`, inside `bash -c "…"`, `eval`, `$(…)`);
- `gh api` with a method that writes to `…/pulls/<n>/merge` or `…/merges`. The same path with GET only asks whether the PR is merged, and stays allowed;
- `gh api graphql` when the command text calls `mergePullRequest(`, `enablePullRequestAutoMerge(`, `enqueuePullRequest(` or `mergeBranch(`.

Text in quotes, commit messages, heredocs, `grep` and the edit tools are not commands, so they pass.

**Ways around the hook that remain** (it stops a mistake, not an intention): a script file or `node -e` that merges; `curl` with the App's token; a `gh` alias; a command or address kept in a variable; text sent into `bash` by a pipe or a heredoc; a GraphQL query file written by an earlier command; tools other than Bash that run commands (Monitor). GitHub itself does not know this rule: the ruleset asks for the PR's checks and the owner's approval, not for a green `main`. Only the ruleset cannot be talked around.

**Other limits**: another merge can land in the seconds between the last look at `main` and the merge. The script that runs is the one in the working copy.

### Tasks
- [x] `scripts/ci/owners.mjs`: which paths have an owner, shared with `owners.test.mjs`
- [x] `scripts/agent/merge-pr.mjs` with tests
- [x] Hook rule with tests on both sides; replay the real commands of past sessions for false alarms
- [x] `failOnFlakyTests` in CI; prove it with a temporary test, not committed
- [x] `ship-ticket`, `CLAUDE.md`, `docs/workflow.md`, `docs/templates/epic-report.md`, `docs/architecture.md`
- [x] Learning note

### Test plan
- **`main`**: green; red; running and then green, red, or over the time limit; missing; cancelled; a green run of an older commit with a red or missing one on the head; `main` moves during the wait.
- **PR**: draft, closed, other base; a required check red, running, missing, skipped, from another app; an old cancelled run next to a new green one; a push during the wait; the merge names the checked SHA.
- **Human gates**: one test for each row of the table, and one ordinary PR that passes.
- **Exception**: no reason, red `main`, green `main`, cancelled `main`, PR's own checks red, comment fails.
- **Hook**: every blocked form above; reading (`gh pr view`, `gh pr checks`, GET on `/merge`, other GraphQL) and mentions (commit message, heredoc, `grep`, Write) pass.
- **Flaky**: a test that fails first and passes on the retry, in CI mode, with and without the setting.

### Acceptance criteria
1. The gate reads the CI run of the exact head commit of `main`. Missing, running, cancelled and failed are "not green"; a running one is waited for with a time limit.
2. The script merges only a PR that is not a draft and whose required checks are green, merges the commit it checked, and never a PR that waits for the human by `CLAUDE.md`.
3. The exception needs a flag with a reason, printed and written to the PR as a comment, and skips none of the PR's own checks.
4. The hook refuses `gh pr merge` (also `--auto`) and merges through `gh api`, REST and GraphQL. Reading and mentioning still work. The ways around it are written down.
5. `failOnFlakyTests` is on in CI only, proven with a temporary test.
6. Every epic gate has a short hands-on check by the human: 3 to 5 concrete things to try, written by the agent, in `docs/workflow.md` and the report template.
7. `ship-ticket` uses the script.

### Risks
- The gate refuses too much and work stops: the human can always merge on GitHub. Rollback: revert the PR.
- `failOnFlakyTests` makes some CI runs red that were green before. That is its purpose; 1 of 173 runs since 2026-12-20 would have been stopped.

### Deviations from course
None.

## Verification (round 1)

CI on `main` after #124: run [52022069157](https://github.com/deysan/loopsnap/actions/runs/52022069157) of `c7aa632`, the head of `main`, is green.

| Command | Result |
|---|---|
| `pnpm format:check`, `pnpm lint`, `pnpm check-types` | pass |
| `pnpm test` | pass: scripts 531, backend 494, web 496, trpc 143 |
| `pnpm build` | pass (from the cache: no app code changed) |
| `node scripts/ci/guards.mjs` | no violations, no warnings |
| `pnpm test:e2e`, whole suite | not run locally: no app code changed. CI runs it with the new setting |

| # | Evidence |
|---|---|
| 1 | ✅ `merge-pr.test.mjs → CI on main` (16 cases). On real data, read-only, 17 merged PRs judged as if they were open: `main` was "failed" before #101 and #102 and green before the other 15 |
| 2 | ✅ `→ the PR itself`, `→ humanGates`. On the same 17 PRs: #117 stops at its owned paths, #69 and #45 as `· you build`, #86 (Dependabot) because it names no ticket; the others pass. Run for real on #124, #116 (merged) and #118 (closed draft): refused, exit 1 |
| 3 | ✅ `→ --fixes-red-main` |
| 4 | ✅ `guard.test.mjs → merging a PR`: 39 blocked, 26 allowed, 9 known ways around it. All 2350 different shell commands of past sessions replayed: 45 blocked: 43 merges, and `gh pr merge --help` twice. That one stays blocked (`--help` can also be the value of `--body`); the message names `gh help pr merge`. 12 commands that only mention a merge pass |
| 5 | ✅ A temporary test, `expect(test.info().retry).toBe(1)`, run as in the CI step (`CI=1 pnpm test:e2e`, built apps, real servers): "1 flaky" with **exit 0** without the setting and **exit 1** with it. With `CI` unset the config gives `retries: 0, failOnFlakyTests: false`. The test was deleted and never committed, so this was not shown on GitHub's own runner |
| 6 | ✅ `docs/workflow.md → Hands-on check at the epic gate`, `docs/templates/epic-report.md → Try it yourself`, `CLAUDE.md → Epic gates` |
| 7 | ✅ `ship-ticket`, step 7 |

To see whether the tests notice a broken rule, 21 rules were broken one at a time in a copy. One went unnoticed at first: reading the rules from the PR instead of `main`. A test for it was added, and now all 21 are caught.

Not tried for real: a merge by the script. This PR waits for the human, so the first real merge comes with a later ticket. `e2e/acceptance/` is unchanged.

Verdict: **PASS**

## Review (round 1)

Scope checked:
- The full diff against `origin/main` (`c7aa632`).
- The live ruleset and the last 100 PRs, read-only.
- About 80 shell commands run through `mergesPullRequest`.
- `humanGates` run on all ten existing migrations and on hand-written SQL.

I did not run `merge-pr.mjs` against any PR. `e2e/acceptance/**` is unchanged.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | major | `scripts/agent/merge-pr.mjs`, `inspect()` (`pr.reviewDecision` check); `docs/tickets/T-F.6.md`, Design step 1 | **The review gate never fires in this repo.** `reviewDecision` is always empty here because the ruleset asks for 0 approvals. `docs/tickets/T-F.5.md:493` already says so ("`reviewDecision` says nothing in this repo"). I confirmed it: all 27 of the last 100 PRs that have a review show an empty value, including the approved owned-path PR #117. If the human presses "Request changes" on an ordinary ticket PR, the script reads `''` and carries on. The plan promises "no review missing or asking for changes". The tests pass only because the fake returns `CHANGES_REQUESTED`, which GitHub has not been seen to return here. I did not test whether GitHub itself would refuse such a merge. | Read the reviews themselves (`latestReviews` or `pulls/<n>/reviews`). Refuse when a reviewer's latest deciding review is `CHANGES_REQUESTED`. Consider refusing on an open review request too. Test with `reviewDecision: ''` plus such a review. |
| 2 | major | `scripts/agent/merge-pr.mjs`, `DESTRUCTIVE_SQL` | **Some destructive migrations pass the data-loss gate.** `humanGates` returned no reason for these valid PostgreSQL statements: `ALTER TABLE "post" DROP "caption"` and `… DROP IF EXISTS "caption"` (`COLUMN` is optional), `UPDATE "post" AS p SET …`, `UPDATE "post" p SET …`, `UPDATE ONLY "post" SET …`, `INSERT … ON CONFLICT DO UPDATE SET …`, `MERGE INTO …`. Drizzle writes `DROP COLUMN`, so generated SQL is caught. Hand-written backfills are the risky case, and an aliased `UPDATE` is common there. CLAUDE.md always leaves these to the human. | Turn the rule round, to match "unknown means refuse": allow only statements known to be safe (`CREATE TABLE/INDEX/TYPE`, `ADD COLUMN`, `ADD CONSTRAINT`, …) and refuse the rest. At least match any `UPDATE` that is not `ON UPDATE`, any `DROP` except constraint, index, default or not null, and `MERGE`. Add these statements to the tests. |
| 3 | minor | `scripts/agent/merge-pr.mjs`, second-review check in `humanGates` | The pattern accepts a line that contains `ran (` anywhere. `part 1 ran (…), part 2 not run yet` passes. T-F.2 was reviewed in two parts, so this form is realistic. | Refuse when the line also contains `not run`, `requested` or `pending`, or anchor the answer at its start. |
| 4 | minor | `scripts/hooks/shell.mjs`, `commandStart` and `ghApiWrites` | Some direct merges are neither blocked nor in the lists of known gaps: `timeout -s KILL 60 gh pr merge 5`, `timeout 1.5m gh …`, `env -C /tmp gh …`, `sudo --user agent gh …`, `setsid gh …`, `flock f gh …`, `watch "gh pr merge 5"`, `gh api -iX PUT …/pulls/5/merge`, and `bash <<EOF … EOF`. | Handle prefix options that take a value, add `setsid` and `flock`, and accept `X` inside a group of short flags. List what stays open in `shell.mjs` and `docs/workflow.md`, with a "does not see" test. |
| 5 | minor | `scripts/hooks/shell.mjs`, last `return` of `mergesPullRequest` (`/\/pulls\/$/`) | Honest writes are blocked with the merge message when the number is an unquoted `$(…)` and the method comes first: `gh api -X PATCH repos/o/r/pulls/$(…) -f title=x` and `gh api -X POST repos/o/r/pulls/$(…)/comments -f body=x`. The replay of past commands did not contain this form. | Limit the cut-off case to `PUT` or an unknown method (the REST merge is a `PUT`). Add both commands to the allowed list. |
| 6 | minor | `scripts/agent/merge-pr.mjs`, end of `mergePr` | If the merge succeeds but the following `gh pr view` fails (network, rate limit), the script prints `REFUSED` and exits 1 although the PR is merged. The agent may then skip the check of CI on `main` (`ship-ticket`, step 8). | Catch that error separately and say "the merge was sent, its result is unknown: check the PR". Add a test. |
| 7 | nit | `scripts/agent/merge-pr.test.mjs`, "lets every migration so far through" | The name says every migration, but the test reads three of ten. All ten do pass today. | Read the folder, or rename the test. |
| 8 | nit | `docs/learning/T-F.6-merge-gate.md`, diagram | It shows the PR's checks before the human gates. The code does the gates first. | Swap the two steps. |

Checked and found right:
- **`main` state**: it looks for the exact SHA, with `push` and `main` filters. Missing, cancelled and skipped runs are refused, and everything is read again after each wait.
- **Required checks**: they come from the ruleset and match by app id. The live ruleset has the shape the code expects. The skipped `checks` exception uses the same `isDocsOnly` as `ci.yml`.
- **Rules from `main`**: `CLAUDE.md` and `CODEOWNERS` are read from the head of `main`. Owned paths are refused even when approved, as `CLAUDE.md` wants.
- **Exception**: `--fixes-red-main` lifts only the rule about `main`, and there is no merge without the comment.
- **Refactoring of `shell.mjs`**: I found no regression in the write rules. The new `-u` handling closes a gap: `sudo -u agent rm …` is now seen as a write.
- **Known limits**: the race with another merge and the gates that leave no trace are written down honestly.

Verdict: **CHANGES REQUESTED**. Findings 1 and 2 let the script merge PRs that the plan and `CLAUDE.md` leave to the human.

CHANGES REQUESTED: 0 blocker, 2 major, 4 minor, 2 nit

### Answers to round 1
All eight are right and fixed, each with a test that names the reviewer's case.
1. The script reads the reviews themselves and refuses while somebody's latest decision is "changes requested", or while a review is requested. The field it used before is always empty in this repo; the test had invented a value for it.
2. The rule is turned round: a short list of safe statements, everything else waits for the human. All ten migrations so far pass.
3. A second review with a part "not run", "requested" or "pending" is not accepted.
4. All named forms are blocked now, except `bash <<EOF`, which is in the lists of known ways around.
5. The parser's two halves of `pulls/$(…)/merge` are put together again, so only a real merge is blocked. This also closes one of the known ways around (`-X PUT` after the address).
6. "The merge was sent, but its result is UNKNOWN", with what to do next. The script says "STOPPED" instead of "REFUSED".
7. The test reads the whole folder.
8. The diagram has the order of the code.

Checked again after the fixes: scripts 565 tests, lint, the replay of past commands (the same 45 blocked), the review data of #109, #117, #119 and #124 on GitHub.

## Review (round 2)

I reviewed commit `3169034`. I ran `humanGates` on 16 SQL samples and about 45 commands through the hook parser. I also read review data for #124 and #64, read-only, and ran four test files (merge gate, hooks, owners: 358 tests pass). I did not touch any PR or run `merge-pr.mjs`. `e2e/acceptance/**` is unchanged.

**Round 1 findings**

| # | State | Evidence |
|---|---|---|
| 1 | closed | `rejectedBy` reads the real reviews. A later comment does not clear a request for changes; an approval or a dismissal does. Open review requests are refused. The fields and states match GitHub's real answers for #124 and #64. |
| 2 | **not closed** | Every statement I named is refused now, but the new list can be passed in other ways: see finding 1 below. |
| 3 | closed | An answer with an open part is refused. |
| 4 | closed | All named forms are blocked, and `bash <<EOF` is documented and tested as a known gap. Rarer forms remain: finding 2. |
| 5 | closed | The honest `PATCH` and `POST` commands pass, and real merges are blocked. One leftover: finding 3. |
| 6, 7, 8 | closed | The unknown result has its own message and test, the test reads the whole migrations folder, and the diagram follows the code. |

**New findings**

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | major | `scripts/agent/merge-pr.mjs`, `unsafeStatement` and the last part of `SAFE_SQL` | **Destructive SQL still passes, including cases the round 1 version stopped.** (a) Drizzle's migrator splits a file at `--> statement-breakpoint`, so a statement there needs no `;`. This code deletes the marker and splits only at `;`, so two statements become one and only the first is judged. `CREATE INDEX "i" ON "p" ("id")`, marker, `DROP TABLE "post"` returns no reason. So does `ADD COLUMN`, marker, `UPDATE "post" p SET …`. (b) A comment after the comma hides the second action: `ALTER TABLE "post" ADD "a" text, -- note` followed by `DROP COLUMN "b";` passes, and so does the same with `/* n */`. The old pattern found `DROP TABLE` and `DROP COLUMN` anywhere, so these are regressions. Drizzle's generated files end each statement with `;`; the risk is hand-written migrations. | Split at the marker as well as at `;` (`sql.split(/--> statement-breakpoint\|;/)`). After removing whole-line comments, treat a statement that still contains `--` or `/*` as unsafe. That also covers a `--` line inside a string, which can hide a `DROP TABLE` today. Add these cases to the tests. |
| 2 | minor | `scripts/hooks/shell.mjs`, `PREFIX_OPTIONS_WITH_VALUE` and `ghApiWrites` | Still allowed and not listed as gaps: `time -f %e gh pr merge 5`, `time -o f gh …`, `sudo -p x gh …`, `sudo -h h gh …`, `sudo -nu agent gh …`, `env -S "gh pr merge 5"`, and `gh api -if x=y repos/o/r/merges` (a field flag inside a group). None is an everyday command. | Add `time: ['-f', '-o']` and sudo's `-p` and `-h`, and accept `f`/`F` in a group as `X` already is. Or add one line to the lists of gaps: "unusual options of a prefix command". |
| 3 | minor | `scripts/hooks/shell.mjs`, `commands.find(…)` in `mergesPullRequest` | The first `/merge` tail in the whole command is joined to every cut-off address. With two such addresses the result is wrong both ways. `gh api …/pulls/$(cat n)/merge; gh api …/pulls/$(cat n)/merge -X PUT` is **allowed**, although the second call merges. `gh api -X PATCH …/pulls/$(cat n) -f title=x && gh api …/pulls/$(cat n)/merge` is **blocked**, although it only edits and reads. | Look for the tail only between this command and the next `gh` command. Add both commands to the tests. |
| 4 | nit | `scripts/hooks/shell.mjs`, `RUNS_TEXT` | `flock /tmp/l git commit -m "gh pr merge 5"` is blocked, because every word with a space counts as a command. | For `flock`, read only the word after `-c`. |

Checked and found right:
- **Write rules of the hook**: no regression in 16 prefix forms. `sudo -s rm`, `env -C /x rm` and `timeout -k 5 60 rm` are seen as writes. `sudo -nu x rm` is missed, but `main` misses it too.
- **Everyday commands**: `watch -n 60 "gh pr checks 5"`, `timeout 600 gh run watch …` and reading `…/pulls/5/merge` still pass.
- **Safe list, strict side**: it refuses `ALTER "a" SET DEFAULT` without `COLUMN`, functions, and a leading `/* */` comment. That only sends more PRs to the human, which is the right direction.

Verdict: **CHANGES REQUESTED**. Finding 1 lets a migration that drops a table or column merge without the human, and the fix is small. Findings 2 to 4 can be fixed with it or listed as follow-ups.

CHANGES REQUESTED: 0 blocker, 1 major, 2 minor, 1 nit

### Answers to round 2
All four are right and fixed, with the reviewer's cases as tests.
1. A migration is split at Drizzle's marker as well as at `;`, and a comment inside a statement makes it unsafe. Comments are removed only in front of a statement, so a `--` line inside a string hides nothing.
2. The options of `time` and `sudo` and the grouped field flag are read. `env -S` is in the lists of known ways around.
3. A cut-off address is joined only with a tail before the next cut-off address.
4. `flock` reads only the word after `-c`.

## Review (round 3)

I reviewed commit `cfff64b`. I ran `humanGates` on 14 SQL samples and about 30 commands through the hook parser. The merge-gate, hook and owners tests pass (373), and Prettier is clean on the hook and agent scripts, `docs/workflow.md` and the ticket file. I did not touch any PR or run `merge-pr.mjs`. `e2e/acceptance/**` is unchanged.

**Round 2 findings**

| # | State | Evidence |
|---|---|---|
| 1 | closed | Every case I named is refused now: a statement without `;` before Drizzle's marker, an action hidden behind `-- note` or `/* n */`, and a `--` line inside a string before `DROP TABLE`. A comment in front of `DROP TABLE` or `UPDATE` does not hide it either. All ten existing migrations still pass. |
| 2 | closed | The options of `time` and `sudo` and the grouped field flag are read. `env -S` is listed as a known gap and tested. |
| 3 | closed | Both of my commands now give the right answer. One rare nested form remains: finding 1 below. |
| 4 | closed | `flock … git commit -m "gh pr merge 5"` passes. `flock … -c "gh pr merge 5"` and `flock … bash -c "…"` are blocked. |

**New findings**

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | minor | `scripts/hooks/shell.mjs`, `nextCut` in `mergesPullRequest` | A merge passes when the `$(…)` inside its address has a cut-off `…/pulls/` address of its own: `gh api -X PUT repos/o/r/pulls/$(gh api repos/o/r/pulls/$(cat n) --jq .number)/merge`. The search for `/merge` stops at the inner address. The form is unnatural, and the usual ones (`$(cat n)`, `$(gh pr list \| head -1)`, backticks) are blocked. | Add it to the lists of known gaps, or let `parseShell` keep an unquoted `$(…)` inside its word, as it does in double quotes. |
| 2 | nit | `scripts/agent/merge-pr.mjs`, `unsafeStatement` | A string that contains `;`, a new line and `--` can still hide an action: `ALTER TABLE p ADD a text DEFAULT ';\n-- ', DROP COLUMN b;` passes. It has to be written on purpose, so it is not a realistic mistake. | Treat a piece with an odd number of `'` as unsafe. |

Checked and found right:
- **Migration rule, strict side**: a comment inside a statement, a `;` in a comment, and a comment with Windows line endings are refused, although they are harmless. Such a PR goes to the human, which is the safe direction. A 50,000-line input takes milliseconds.
- **Write rules of the hook**: no regression in 12 `sudo`, `time` and `env` forms. `sudo -nu x rm`, which `main` misses, is now seen.
- **Everyday commands**: reading `…/pulls/5/merge`, `gh api --paginate` and `time pnpm test` still pass.

Still not proven, as the ticket says: a real merge by the script, and `failOnFlakyTests` on GitHub's own runner. Watch the first ordinary ticket that merges through the script.

Verdict: **APPROVE**. No blocker or major findings are open. Both new findings can be follow-ups. The human still approves and merges this PR, because it changes owned paths.

APPROVE: 0 blocker, 0 major, 1 minor, 1 nit

### Answers to round 3
Both are right. 1 is in the lists of known ways around, with a test. 2 is fixed as suggested, with a test. The reviewer has not seen these two small changes; the second one can only make the script refuse more.

## Metrics
- Model: claude-opus-5-6
- Second review: not needed
- Started / shipped: 2026-12-27 / 2026-12-27 (PR open, waits for the human)
- Review rounds: 3
- Findings (blocker / major / minor / nit): 0 / 3 / 7 / 4
- Acceptance scenarios run: none for this ticket; CI runs those of all shipped tickets
- CI runs until green: see PR #125
- Rescue interventions: 0
- Learning interventions: 0
