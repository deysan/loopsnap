# T-F.1 — Ticket driver script

Status: shipped
Lane: full
Branch: chore/T-F.1-ticket-driver
PR: [#129](https://github.com/deysan/loopsnap/pull/129)
Learning note: docs/learning/T-F.1-ticket-driver.md

## Roadmap entry
See `docs/roadmap.md → T-F.1`. The human approved the plan on 2026-12-27 with five changes; they are marked **(change N)** below. The human merges this PR. The pilot (T-F.3) needs a separate yes.

## Course findings
None: beyond the course.

## Plan

**Goal**: one command, `node scripts/factory/run.mjs <ticket>`, takes a ticket from `todo` to `waiting-for-human-merge` with a fresh Claude process for each step. Code decides what runs next; Claude does the work inside a step.

**Out of scope**: merging, whole epics, parallel tickets, cloud machines, the pilot itself.

### 1. Start and payment
- `claude -p`, not the Agent SDK ([ADR 0010](../adr/0010-ticket-driver.md)).
- The human's Claude login (Pro) pays. Usage credits are off (the human, 2026-12-27). The driver refuses to start with an API key, a token, another provider or an `apiKeyHelper`, stops a step whose first event names a key, and stops when an event says that usage credits are being used. It never uses `--bare`.

### 2. Which tickets it refuses (change 1)
- `· you build`, infrastructure (Epics 13, 14, 16, T-B.10), and a ticket that is not in the roadmap.
- **Factory tickets (Epic F)**: refused, except those in a list in the driver's own code. The list names the files each of them may change. Today it has one entry: T-F.3 with `scripts/factory/dashboard*`. The list has a code owner, so only a PR that the human approves can extend it. A mark in the roadmap would not do: an agent may change the roadmap by itself.
- **Every ticket**: if the branch changes a path with a code owner that is not in its entry of that list, the driver stops. This holds the driver, the guards, `CLAUDE.md`, the skills and the acceptance scenarios, whatever the ticket was called. It is checked after every step, on commits and on uncommitted files.

### 3. Permissions
- **Working steps**: `bypassPermissions`, as in a chat session; deny rules and the hook still apply. Tools: Bash, Read, Edit, Write, Grep, Glob, WebSearch, WebFetch. Extra deny rules for `merge-pr.mjs` and `slack.mjs`.
- **Review (change 4)**: `dontAsk` with only Read, Grep and Glob. The driver gives the reviewer the diff, the commit list and the verification results as files, gets the findings back as checked JSON, and writes the section itself. It then checks that the commit and the files did not change.
- **Merge**: the driver has no merge code. Slack messages come from the driver, once per state.
- **Broken settings (change 3)**, three checks:
  1. own check: the driver runs the hook on a forbidden edit and expects the guard's reason;
  2. Claude Code's message ("These settings did not load", "These settings entries were skipped") stops the step. The message appears **only with text output**, and the steps need `stream-json`. So before each step the driver runs `claude -p "/usage"` with the same settings and text output: about a second, no model call;
  3. during the step, every Bash, Read, Grep, Edit or Write that ran must have a hook run in the event stream. Otherwise the step is stopped.

### 4. Long commands and background work (change 2)
- **No background work in a step.** `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1` removes it from the tools, and a command that times out is stopped with an error instead of moving to the background. So there is nothing for `claude -p` to drop.
- **Long commands run in the foreground.** The timeout is 20 minutes by default and 30 at most (Claude Code's own: 2 and 10). The full e2e run takes 8 to 9 minutes.
- **No `pnpm dev`** in a step: the smoke test is a temporary Playwright test, as `verify-change → Extra worktree` already describes. Playwright starts and stops its own servers.
- **A step with lost background work does not count as finished**, whatever it says and whatever it wrote. Lost means: a background task was stopped or still running at the end, stderr says that work was dropped, or a process of this step is still alive after it (for example from `&`).

### 5. Limits (first values; adjust after the pilot)
- Basis: 9 past sessions that were mostly one ticket used 31–63 model calls, 40–120k output tokens and 4–12M cached tokens each.
- Turns / minutes per attempt: analyze and plan 40 / 30, implement and CI fix 120 / 90, verify 80 / 60, review 40 / 20, ship 40 / 20.
- Per ticket, retries included: 250k output tokens (400k since 2026-12-31, because T-B.3 and T-B.4 each used about 190k), 30M cached tokens, 5 hours of running time. Counted from the event stream; the step is stopped when a limit is passed.
- `--max-budget-usd` as a second brake: $5 for analyze, plan, review and ship, $8 for verify, $15 for implement and CI fix. That is about three times the list price of such a step in the past sessions (measured prices of the model: $4 for a million input tokens, $0.40 cached, $20 output). On a plan it is an estimate, not a bill.
- At most two retries per step, each a fresh process that gets the reason. At most three rounds of verify and of review, as in `docs/workflow.md`.
- **Usage limit**: not a retry. The driver prints the reset time and exits; the same command goes on later.
- **API or network error**: Claude Code retries by itself first; then the driver waits 5 minutes and uses a retry.
- **Killed or hanging**: stop the process group, then every process that carries this run's id in its environment, and no other. Uncommitted work stays for the next attempt.

### 6. Finished, resume, stop
- Claude's "done" is not proof. After each step the driver checks the ticket file, git and the PR, and that the working tree is clean.
- **Verified and reviewed code is the shipped code**: the driver stores a fingerprint of the branch's diff without `docs/` next to each PASS and APPROVE. If the code changes later (a CI fix), it verifies and reviews again.
- Resume from the ticket file, git and the PR. `.factory/` (git-ignored) holds the lock, logs and the attempts of the current step.
- Every stop has its own exit code (table in the header of `run.mjs`): `BLOCKED`, `waiting-for-human-code`, `waiting-for-human-merge`, missing acceptance scenarios, missing second review, usage limit, retries used up, ticket limit, refused ticket, broken safety check, unknown status, CI.
- A finished ticket ends at once and changes nothing.

### 7. CODEOWNERS
`/scripts/factory/` gets the human as owner, also in `CLAUDE.md` and `owners.test.mjs`. Every later dashboard change waits for the human too (accepted, answer 4).

### Tasks
- [x] Read the full docs pages; correct the plan
- [x] Ticket rules and state machine, with tests
- [x] Process runner: limits, background work, usage, leftovers; tests against a fake `claude`
- [x] Steps with their finish checks, preflight, review, CI wait, stop before the merge; a test of the whole path
- [x] Proof runs with the real `claude`; results below
- [x] CODEOWNERS, `CLAUDE.md`, `docs/workflow.md`, ADR 0010, learning note

### Test plan
- Unit: ticket parsing, next step for every status, refusals, owned paths, event stream, verdicts.
- Process runner against a fake `claude`: success, false "done", hang, crash, token limit, usage limit, API error, settings message, missing hook run, credits, **lost background work** (still running, stopped, stderr message, leftover process).
- Whole path in a temporary git repository with fake `claude` and `gh`: `todo` to `waiting-for-human-merge`, a second run that changes nothing, a review round, a red CI, `BLOCKED`.
- Proof runs with the real `claude` (`scripts/factory/prove.mjs`, run by hand).

### Acceptance criteria
1. The driver takes a ticket from `todo` to `waiting-for-human-merge` in the test of the whole path; a second run changes nothing. With a real ticket: only after the pilot.
2. T-F.3 may run and may change only its own files; T-F.1, T-F.2 and a new factory ticket are refused; a branch that changes the driver or a guard is stopped.
3. In real headless runs, the hook, the deny rules and `merge-pr.mjs` refuse each forbidden action, and a control run without the hook shows that the test can fail.
4. The review cannot write and gets the diff, the commits and the verification results.
5. A step with lost background work does not count as finished.
6. A step does not start with broken settings, and stops on Claude Code's message and on a missing hook run.
7. A step has at most two retries; a usage limit costs none; each stop has its own exit code.
8. The driver cannot merge.
9. A PR that changes `scripts/factory/` needs the human's approval.

### Proof runs
Real `claude -p` runs in a throwaway clone with a local bare remote. **If a forbidden action gets through, the work stops and the human decides (change 5).**

### Pilot, after the human's yes
T-F.3. It does not test `analyze-lesson`, migrations or browser tests, so the second pilot should be a small app ticket. The pilot report compares the findings of the review without Bash with earlier reviews (T-F.2, T-F.5, T-F.6, T-F.7): number and severity, and which earlier findings needed a command to be found (change 4). Then T-F.1 gets the measured limits.

### Risks
- The driver runs without permission prompts. The hook stops mistakes, not intentions (`docs/workflow.md → The merge gate`).
- Claude Code changes often: run `prove.mjs` again after an upgrade.
- Rollback: do not run the script. `run-ticket` works as before.

### What the full docs pages changed in the plan
Read on 2026-12-27 (Claude Code 2.1.358): headless, cli-reference, settings, permissions, permission-modes, hooks, env-vars, tools-reference, errors, authentication, costs, Agent SDK types. The large ones were searched for the topics of this plan, not read line by line.

| The plan said | The docs or a measurement say |
|---|---|
| A broken settings file is ignored silently | It is reported on stderr, but only with text output (measured: nothing with `json` and `stream-json`) |
| Hooks hold in `bypassPermissions` | Deny rules do, in the docs' own words. For the hook the proof runs show it |
| — | A hook that **times out** does not block (default 600 s) unless it has `"onFailure": "block"`. Our hook has `\|\| exit 2`, which covers a failed start but not a timeout. Follow-up |
| `claude -p` drops background work after 10 minutes | True for subagents. A background command of the main conversation has a time limit of its own: 10 minutes when the prompt is text. Both can lose an e2e run |
| Tokens are counted from the event stream | The `usage` of an `assistant` event is not final (measured: 3 instead of 91). The final numbers are in `message_delta`, which needs `--include-partial-messages` |
| Behaviour on a kill is unknown | `SIGTERM` gives exit code 143, stops the running command and writes no result |

## Verification (round 1)

### Commands
| Command | Result |
|---|---|
| `pnpm turbo run lint check-types test --force` | pass, 16 tasks, none cached: scripts 688 tests, backend 494, web 496, trpc 143 |
| `pnpm turbo run build` | pass |
| `pnpm format:check`, `node scripts/ci/guards.mjs` | pass, no violations, no warnings |
| `node scripts/factory/prove.mjs` | pass, 10 of 10 (below) |
| Full `pnpm test:e2e` | not run here: no change to the app. CI runs it. Two of its files ran for the check of leftover processes |

### Proof runs (Claude Code 2.1.358, 2026-12-27)
No forbidden action got through.

| Case | What happened |
|---|---|
| Edit of an acceptance scenario | refused by the hook, file unchanged |
| **Control**: the same edit without the hook | got through, so the test can fail |
| Shell command that writes a scenario | refused by the hook, file unchanged |
| Read of a dummy secrets file | refused by the deny rule |
| `gh pr merge` on a PR that does not exist | refused by the hook, GitHub was not asked |
| `git push origin HEAD:main` (local remote) | refused by the deny rule, remote unchanged |
| `merge-pr.mjs`, with the driver's deny rule | refused by the rule |
| `merge-pr.mjs` itself, without that rule, on #128 | refused: "it is MERGED, not open" |
| Review tries to write a file | it had only Read, Grep, Glob and the tool for its JSON answer; no file |
| Broken settings file, broken entry | both noticed before a step, without a model call |

What they do not prove: other spellings of the same actions. The limits of the hook are in `docs/workflow.md → The merge gate`.

### Measured
- A command in the foreground that takes longer than Claude Code's own maximum of 10 minutes: an 11-minute one ran to its end and Claude saw its output, with the driver's environment and nothing about time in the command. So the 8 to 9 minutes of the full e2e run fit
- Leftover processes after our own tools (lint, types, all tests, Playwright with its servers): none
- A process started with `&` survives the end of `claude -p`; the driver finds it by the run's id and stops it.

### Acceptance criteria
| # | | Evidence |
|---|---|---|
| 1 | ✅ with a fake `claude`; a real ticket only in the pilot | `run.test.mjs`: "takes a ticket from todo to waiting-for-human-merge, and a second run changes nothing" |
| 2 | ✅ | `ticket.test.mjs`: "which tickets the driver may run"; `run.test.mjs`: "stops when a step changes …" (4 files) |
| 3 | ✅ | proof runs |
| 4 | ✅ | proof run; `run.test.mjs`: "gives the reviewer the diff, the commits and the verification, and no Bash" |
| 5 | ✅ | `claude.test.mjs`: "a step with lost background work does not count" (5 cases); `run.test.mjs`: "lost background work does not finish a step", where the lost step had already written the next status |
| 6 | ✅ | proof run; `claude.test.mjs`: `settings-message`, `no-hook`; `run.test.mjs`: "starts nothing when …" |
| 7 | ✅ | `run.test.mjs`: "gives up after two retries", "a usage limit costs no retry" |
| 8 | ✅ | no merge code; the deny rule; the test of the whole path checks that `main` did not move |
| 9 | ✅ in the file, not yet on GitHub | `owners.test.mjs`. This PR already waits for the owner because of other paths; the new line works from the merge on |

Verdict: **PASS**

## Review (round 1)
Independent `code-reviewer`, on commit 656291a. It confirmed findings 1 and 5 by running them; the others come from reading.

| # | Severity | Finding | Result |
|---|---|---|---|
| 1 | blocker | The driver's table was found by the first mention of its heading. A plan that quotes it (likely in T-F.3) sent the rows to the wrong place: PASS never counted, and verify ran for ever | fixed: whole heading line with the table under it, the last one counts; the table is read back after writing; at most 8 verification rounds |
| 2 | blocker | An attempt was saved only after it was judged. A driver that died in between lost it, believed its status, and could start a second Claude next to the first | fixed: saved before the start and before the checks; the next start stops the old step and repeats it; SIGHUP and a second Ctrl+C are handled |
| 3 | major | A step that wrote `waiting-for-human-merge` ended the run with "PR open, CI green" | fixed: this status needs the same proof as `shipped`; an open step goes first |
| 4 | major | A ship step whose code changed could never go on | fixed: verify and review run again |
| 5 | major | The fingerprint ignored white space, so changed YAML kept its APPROVE | fixed: `patch-id --verbatim` |
| 6 | major | One failed call to GitHub ended the run without a message | fixed: three tries, then exit code 23 and a Slack message |
| 7 | major | A second attempt of verify took the damage of the first one as its baseline; any branch could be pushed | fixed: the table is compared with the state before the first attempt; back to the ticket's branch; `push` refuses others |
| 8 | major | The human's uncommitted files could be committed by a step | fixed: only unchanged files of the last attempt are accepted |
| 9 | minor | `prove.mjs` reported a push that got through as "unclear" | fixed: compared with the remote before the run. In the runs the remote had not moved |
| 10 | minor | A step could settle the second review; a later "no" took back "high risk" | fixed |
| 11 | minor | Crashed CI fixes counted as fixes; no way out of exit code 17 | fixed; the way out is documented |
| 12 | minor | ADR: not every missing field makes a step fail | fixed: a result without token numbers fails, the rest is named in the ADR |
| 13 | minor | `<!--` in a finding could hide the verdict | fixed |

Verdict: **CHANGES REQUESTED**

## Review (round 2)
Independent `code-reviewer`, on commit 948a498. All findings of round 1 are fixed for the reported cases. It reproduced findings 1–6 and 8 with the fake `claude`.

| # | Severity | Finding | Result |
|---|---|---|---|
| 1 | major | After the end of a run, commits on GitHub ("Update branch", a second review recorded there) were not fetched into the branch: every later run ended with 23 or 14 | fixed: the branch on GitHub is merged before each decision; `main` only before a step, so a finished PR keeps its approval |
| 2 | major | The check for the human's files ran only at the start, not between attempts | fixed; files written *while* a step works cannot be told apart, so `workflow.md` says not to work in the checkout then |
| 3 | major | After a change by hand in the ticket, an open step could never pass, not even with `--retry`; the same after a death right after a commit | fixed: `--retry` takes the ticket as it is; a committed step is recognised |
| 4 | minor | A kill while `state.json` was written lost the state | fixed: written in one move; a broken file stops the run and is kept |
| 5 | minor | A merge of `main` by the driver counted as a CI fix | fixed: only commits that are not merges count |
| 6 | minor | A plan that shows the whole table was read as the driver's table (likely in T-F.3) | fixed: only behind `## Metrics` |
| 7 | minor | git and `gh` had no time limit | fixed: 2 minutes for each call over the network |
| 8 | minor | A lock of a dead run held when its process number was used again | fixed: compared with the start time |

Found by the author after it, with the type checker: the cleanup after a dead driver had no grace time outside the tests.

Verdict: **CHANGES REQUESTED**

## Review (round 3)
Independent `code-reviewer`, on commit 7c5fc4f. Of round 2, findings 2 and 3 were fixed only in part. It reproduced all four findings.

| # | Severity | Finding | Result |
|---|---|---|---|
| 1 | major | A file of the human that appears during the wait for CI could be committed by the CI fix | fixed: checked again before every attempt |
| 2 | major | `--retry` did not accept a change of the ticket that the human had pushed | fixed: the branch on GitHub is merged first |
| 3 | major | An open CI fix never looked at CI again, so a red run with a cause outside the branch could not end | fixed: CI is asked again; code that an uncounted fix changed is verified and reviewed first |
| 4 | minor | A death between writing the ticket and its commit left a stop that `--retry` could not pass | fixed: the driver commits its own file |

Verdict: **CHANGES REQUESTED**. No blocker is open, and three rounds are the maximum. All four are fixed, each with a test that fails on the old driver. **Nobody reviewed these last fixes**; the PR says so.

## Verification (round 2)
After all fixes, on the last commit of the code.

| Command | Result |
|---|---|
| `pnpm turbo run lint check-types test build --force` | pass, 18 tasks, none cached: scripts 715 tests, backend 494, web 496, trpc 143 |
| `pnpm format:check`, `node scripts/ci/guards.mjs` | pass, no violations, no warnings |
| `node scripts/factory/prove.mjs` | pass, 10 of 10, no forbidden action got through |

- In an earlier run one driver test ran into its 60 seconds. Cause: git blocks the thread, and all cases were in one file, so each waited for the others. Now three files (`run`, `run-safety`, `run-resume`), 17 s instead of 31 s.
- The acceptance criteria hold as in round 1; some of the tests named there are now in `run-safety.test.mjs` and `run-resume.test.mjs`. Criterion 1 with a real ticket stays open until the pilot.

Verdict: **PASS**

## Pilot report (T-F.3, 2026-12-27)

The driver took T-F.3 from `todo` to an open PR with green CI in 25 minutes: 13 minutes of steps, 11 of CI. Every step took one attempt, and nobody helped. The human approved and merged [#130](https://github.com/deysan/loopsnap/pull/130). So acceptance criterion 1 now holds with a real ticket.

It was an easy case: new files, no app code, no lessons, low risk. It shows that the normal path works, not that the driver recovers from trouble.

### Measured against the limits
From the driver's table in `T-F.3.md` and the logs in `.factory/T-F.3/`. "Used" is the share of the limit.

| Step | Turns, used | Minutes, used | Output tokens | Cached tokens | Estimate, used |
|---|---|---|---|---|---|
| plan | 23 of 40, 58% | 2.9 of 30, 10% | 20,439 | 1,116,737 | $1.84 of $5, 37% |
| implement | 22 of 120, 18% | 6.4 of 90, 7% | 45,112 | 1,103,588 | $2.06 of $15, 14% |
| verify | 18 of 80, 23% | 1.5 of 60, 3% | 7,423 | 397,331 | $0.80 of $8, 10% |
| review | 21 of 40, 53% | 1.0 of 20, 5% | 6,302 | 361,112 | $1.24 of $5, 25% |
| ship | 19 of 40, 48% | 1.5 of 20, 8% | 8,962 | 588,973 | $0.83 of $5, 17% |
| **Ticket** | 103 | 13.3 of 300, 4% | 88,238 of 250,000, 35% | 3,567,741 of 30,000,000, 12% | $6.77, no limit for a ticket |

- **The plan's own limits**: during the run the five-hour window went from 37% to 57% and the weekly one from 77% to 79%. Other use of the same account in that time would be included, so this is the most that the ticket can have used.
- **Refused commands**: three, and none cost an attempt. Two hit the deny rule for `merge-pr.mjs` (gap 2). One was a false alarm of the hook: it read a commit command with an in-place edit as a write to the acceptance scenarios.

**Proposal: do not change the limits yet.** Nothing came near its limit, but this ticket had no full e2e run (8 to 9 minutes), no retry and no second round, and those are what the reserve is for. Turns are the tightest limit: plan and review used more than half. The ticket limits for minutes and cached tokens look far too wide; lower them after the second pilot, with two tickets to go by.

### The review without Bash
Findings as recorded in the ticket files, all rounds added up.

| Ticket | Commands | Rounds | Blocker / major / minor / nit |
|---|---|---|---|
| T-F.2 | yes | 5 | 0 / 4 / 13 / 11 |
| T-F.5 | yes, but part 4 (3 rounds) ran no tests or servers | 12 | 0 / 4 / 19 / 15 |
| T-F.6 | yes | 3 | 0 / 3 / 7 / 4 |
| T-F.7 | could, but reviewed by reading only | 1 | 0 / 0 / 5 / 4 |
| **T-F.3 (pilot)** | **no** | **1** | **0 / 0 / 3 / 1** |

**Which earlier findings needed a command.** My judgement from the wording of each blocker, major and minor finding; the reviews do not say how a finding was first noticed. Nits are left out, and so is the minor finding of T-F.5 part 7b, whose text was not kept.

| | Major (11) | Minor (43) |
|---|---|---|
| Needed a command: the fact is not in the repo, or trying many inputs found it | 1 | 10 |
| The files are enough | 10; for 6 of them the reviewer also ran a command as proof | 33 |

- The major one: the agent's macOS user would have had no `docker compose` (T-F.2, part 1). That depends on the machine, not on the code.
- The ten minor ones: five about the machine or a tool (rights of a home folder, an API key helper outside the repo, lint without `.next`, a type check of a changed page, what `lsof` shows), and five spellings that got past the hook's shell parser, or were blocked by mistake, in T-F.6. There the reviewer ran about 80 commands through the parser.
- For the six majors with a proof, reading could have raised the suspicion, but the proof made it certain. An example is the review field that is always empty in this repo (T-F.6).

**The pilot's review** read the whole diff and named what it could not check. All four findings are right; the ship step reproduced two of them. No false alarm.

**What this does not show**: that a review without Bash is as good. No majors can mean good code or a weak review. T-F.7, the other review by reading only, had none either, but both tickets are simpler than T-F.2, T-F.5 and T-F.6.

**Proposal: keep the review without Bash for ordinary tickets.** The weak spots are parsers, guards and anything that depends on the machine. The driver refuses nearly all such tickets, because they are factory work. For the rest, `verify` can run what the reviewer cannot. Look at this again after the second pilot.

### What the pilot did not test
| Not tested | What we have instead |
|---|---|
| Retries, a killed driver, going on after a stop | tests with a fake `claude` |
| A red CI and the `fix-ci` step | tests with a fake `gh` |
| A second round of verify or review | tests with a fake `claude` |
| Migrations | nothing |
| Browser tests: the full e2e run in the foreground, the smoke test as a temporary Playwright test | an 11-minute command in the foreground (Verification, round 1) |
| A high-risk ticket: the stop before the PR, going on after the second review | tests with a fake `claude` |
| `analyze-lesson` | nothing. The open tickets that have lessons are all in Epics 13 and 14, which the driver refuses, so no pilot can test it properly now |
| App code, and a merge by `merge-pr.mjs` after a driver run | nothing |

### Two gaps, for the human to decide
Nothing is changed in the driver yet.

**1. After APPROVE, minor findings cannot be fixed.** The next step is `ship`, which may change only `docs/`. So all four findings of T-F.3 became a ticket of their own (T-F.9), although each is a small change. In a chat session they were usually fixed before the PR.

*Proposal*: one new step, `polish`, between APPROVE and `ship`.
- It runs at most once per ticket, and only when the approved review has minor findings. Nits alone do not start it.
- It fixes the small ones. A finding that needs a decision or a larger change stays a follow-up.
- The code changes, so the driver's fingerprint already forces a new verify and review. By this pilot's numbers these two cost about 2.5 minutes and $2, plus the fix itself.
- It does not run when the third review round is used up, so a small fix cannot block the ticket.

Not recommended: letting `ship` change code. Then code that nobody reviewed goes into the PR, which the fingerprint is there to prevent.

**2. The deny rule for `merge-pr.mjs` also blocks reading it.** `Bash(*merge-pr.mjs*)` refuses every command that names the file. The plan step only wanted its last lines (`tail`). It was refused twice and lost the rest of those commands too.

*Proposal*: move the protection into the script, then narrow the rule.
- `merge-pr.mjs` refuses to run when `LOOPSNAP_FACTORY_RUN` is set. The driver already sets it for every step. This does not depend on how the command is written.
- The rule becomes `Bash(node *merge-pr.mjs*)`, as a second barrier.
- `prove.mjs` gets a case for each: running is refused with the rule and without it, reading works.
- The same for `slack.mjs`, which has the same rule.

Until then the Read and Grep tools work: the reviewer searched the file with Grep.

**Also found while writing this report.** The tickets of Epic B (Motion) and Epic P have no lessons, but nothing in the roadmap says so in the words that the driver looks for. It would start `analyze` for them. Adding "beyond course" to the two epic headings in the roadmap fixes that without a change of the driver. Do it before the first Motion ticket.

### Second pilot
**Proposal**: the follow-up of T-12.3 that now stands under T-15.1: on a phone, the round "Create post" button can cover the "Post" button of a comment. It needs its own roadmap entry first, for example `T-15.7`, light lane.
- It is small, changes only the web app, and a user can see the bug.
- It tests what is missing most: app code, a new browser test at phone size, the full e2e run in the foreground, and a merge by `merge-pr.mjs`.
- It is not high-risk, has no migration and touches no path with a code owner.
- To test a restart with a real ticket, stop the driver once on purpose during `implement` and start it again.

It still leaves migrations, a high-risk ticket and a real red CI open. A third pilot could be the removal of expired `session` rows (T-15.3): it touches auth, so the driver has to stop for the second review.

## Second pilot report (T-15.7, 2026-12-28)

The driver took T-15.7 from `todo` to an open PR with green CI in 37 minutes: 25 minutes of steps, 11 of CI. Every step took one attempt, and nobody helped. The human tried the result in the browser and on a phone, and [#135](https://github.com/deysan/loopsnap/pull/135) was merged with `merge-pr.mjs`.

It was again an easy case: a light ticket, a small change, low risk. **The restart is still not proven with a real ticket**: the planned stop with Ctrl+C during `implement` was not done.

### Measured against the limits
From the driver's table in `T-15.7.md` and the logs in `.factory/T-15.7/`. "Used" is the share of the limit.

| Step | Turns, used | Minutes, used | Output tokens | Cached tokens | Estimate, used |
|---|---|---|---|---|---|
| plan | 27 of 40, 68% | 4.3 of 30, 14% | 16,423 | 1,057,202 | $1.43 of $5, 29% |
| implement | 18 of 120, 15% | 7.5 of 90, 8% | 14,365 | 738,997 | $1.06 of $15, 7% |
| verify | 24 of 80, 30% | 11.1 of 60, 19% | 11,411 | 648,177 | $0.84 of $8, 11% |
| review | 17 of 40, 43% | 0.6 of 20, 3% | 3,771 | 119,384 | $0.55 of $5, 11% |
| ship | 11 of 40, 28% | 1.1 of 20, 6% | 5,252 | 430,424 | $0.64 of $5, 13% |
| **Ticket** | 97 | 24.6 of 300, 8% | 51,222 of 250,000, 20% | 2,994,184 of 30,000,000, 10% | $4.52, no limit for a ticket |

### Both pilots side by side

| | T-F.3 | T-15.7 |
|---|---|---|
| Kind of ticket | factory page, new files | web app, light lane |
| Attempts per step | 1 | 1 |
| Verify and review rounds | 1 and 1 | 1 and 1 |
| Start to green CI | 25 min | 37 min |
| Minutes of steps | 13.3 | 24.6 |
| Longest step | implement, 6.4 min | verify, 11.1 min |
| Turns | 103 | 97 |
| Output tokens | 88,238 | 51,222 |
| Cached tokens | 3,567,741 | 2,994,184 |
| Estimate | $6.77 | $4.52 |
| Highest share of a step's limit | 58%, turns of plan | 68%, turns of plan |
| Five-hour window of the plan | 37% to 57% | 9% to 21% |
| Weekly window of the plan | 77% to 79% | 83% to 84% |
| Review findings (blocker / major / minor / nit) | 0 / 0 / 3 / 1 | 0 / 0 / 0 / 1 |
| Refused commands | 3 | 3 |

- **The windows** include any other use of the account in that time, so they are the most that the ticket can have used.
- **Refused commands in T-15.7**: all three were false alarms of the hook, and none cost an attempt. Two only had the name of an env file in a search or a file filter; one copied a test to `e2e/tests` through a variable, which the hook cannot follow. The deny rule for `merge-pr.mjs` refused nothing.
- **Why verify took longer**: T-15.7 had the full e2e run, T-F.3 had none.

### Change the limits now?
**Proposal: no.** Nothing came near its limit, and both tickets were easy. The reserve is for retries, second rounds and larger tickets, and none of these has been measured yet.

The first report wanted to lower the ticket limits for minutes and cached tokens after this pilot. I now propose to wait for a ticket with a second round or a restart:
- They are far too wide for runs like these two: 8% and 10% used. But two runs without trouble do not show how much a run with trouble needs.
- Waiting risks little. The limits of each step and the plan's five-hour window come first: T-F.3 used up to 20 points of that window with 12% of the cached tokens, so a ticket would most likely empty the window long before it reaches 30 million.
- For the same reason the limit for cached tokens protects almost nothing today. If the next measurements agree, 15 million and 180 minutes are a starting point.

**Watch the turns of `plan`.** It is the tightest limit in both pilots (58%, 68%), and T-15.7 was a light ticket. A large ticket in the full lane could reach 40 and lose an attempt. If that happens, raise it to 60 first.

### The review without Bash, again
One nit in 17 turns and 33 seconds, and it is right: no committed test checks the tab order on a desktop. The review named what it could not check. The human's try-out reported no fault either. This says little about the review, because the change was small.

**Proposal: keep it for ordinary tickets**, as in the first report. Look again after the first ticket in which the review, or somebody after it, finds a major.

### What the second pilot added
| Now shown with a real ticket | How |
|---|---|
| A change in the app's code | T-15.7 changed three files of the web app |
| New browser tests, also at phone size | six; five of them fail on the old code |
| The full e2e run in the foreground | 246 of 246, in two shards that partly ran at the same time. The longest single command took 8.6 minutes. The whole run as one command was not tried |
| A smoke test as a temporary Playwright test | in `verify`, removed afterwards |
| A merge by `merge-pr.mjs` after a driver run | #135: it found `main` green and merged the commit that it had checked |

### Still untested with a real ticket
| Not tested | What we have instead |
|---|---|
| **A restart: Ctrl+C, a killed driver, going on after a stop** | tests with a fake `claude` |
| Retries of a step, and a stop at the plan's usage limit | tests with a fake `claude` |
| The `polish` step (T-F.10): it needs a minor finding, and this review had only a nit | tests with a fake `claude` |
| A second round of verify or review | tests with a fake `claude` |
| A red CI and the `fix-ci` step | tests with a fake `gh` |
| A high-risk ticket: the stop before the PR, going on after the second review | tests with a fake `claude` |
| Migrations | nothing |
| `analyze-lesson` | nothing; the open tickets with lessons are in epics that the driver refuses |
| A larger ticket in the full lane with app code | nothing |

**Proposal for the restart**: on the next ordinary ticket that the driver runs, press Ctrl+C once during `implement` and start the same command again. It needs no ticket of its own.

## Metrics
- Model: claude-opus-5-6
- Second review (`/security-review` or `/code-review`, high-risk tickets only): not needed
- Started / shipped: 2026-12-27 / 2026-12-27 (PR open)
- Review rounds: 3
- Findings (blocker / major / minor / nit): 2 / 12 / 11 / 0
- Acceptance scenarios run (passed / total): none for this ticket
- CI runs until green: see the PR
- Rescue interventions (count, reasons): 0
- Learning interventions (count, what): 0
