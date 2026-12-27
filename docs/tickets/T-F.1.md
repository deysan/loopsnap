# T-F.1 — Ticket driver script

Status: in-progress
Lane: full
Branch: chore/T-F.1-ticket-driver
PR: —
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
- Per ticket, retries included: 250k output tokens, 30M cached tokens, 5 hours of running time. Counted from the event stream; the step is stopped when a limit is passed.
- `--max-budget-usd` as a second brake. On a plan it is an estimate, not a bill.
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
- [ ] Read the full docs pages; correct the plan
- [ ] Ticket rules and state machine, with tests
- [ ] Process runner: limits, background work, usage, leftovers; tests against a fake `claude`
- [ ] Steps with their finish checks, preflight, review, CI wait, stop before the merge; a test of the whole path
- [ ] Proof runs with the real `claude`; results below
- [ ] CODEOWNERS, `CLAUDE.md`, `docs/workflow.md`, ADR 0010, learning note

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
| Hooks hold in `bypassPermissions` | Deny rules do, in the docs' own words. For the hook the proof runs decide |
| — | A hook that **times out** does not block (default 600 s) unless it has `"onFailure": "block"`. Our hook has `\|\| exit 2`, which covers a failed start but not a timeout. Follow-up |
| `claude -p` drops background work after 10 minutes | True for subagents. A background command of the main conversation has a time limit of its own: 10 minutes when the prompt is text. Both can lose an e2e run |
| Tokens are counted from the event stream | The `usage` of an `assistant` event is not final (measured: 3 instead of 91). The final numbers are in `message_delta`, which needs `--include-partial-messages` |
| Behaviour on a kill is unknown | `SIGTERM` gives exit code 143, stops the running command and writes no result |

## Metrics
- Model: claude-opus-5-6
