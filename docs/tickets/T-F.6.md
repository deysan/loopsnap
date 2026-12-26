# T-F.6 — Merge gate on `main` and no hidden flaky tests

Status: in-review
Lane: full
Branch: chore/T-F.6-merge-gate
PR: —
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
   - open, not a draft, into `main`, no review missing or asking for changes;
   - every check that the ruleset of `main` requires has finished green on the PR's head commit. The list comes from the ruleset, so a check that never started counts as missing. A skipped `checks` is accepted only when the diff is documentation only (`isDocsOnly`), which is when `ci.yml` skips it.
2. **PRs that wait for the human** are refused. From the diff between `main` and the PR's head:

   | `CLAUDE.md` says | How the script sees it |
   |---|---|
   | Autonomy is not HIGH | the `Autonomy:` line on `main` |
   | Factory rules, acceptance scenarios | any path with an owner in `CODEOWNERS` (both paths of a rename) |
   | `· you build` ticket | the roadmap heading or `Lane:` of each ticket named in the title or branch |
   | Infra, production | tickets of epics 13, 14, 16 and B.10, `infra/*` branches, Terraform, Docker and hosting files |
   | Destructive migration | SQL in the changed migrations that drops, deletes, rewrites or changes the type of data |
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

**Ways around the hook that remain** (it stops a mistake, not an intention): a script file or `node -e` that merges; `curl` with the App's token; a `gh` alias; a command or address kept in a variable; text piped into `bash`; a GraphQL query file written by an earlier command; tools other than Bash that run commands (Monitor). GitHub itself does not know this rule: the ruleset asks for the PR's checks and the owner's approval, not for a green `main`. Only the ruleset cannot be talked around.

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
| 4 | ✅ `guard.test.mjs → merging a PR`: 39 blocked, 26 allowed, 9 known ways around it. All 2350 different shell commands of past sessions replayed: 45 blocked, of them 44 real merges and one `gh pr merge --help`. That one stays blocked (`--help` can also be the value of `--body`); the message names `gh help pr merge`. 12 commands that only mention a merge pass |
| 5 | ✅ A temporary test, `expect(test.info().retry).toBe(1)`, run as in the CI step (`CI=1 pnpm test:e2e`, built apps, real servers): "1 flaky" with **exit 0** without the setting and **exit 1** with it. With `CI` unset the config gives `retries: 0, failOnFlakyTests: false`. The test was deleted and never committed, so this was not shown on GitHub's own runner |
| 6 | ✅ `docs/workflow.md → Hands-on check at the epic gate`, `docs/templates/epic-report.md → Try it yourself`, `CLAUDE.md → Epic gates` |
| 7 | ✅ `ship-ticket`, step 7 |

To see whether the tests notice a broken rule, 21 rules were broken one at a time in a copy. One went unnoticed at first: reading the rules from the PR instead of `main`. A test for it was added, and now all 21 are caught.

Not tried for real: a merge by the script. This PR waits for the human, so the first real merge comes with a later ticket. `e2e/acceptance/` is unchanged.

Verdict: **PASS**
