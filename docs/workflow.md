# Workflow

How a ticket moves from the roadmap to `main`, what "done" means, and where a human is needed. `CLAUDE.md` has the short version; this file is the reference.

## Lifecycle of a ticket

```mermaid
flowchart LR
  E[write-acceptance<br/>first ticket of an epic<br/>human approves] --> A
  A[analyze-lesson] --> P[plan-ticket]
  P --> I[implement-ticket]
  I --> V[verify-change<br/>incl. acceptance scenarios]
  V -- fails --> I
  V --> R[review-change<br/>fresh subagent]
  R -- blocking findings --> I
  R --> S[ship-ticket]
  S --> N{last ticket<br/>of epic?}
  N -- no --> A
  N -- yes --> G[epic report + retro<br/>human gate]
```

| Step | Skill | Output |
|---|---|---|
| 0. Acceptance (once per epic) | `write-acceptance` | `e2e/acceptance/epic-<n>.md` and `epic-<n>.spec.ts` on a `test/` branch, merged by the human |
| 1. Analyze | `analyze-lesson` | `docs/learning/T-x.y-<slug>.md` (draft) and a "Course findings" section in the ticket file |
| 2. Plan | `plan-ticket` | Spec, design, tasks, test plan and acceptance criteria in `docs/tickets/T-x.y.md`; an ADR when there is a real choice |
| 3. Implement | `implement-ticket` | Branch `feat/T-x.y-<slug>`, code, tests, migrations, docs |
| 4. Verify | `verify-change` | A "Verification" section with command results, acceptance criteria and acceptance scenarios checked one by one |
| 5. Review | `review-change` | A "Review" section with findings by severity, from the `code-reviewer` subagent, which did not write the code |
| 6. Ship | `ship-ticket` | Final learning note, progress and metrics on the branch, PR, green CI, merge (by the agent under HIGH, except acceptance PRs, `· you build` tickets and gated areas) |

`run-ticket` runs all of them. A ticket skips step 1 when it has no lessons (tickets marked "beyond course").

## Lanes

Process weight follows risk. The roadmap marks each ticket's lane.

| Lane | Mark | Steps 1–2 | Step 3 | Steps 4–6 |
|---|---|---|---|---|
| Full | none | `analyze-lesson`, then `plan-ticket` | agent | unchanged |
| Light | `· light` | one step: `analyze-lesson` writes short Course findings and the learning-note draft, then `plan-ticket` in its light form (Goal, at most 6 tasks, acceptance criteria) in the same session | agent | unchanged |
| You build | `· you build` | full | pilot mode (below) | unchanged; review explains findings so they teach |

Verify, review and CI are never lighter: they are what makes a light plan safe.

### Learning contract (`· you build`)

These tickets hold the concepts the human wants in their hands, not only in notes: dependency injection in Nest, the Drizzle schema and module, a tRPC router with shared schemas, the tRPC auth middleware, optimistic updates. The human may add or remove the mark on any ticket.

1. The agent analyzes and plans as usual, then writes the failing tests from the test plan and the scaffolding (files, module wiring, imports), and marks the core parts `TODO(human)` with a one-line hint each.
2. It lists those parts in the ticket under `## For the human`, sets `Status: waiting-for-human-code` and stops.
3. The human writes the code, asking the agent questions as needed (in Claude Code the Learning output style suits this), commits on the branch and says "continue".
4. The agent runs verify, review and ship as usual. Questions and code from the human here are learning interventions, not rescue ones.

## Acceptance scenarios (holdout)

The plan's acceptance criteria are written by the same pipeline that writes the code, so they can drift towards what the code does. The epic's acceptance scenarios cannot: they are written before the code, from the course and the roadmap, in user terms, and approved by the human. Defining "done" is the human's main job in this factory.

- Where: `e2e/acceptance/epic-<n>.md`; from T-4.3 also `epic-<n>.spec.ts` with role- and text-based locators and a `@T-x.y` tag per test.
- Who changes them: only `write-acceptance` on a `test/*` branch, merged by the human at any autonomy level.
- Who runs them: `implement-ticket` for its own ticket's tests before handing over (an early check, not evidence); `verify-change` for the current and shipped tickets of the epic; CI for all shipped tickets (from T-4.3).
- A failing scenario fails verification even when every plan criterion passes. If a scenario is wrong, the implementer writes why and sets `BLOCKED`; it never edits the file.

## Guards

Skills describe the rules; guards enforce the ones that matter most. `CLAUDE.md → Guards` lists the rules, and the header of each script says exactly what it covers: the Claude Code hook `scripts/hooks/guard.mjs` blocks the action while the agent works, CI (`guards`, `checks` and `pr-title`, required checks since T-0.4) and branch protection (T-0.1) block the PR whatever agent or human made it. When a rule from a skill is broken twice in the same way, the epic retro turns it into a guard.

## Ticket file is the state

`docs/tickets/T-x.y.md` (template: `docs/templates/ticket.md`) is the memory of the work. Every step appends its section and updates `Status:` at the top:

`todo → analyzing → planned → in-progress → verifying → in-review → shipped`

Side states: `BLOCKED: <reason>` (needs the human), `waiting-for-human-code` (`· you build` tickets) and `waiting-for-human-merge` (autonomy MEDIUM, acceptance PRs, `· you build` tickets, gated areas).

A new session resumes by reading the ticket file and continuing from the status. Never keep plans only in chat.

## Definition of Ready

A ticket can start when:
- its dependencies in the roadmap are `shipped`;
- the lessons and reference files it points to exist;
- for epics 1–12 and B: the epic's acceptance scenarios are merged;
- it needs no secret, account or budget the human has not provided yet (otherwise mark it `BLOCKED` before starting).

## Definition of Done

A ticket is done when all of these are true:
- [ ] Every acceptance criterion in the ticket is checked, with evidence (test name, command output, screenshot path).
- [ ] Every acceptance scenario tagged with this ticket or an earlier one passes, and `e2e/acceptance/` is unchanged on the branch.
- [ ] `pnpm lint`, `pnpm check-types`, `pnpm test` and `pnpm build` pass locally and in CI. `pnpm test:e2e` passes for UI or flow changes.
- [ ] New behaviour has tests. Bugs fixed on the way have a regression test.
- [ ] Database changes are migrations, generated and applied cleanly on an empty database and on the previous schema.
- [ ] No secrets, course text or large copied reference code in the diff.
- [ ] Review has no open `blocker` or `major` findings.
- [ ] `CLAUDE.md` commands, `docs/architecture.md` and `.env.example` are updated if they changed.
- [ ] The learning note is final and in Ukrainian, with "Course vs now" and self-check questions.
- [ ] `docs/progress.md` and `docs/agent-metrics.md` are updated on the branch before the merge.

## Review severity

| Severity | Meaning | Ship? |
|---|---|---|
| blocker | Wrong behaviour, security hole, data loss, broken build, changed acceptance scenarios | No |
| major | Missing test for core logic, wrong error codes, N+1 on a hot path, unclear boundary | No, fix first |
| minor | Naming, small duplication, missing edge-case test | Yes; fix now or open a follow-up |
| nit | Style preference | Yes |

At most three review rounds. If blockers remain after the third, mark the ticket `BLOCKED` with the open findings.

The review runs in the `code-reviewer` subagent, a fresh context that sees the result but not the reasoning behind it. Because the same model can share blind spots with the author, high-risk tickets (auth, authorization, uploads, migrations on existing data, infra, Motion cost control) also get a second, different review that the human runs (`/security-review` or `/code-review`). `ship-ticket` asks for it before the PR is handed over and records the result (ran, with findings, or skipped, with the human's reason) in the ticket and in `docs/agent-metrics.md`. Details in the `review-change` and `ship-ticket` skills.

## Human gates

See `CLAUDE.md → Autonomy and human gates`. In practice the human:
- approves the roadmap and the project name once (T-0.1);
- approves each epic's acceptance scenarios;
- writes the core code of `· you build` tickets;
- merges acceptance PRs, `· you build` tickets and gated areas after reading the diff and the learning note (under MEDIUM autonomy: every PR);
- under HIGH autonomy, reads the merged diffs, learning notes and self-check questions at each epic gate;
- creates accounts, pays and puts secrets in place when a ticket is `BLOCKED` for it;
- tries the app for about 10 minutes at each epic gate, with the list in the epic report (below);
- reads each epic report and replies "continue" or gives corrections;
- approves `terraform apply`, DNS and production deploys.

Everything else is the agent's job, including fixing its own failing CI.

### Hands-on check at the epic gate

At every epic gate the human uses the app for a few minutes, at any autonomy level. Scenarios and CI prove only what somebody wrote down: both gaps in the story viewer (T-10.4, T-12.4) were found by using it, while every check was green.

The agent writes 3 to 5 things to try into the epic report (`Try it yourself` in the template). Each one:
- is concrete: where to go, what to do, what should happen;
- comes from what this epic built, and starts from what a user wants, not from a test;
- looks for what the scenarios do not cover: a slow network, a phone, the back button, two features together, doing it twice. Do not repeat a scenario;
- was tried by the agent first, so that the human does not meet a plain bug.

An epic without anything to see gets things to try on what it could have broken. The human writes the result next to each line or says it in chat, and the agent records it. A gap becomes a follow-up ticket or a product decision. The gate stays closed until the human has done the check or says that they skip it, and the report records which.

### Who opens, approves and merges

The agent acts as the GitHub App `loopsnap-agent` from its sandbox ([ADR 0007](adr/0007-agent-github-identity.md)).

| PR | Opened by | Approval | Merged by |
|---|---|---|---|
| Ordinary ticket | App | none | App, with `scripts/agent/merge-pr.mjs`, once CI is green on the PR and on `main` (HIGH) |
| `· you build` ticket, infra, destructive migration | App | none required by GitHub; the agent waits because `CLAUDE.md` says so | human |
| Paths in `.github/CODEOWNERS` (factory rules, acceptance scenarios, configs that rarely change) | App | @deysan, enforced by the ruleset; every new push needs it again | human |
| `.github/workflows/**` | App, after the human pushed the branch from the agent's patch | @deysan | human |

A PR on a protected path opened from the human's own account cannot be merged: GitHub does not let authors approve their own PRs.

### The merge gate

`node scripts/agent/merge-pr.mjs <PR number>` is the only way the agent merges. Its header lists what it checks: the PR's required checks and reviews, the gates of `CLAUDE.md`, and the CI run of the commit that is the head of `main` at that moment. The guard hook refuses the direct ways.

What it does not do:
- **The hook stops a mistake, not an intention.** It does not see a merge in a script file or `node -e`, `curl` with the App's token, a `gh` alias, a command or address in a variable, `env -S "…"`, text sent into a shell (a pipe or a heredoc), a GraphQL query from a file written earlier, an address with a second `…/pulls/$(…)` nested in it, or a command run by another tool than Bash. The ruleset on GitHub asks for the PR's checks and the owner's approval, but not for a green `main`.
- **A merge by the human on GitHub** does not go through it.
- **It sees only gates that leave a trace** in the diff, the title, the branch or the ticket file. When the human asks in chat to wait with a PR, or a decision about the product or money is open, the agent has to remember it.
- Somebody else can merge in the seconds between its last look at `main` and its own merge. The CI run on `main` afterwards shows the result.

### The ticket driver

`node scripts/factory/run.mjs T-x.y` does what `run-ticket` does, without a chat: each step is a headless Claude process with a fresh context, and code decides what comes next ([ADR 0010](adr/0010-ticket-driver.md)). It goes from `todo` to the open PR with green CI, and never merges. The header of the script has the exit codes. The same command goes on after a stop.

- **It refuses** `· you build` and infrastructure tickets, and factory tickets that are not in the list in `scripts/factory/ticket.mjs`. It stops when a branch changes a path with a code owner that is not in that list. Only a PR that the human approves can extend it.
- **A step is finished** when the ticket file, git and the PR show it, not when Claude says so. A step that lost background work does not count, whatever it wrote.
- **No background work in a step.** Long commands run in the foreground (up to 30 minutes), and nobody starts `pnpm dev` directly: the smoke test is a temporary Playwright test (`verify-change → Extra worktree`), and scenario A2.3 is `node scripts/check-dev.mjs`, which starts the servers, stops them and ends within 5 minutes.
- **The review has only Read, Grep and Glob** and gets the diff, the commits and the verification results as files. PASS and APPROVE are stored with a fingerprint of the code: after a later change both are done again, also when only white space changed. No step may touch the driver's table or the line "Second review" in the ticket file.
- **One polish.** When the review approves in round 1 but has minor findings, a step `polish` fixes the small ones and answers each finding in the ticket file. Changed code is verified and reviewed again. It runs at most once per ticket, not for nits alone, not after round 2 and not after two failed verifications: a small fix must not use up the last round and block the ticket. It does use one of the three review rounds, so after it at most one CI fix that changes code fits in, and none if the review after the polish asks for changes. It is optional: the driver records it as `skipped` and goes on when it failed three times, when the ticket has used half of its limits, or when the second review is already recorded. What a failed polish wrote into the status, the reviews, the second review or the driver's table is undone at once, so it cannot write `BLOCKED`. Your own change of these while a polish is open needs `--retry`; to send the ticket back, set `Status: in-progress`. A polish still stops the run when it leaves uncommitted files, commits a file with a code owner, or uses up a ticket limit. When the run ended in the middle of a polish (the driver died, or GitHub did not answer), a `BLOCKED` in the ticket may come from the polish: if it does, set `Status: in-review` and start with `--retry`. Findings that stay open become follow-ups.
- **A step can read `merge-pr.mjs` and `slack.mjs`, but not run them.** Both refuse when `LOOPSNAP_FACTORY_RUN` is set, which the driver does for every step, and deny rules refuse the usual command.
- **A high-risk ticket** stops before the PR until the second review is recorded in its Metrics.
- **At most two retries** per step. When they are used up, look at `.factory/<ticket>/` (one log per attempt), then start it with `--retry`. A usage limit costs no retry.
- **Do not work in this checkout while it runs**: it cannot tell your files from those of the step that is at work. Between two attempts it stops at uncommitted files that the last one did not leave.
- **After a change by hand** in the ticket file while a step is open, or when uncommitted files belong to the step, start it with `--retry`. It takes all of that as right, so move your own work away first. Commits that you push to the branch are merged without it.
- **It can die at any moment** (a closed terminal, a stopped sandbox). The next start stops what is left of the step and repeats it: a status that was never checked does not count.
- **A ticket that has used up its tokens or time** (exit code 17) goes on by hand with `run-ticket`.
- The driver posts the Slack messages itself. A stop for a reason that is not in the table below uses the form of `BLOCKED`.

### Notify the human in Slack

Slack channel `#loopsnap` (id `C0CTKNC4H42`) is for things that wait on the human. The GitHub app posts PR events there; CI runs go to a separate, muted `#loopsnap-ci`. On top of that, the agent posts **one** message when work stops for the human, through its own Slack app:

```bash
node scripts/agent/slack.mjs <<'MSG'
:eyes: T-x.y waits for your merge: <PR title>
<PR link>
MSG
```

Keep the quotes around `'MSG'`, so that the shell does not touch the text. Write links as bare URLs: the script escapes `<`, `>` and `&`. Do not use the Slack connector of the human's claude.ai account: it posts in the human's name. Setup: [runbook](runbooks/agent-identity.md#6-let-it-post-to-slack).

| When | Posted by | Message |
|---|---|---|
| PR waits for the human's merge (`waiting-for-human-merge`) | `ship-ticket`, `write-acceptance`, the ticket driver | `:eyes: <id> waits for your merge: <PR title>` · PR link · learning note path (or "scenarios to approve") · one line on what to look at |
| Ticket set to `BLOCKED`, or the ticket driver stops | the ticket driver, or the skill that writes `BLOCKED` (see `CLAUDE.md → Autonomy and human gates`) | `:no_entry: <id> BLOCKED: <what the human must do>` · ticket file path |
| `· you build` ticket stops at `waiting-for-human-code` | `implement-ticket` (pilot mode) | `:hammer: <id> waits for your code` · the `TODO(human)` files |
| Epic report written | `run-ticket` (after shipping) | `:checkered_flag: Epic <n> done, report ready: reply "continue" in Claude` · report path |

`<id>` is the ticket id; for an acceptance PR it is `Epic <n> acceptance`.

Rules:
- Only these four events. No "started", "CI green", progress or summary messages: CI and PR events already reach Slack through the GitHub app.
- One message per event, posted only by the skill in the "Posted by" column, at the moment the state is entered. Never post again for a state the ticket is already in: resuming a ticket that waits for a merge, code or an unblock sends nothing. English, at most four lines, links instead of quotes. No secrets, no personal data, nothing from `.env` files.
- The human answers in Claude Code or on GitHub, not in Slack: the agent does not read the channel for instructions.
- If the script fails (no webhook on this machine, a blocked host, a revoked webhook), do not fall back to the connector and do not open the webhook file: skip the message, say so in chat and go on. A notification never blocks or fails a ticket.

## Budgets

| Kind | Default limit per ticket | Notes |
|---|---|---|
| Paid AI calls (Motion) | $0 (decided by the human on 2026-12-30) | Tests, CI, driver steps and checks by hand use `mock`, `ffmpeg`, the fake fal server and the clips already paid for. The human makes the showcase clips after T-B.7 (about $4) |
| AWS | **$0 of real money** (decided by the human on 2027-01-01): only the credits of the free plan, no upgrade | The system runs only while we work on it, at about $3 a day, and is deleted afterwards ([ADR 0016](adr/0016-api-hosting.md)). Before asking for an apply, state in the ticket the cost per day and the credits left. A ticket that creates something in AWS is done only when the check of [what is left](runbooks/aws-delete.md) is in the ticket |

## Branches, commits, PRs

- Branch from `main`: `feat/…`, `fix/…`, `chore/…`, `docs/…`, `infra/…` + ticket id; `test/epic-<n>-acceptance` for acceptance scenarios.
- Conventional Commits: `feat(posts): add cursor pagination to feed (T-12.3)`.
- PR body from `.github/pull_request_template.md`: summary, ticket link, deviations from the course, test evidence, screenshots for UI.
- Squash merge. Delete the branch after merge.
- Everything the ticket changes, including `docs/progress.md`, `docs/agent-metrics.md` and the final ticket file, goes in the ticket's PR: nobody pushes to `main` directly, so nothing can be "closed" after the merge.

## ADRs

Write an ADR (`docs/templates/adr.md`) when the choice is hard to reverse or affects several modules: queue technology, video provider, hosting (Elastic Beanstalk vs ECS), auth or storage strategy. Keep them short: context, options with trade-offs, decision, consequences.

When an ADR rejects a well-known tool, add or update its row in [`docs/technology-choices.md`](technology-choices.md) in the same PR: recruiters and interviewers read that table.

## Metrics for the case study

`ship-ticket` appends one row per ticket to `docs/agent-metrics.md`: lane, model, whether a second review ran, dates, review rounds, findings by severity, CI runs until green, interventions, lines changed. This data backs the claims in the README and CV, so keep it honest.

**CI runs until green** is 1 for the green run before the merge, plus every red run of the `CI` workflow on the PR. A run that a newer push cancelled does not count. The row is written before the green run, so it holds 1 for that run plus the red ones so far. Every later red run adds 1, in the commit that fixes it. A red run that needed no commit (a broken runner) is named in the PR, and the next commit adds it, if there is one. So no commit is needed after the green run: it would start CI again and drop the owner's approval.

Interventions are counted in two kinds, because they mean opposite things:
- **Rescue**: the factory could not continue without the human (a wrong plan fixed by hand, a bug the agent could not find, a question the docs should have answered, a guard the agent tried to get around). These measure the factory; the retro tries to remove their causes.
- **Learning**: the human chose to do it to learn (`· you build` code, asking for explanations, experiments). These measure the learning plan, not a factory failure.

Manual console steps for infra are neither: list them in Notes.

### The dashboard

`pnpm factory:dashboard` writes `docs/factory/dashboard.html` (git-ignored) from the records in `docs/`: the board, `agent-metrics.md`, the ticket files with the driver's tables, and the epic reports. Open the file in a browser. It shows what is in work, whether the quality gets better, and what a ticket and a step cost.

- **A malformed record stops it** with exit code 1. Every problem is named as `file:line`, and an older page stays as it was. Fix the record, not the parser.
- **A notice does not stop it**: two records disagree, for example an epic report and the metrics table. The page shows both numbers.
- **"Not recorded" is in no rate.** Older rows say `see PR` instead of the number of CI runs; a new row always has the number.
- Epic F is never part of the app's numbers: its tickets change the rules, not the app.

## Evolving the factory

The factory is a product too, built in stages and changed only on evidence:
1. **By hand** (first 2–3 tickets): run each skill separately ("analyze T-0.2", then "plan T-0.2", …) and read every output to see where the agent actually goes wrong.
2. **Chained**: `run-ticket` end to end, autonomy MEDIUM.
3. **Hardened**: after each epic the retro turns repeated failures into guards, CI checks or skill edits (one PR, type `chore(factory)`).
4. **Automated**: T-F.1, a driver script that runs each step headless in a fresh context with budgets and retries. Built; its first real ticket (the pilot) needs the human's yes.
5. **Autonomous**: HIGH autonomy for ticket PRs since the Epic 3–4 gate (2026-12-20, after 2 rescues in 11 tickets and none since Epic 3); T-F.4 reviews it against the metrics.
