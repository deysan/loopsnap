# T-B.6 — API, quotas and cost control

Status: todo
Lane: full
Branch: feat/T-B.6-api-quotas-and-cost-control
PR: —
Learning note: docs/learning/T-B.6-api-quotas-and-cost-control.md

## Roadmap entry
- tRPC `animations.create`, `get`, `list`, `cancel`; publish an animation as a post.
- Status in the UI by polling (`refetchInterval` until a final status); SSE is optional.
- Per-user daily quota, global daily budget kill switch (`ANIMATION_DAILY_BUDGET_USD`), cost recorded per job; tests for quota and kill switch.
- **Follow-up of T-B.1**: the global budget starts at $1 a day (the human, 2026-12-29). Reserve $0.27 for an Omni clip before it is sent, then record the bill: billed units × base price. Add a setting that switches off only the styles that use fal, for the time when fal is down (decided by the human, 2026-12-29). The API then refuses them, and "Slow zoom" and "Parallax" go on; a budget of 0 cannot do this, because it stops every loop (AB.18). The API also refuses a fal style when the user has no stored consent. When the global budget is used up, only the fal styles are refused: "Slow zoom" and "Parallax" cost nothing, go on, and count for the user's 3 loops (AB.17, AB.18). A budget of 0 still stops every loop. The refusals have a fixed order (`epic-b.md`, "What counts as an attempt"). The API also refuses a fal style when the stored consent is for an older version with other companies (AB.34).
- **The servers of the e2e run are ready** (`chore(factory)` PR before this ticket; the files have a code owner, so this ticket does not change them). `pnpm test:e2e` starts the worker next to the API, in CI and locally, and waits for it. Every run has `ANIMATION_PROVIDER=mock`, a time limit of 20 seconds, `ANIMATION_DAILY_BUDGET_USD=1000` and no real key (`MOTION` in `scripts/e2e-stack.mjs`). It never reuses a running `pnpm dev`. The CI job `checks` installs ffmpeg 7.1.1.
- **Settings left for this ticket**, in `apps/backend/src/config/env.ts`, with exactly these names, because the e2e run and the scenarios (`e2e/acceptance/helpers/second-app.ts`) set them. Each one also goes into `dev.passThroughEnv` in the root `turbo.json` and into `.env.example`:
  - `ANIMATION_DAILY_BUDGET_USD`: a number, 0 or more, default 1. It must accept `0` (all of Motion is off), `0.60`, `100` and `1000`. Refuse an empty value: `z.coerce.number()` turns it into 0, which would switch Motion off without a word.
  - `ANIMATION_FAL_ENABLED`: `true` or `false`, default `true`. Not `z.coerce.boolean()`, which reads `false` as true.
  - The limits per user are settings, too (Q1 in `epic-b.md`). The e2e run does not set them, so their defaults must be the numbers there: 3 loops a day here, 10 attempts in 10 minutes in T-B.8.
- **Follow-up of the Epic B scenarios**: a scheduled cleanup deletes the files of discarded loops, and of unshared loops 24 hours after they were ready. The row and its cost stay (AB.31).
- **Follow-up of T-B.2**, to be done before `animations.create` exists: for a failed query `TrpcErrorLogger` logs only the error code, the constraint and a stack without the parameters. Today it logs the message and the stack of every 500, and Drizzle puts the parameters into the message, so a failed insert would log the user's private prompt. This also protects captions and comments. Change the error log of `StoriesCleanup` in the same way, because one of its queries reads `animation`.
- **Follow-up of T-B.2** (review nit): in `apps/backend/test/stories.cleanup.int.test.ts` the test "keeps the photo of a loop that is shared while the uses are counted" gives its connection back with the table lock still held when it fails before its commit, so later tests time out and hide the cause. Close the connection in `finally` (`other.release(true)`).
- **Follow-up of T-B.3**: `isFalPreset` says which styles need consent, switch and budget; use it instead of a second list. `cancel` and `get` never ask the ffmpeg or mock adapter in the API process: it does not know an ffmpeg job and answers falsely (`canceled`, `job_lost`), and the worker would not see its cancel of a mock job: the status comes from the database, and a cancel goes to the worker process that submitted the job. Add the word `test:fail-once` of the fake provider (`epic-b.md`): it depends on the user, whom a provider does not know.
- **Follow-up of T-B.4** (review round 2, finding 1), to be done before `animations.create` exists: a late job can miss its cancel. Worker A is submitting and is taken for dead; worker B finds `processing` without a job id, writes `submit_lost` and completes the job of the queue. Then A gets its answer and cancels, but fal does not answer. A's error cannot bring the completed job back, so nobody cancels again, and the paid job runs to its end (its price stays reserved). In `LoopRunner.make`, when the status after `saveJob` is not `processing`, use the tries within the same run, as for a deleted user. Let the test "is canceled by the next run when the loop has failed and fal did not answer" expect several cancels in one run, because it calls `run` by hand today. Correct the comment of `cancel`, `docs/architecture.md` and ADR 0012 with it.
- **Follow-up of T-B.4**: create loops with `AnimationsService.create(tx, …)`, which checks nothing but the open loop.

## Course findings
<!-- analyze-lesson -->

## Plan
<!-- plan-ticket: Goal · Scope / Out of scope · Design · Tasks · Test plan · Acceptance criteria · Risks · Deviations from course -->

## For the human
<!-- only for `· you build` tickets: the parts the human writes, their files and tests, and pointers -->

## Verification (round 1)
<!-- verify-change: commands and results · acceptance criteria table · screenshots · verdict -->

## Review (round 1)
<!-- review-change: findings table · verdict -->

## Metrics
- Model:
- Second review (`/security-review` or `/code-review`, high-risk tickets only):
- Started / shipped:
- Review rounds:
- Findings (blocker / major / minor / nit):
- Acceptance scenarios run (passed / total):
- CI runs until green:
- Rescue interventions (count, reasons):
- Learning interventions (count, what):
