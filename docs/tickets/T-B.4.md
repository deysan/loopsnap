# T-B.4 — Job queue and worker

Status: todo
Lane: full
Branch: feat/T-B.4-job-queue-and-worker
PR: —
Learning note: docs/learning/T-B.4-job-queue-and-worker.md

## Roadmap entry
- **Queue** (decided by the human on 2026-12-30): **pg-boss on our PostgreSQL**, not BullMQ with Redis. No extra service to pay for, secure and monitor; the loop and its job are saved in one transaction; our load is small. The price: load on the main database, and tables of its own next to our migrations. Look again with many more jobs per second, or when something else needs Redis, too.
- Write the ADR with these reasons (options: pg-boss, BullMQ + Redis, SQS), and update the queue row in [`docs/technology-choices.md`](technology-choices.md): built, with a link to the ADR. Also update the line about Redis and BullMQ in the README.
- Separate worker process, a second entry point inside `apps/backend` (a new `apps/worker` would need its own ESLint and Vitest configs, which have a code owner and would stop the driver), so long jobs never block the API. Retries with backoff, timeout, idempotency key per request, dead-letter handling, provider polling or webhook.
- **Rules for the queue and the worker** (decided by the human on 2026-12-30):
  - The loop and its job are saved in one transaction.
  - The job holds only the id of the loop, never the prompt or the photo.
  - A retry of the queue, or a worker that died, must never send a paid request a second time. The state in our `animation` table decides, not the queue. Test a crash before, during and after the request: before it, the request may still be sent; during it, nobody knows whether fal took it, so it is never sent again; after it, the worker goes on with the stored job id of the provider.
  - pg-boss keeps its tables in a schema of its own. The ADR says how they are created and upgraded next to our Drizzle migrations, and `db:generate` stays clean.
  - `pnpm dev` starts the worker, too, and the worker becomes an entry in `APPS` of `scripts/check-dev.mjs`. So scenario A2.3 is due in `verify-change`.
  - Tests use `mock`, `ffmpeg` and the fake fal server only. No file with a code owner changes.
- **Follow-up of T-B.1**: each job has a time limit, also when the provider says "completed" but has no result (1 of 5 Omni requests). It then fails, does not count for the user (AB.9), and stays in the global budget of the day at the highest price, because its bill never arrives. A canceled fal job also counts at its highest price until a bill is known; what it really costs is not tested (decided by the human on 2026-12-30). Never send a request again when its answer was lost. Count failures per model and warn the human: the switch to H3 is made by hand.
- **Follow-up of T-B.2**: the worker never logs the message, the stack or the detail of a failed query on `animation`, because they can hold the user's prompt; only the error code, the constraint and a stack without the parameters (`docs/architecture.md`, "Motion").
- **Follow-up of T-B.3**: import `AnimationProvidersModule`, store the answer of `choose` with the loop, and act on the `kind` of an error (`docs/architecture.md`, "Who makes the clips"): `unknown` is never sent again, `job_lost` of ffmpeg may be started again. Status, result and cancel of an ffmpeg job must go through the worker process that submitted it: any other process answers `job_lost` or `canceled` while ffmpeg goes on. A cancel of a mock job must go through the worker, too: only the process that made it remembers it. One "Parallax" at a time: it takes all cores for some seconds, and the adapter does not limit it. Warn when a bill is over the reserved price, because the prices are constants in `fal-models.ts`. Integration tests that start the app must set `ANIMATION_PROVIDER=mock`, because a developer's root env file may say `real`. The words `test:lost` ("completed", but no result) and `test:hang` of the mock test the time limit.
- **Follow-up of T-B.3** (review round 2, finding 1; the live check of T-B.3 passed without meeting it): in `live-check.ts`, `billOfFailure` asks for the bill of a failed job only once. When that answer is lost (`unavailable`), the entry becomes `failed` without a bill, `resume` never asks again, and every later paid request is refused. Let `unavailable` through, so that the loop in `waitForResult` asks again until its deadline. Test: a failed job whose result is cut once and then gives 422 with units. The human also decides what the runbook allows when the dashboard shows that a failed request cost nothing. The worker reads the bill of a failed job in the same way: ask again there, too.
- **Follow-up of T-B.3** (review round 2, finding 2): say in the comments of `MockAnimationProvider` and `AnimationJob` that only the process that canceled a mock job knows about it. Today they say that another process sees the same job.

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
