# T-B.4 — Job queue and worker

Status: shipped
Lane: full
Branch: feat/T-B.4-job-queue-and-worker
PR: [#152](https://github.com/deysan/loopsnap/pull/152)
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

None: beyond the course.

## Plan

### Goal

A loop that is stored in the database gets made by a separate worker process, survives crashes and restarts, always ends, and never costs money twice. The user sees nothing yet: T-B.6 adds the API that creates loops.

### Facts checked for this plan (2026-12-30)

Tried with pg-boss 12.43.0 (the newest version, 13 days old) on PostgreSQL 18.7 in a throwaway container:

- Its schema can be installed and upgraded inside a Drizzle transaction, if the outer `BEGIN;` / `COMMIT;` and the word `CONCURRENTLY` are taken out ([ADR 0012](../adr/0012-job-queue.md)).
- `send(…, { db: fromDrizzle(tx, sql) })` takes part in our transaction: after a rollback there is no job. A second `send` with the same `id` stores nothing and returns `null`.
- It runs on our own pool (`db: fromDrizzle(db, sql)`), and `send` works on an instance that was never started. So the API needs no queue process of its own.
- Sending to a queue that does not exist throws. `createQueue` does not change the options of an existing queue; `updateQueue` does.
- A job whose worker is gone was handed out again after 12.5 s (heartbeat 10 s, monitor every second). After the last retry a new job with the same data is in the dead-letter queue.
- **A failed job stores the thrown error with all its properties**, also `params` of a failed Drizzle query. So the user's prompt could get into `pgboss.job.output`.
- NestJS 12 runs `onModuleDestroy` of the importing module before that of the imported one (read in its code). So the worker stops before `AnimationProviders` ends ffmpeg.

### Scope / Out of scope

In: the queue and its migration, storing a loop together with its job, the worker process, the time limit, retries and dead letters, the warnings for the human, `pnpm dev` with the worker, and the two follow-ups of T-B.3 (`live-check.ts`, comments of the mock).

Out:

- `animations.*` procedures, ownership of the photo, closing an expired loop, limits, budget, consent, writing `canceled`, the error log of tRPC and `StoriesCleanup`: T-B.6.
- The real GIF and still picture, encoding, seam, size limits: T-B.5. The database accepts a finished loop only with all three files, so this ticket stores **stand-ins** made from the photo with sharp. Nobody can create a loop in the app before T-B.6, so no user ever gets one.
- The worker image, alarms, refusing `mock` in production: T-B.10.

### Design

[ADR 0012](../adr/0012-job-queue.md) has the choice of the queue and how its tables are created. All paths below are in `apps/backend/`.

#### Data

Migration `0011_job_queue`, custom: the schema `pgboss` and its three queues (`select pgboss.create_queue(…)`), so that the API can send before a worker has ever run. No column of ours changes. If the generated name differs, keep the content.

| Queue | For | At once per worker |
|---|---|---|
| `animation` | loops of `fal` and `mock`: the worker mostly waits | 5 |
| `animation-ffmpeg` | loops of `ffmpeg`: it takes all cores | 1 |
| `animation-dead` | jobs whose retries ran out | 1 |

The options are constants in the code, and the worker writes them with `updateQueue` when it starts: 5 retries, delay from 5 s with backoff up to 60 s, heartbeat 30 s (monitor every 15 s), and an expiry of 65 minutes. The expiry is only the last resort: it is longer than the longest allowed time limit, and the heartbeat finds a dead worker much earlier. `animation-dead` retries more often (20 times), because nothing comes after it.

The job is `{ animationId }`, checked with Zod when it is read. **Its id is the id of the loop**: this is the idempotency key, so a loop never has two jobs.

#### Parts

| File in `src/` | What it does |
|---|---|
| `animations/queue/animation-queue.ts` | `AnimationQueue`: the names and options of the queues, and `add(tx, loop)`. Never starts, changes or creates anything |
| `animations/animations.service.ts` | `create(tx, input)`: `choose(preset)`, insert (`on conflict (user_id) where <open> do nothing`), `queue.add`, all in the caller's transaction. Returns the id, or `undefined` when there is an open loop. T-B.6 puts its checks around it |
| `animations/worker/loop-store.ts` | Every change of a row by the worker, each one a single update with a condition on the old status |
| `animations/worker/loop-runner.ts` | `run(id, signal)` and `giveUp(id)`: the rules below. Knows nothing about pg-boss, so the tests call it directly |
| `animations/worker/loop-files.ts` | Stores the three files as `<loop id>.mp4`, `.gif`, `.jpg`, so a second try overwrites the first. The stand-ins; T-B.5 replaces them |
| `animations/worker/animation-worker.ts` | Connects pg-boss with the runner: start, stop, errors |
| `animations/providers/wait-for-result.ts` | Asks a provider until there is a result, a failure or the deadline. Shared by the runner and `live-check.ts` |
| `database/describe-error.ts` | What may be logged about an error |
| `worker.module.ts`, `worker.ts` | The second entry point: an application context without HTTP. Logs `Worker ready` |

`StorageProvider` gets `read(key)`. `AnimationProvider` gets `readonly canRestart: boolean`: whether the same loop may be submitted again when the job is lost. Only `ffmpeg` says yes. `mock` says no, so that the tests with it follow the rules for money.

#### What the worker does with a job

It reads the row first, every time:

| The row | What happens |
|---|---|
| does not exist (the user was deleted), `succeeded`, `failed` | Nothing |
| `canceled` | With a job id: `provider.cancel`. Otherwise nothing |
| `queued` | Read the photo, then claim: `queued → processing` with `started_at`, in one update that needs `queued`. Only who wins it submits |
| `processing`, no job id | `canRestart`: submit again. Otherwise `failed` (`submit_lost`), the reserved price stays. **Never sent again** |
| `processing`, with a job id | Go on asking |

```mermaid
sequenceDiagram
  participant Q as pg-boss
  participant W as Worker
  participant DB as animation
  participant P as Provider
  Q->>W: job (id of the loop)
  W->>DB: queued → processing, started_at
  Note over W,DB: crash before this: may still be sent
  W->>P: submit
  Note over W,P: crash here: nobody knows, never sent again
  P-->>W: job id
  W->>DB: provider_job_id
  Note over W,DB: crash after this: go on with the id
  loop until a result or the time limit
    W->>DB: canceled meanwhile?
    W->>P: getStatus, fetchResult
  end
  W->>DB: succeeded, files, bill
  W-->>Q: done
```

The answers of `submit`:

| Answer | Row | Reserved price |
|---|---|---|
| a job | Store the id, whatever the status is by now, and write it to the log first. When the update fails, try it again until the time limit. If the row is no longer `processing`, cancel the job at the provider | stays |
| `refused`, `retryable` | Back to `queued`, `started_at` empty; the handler throws, and the queue tries later | stays, it will be sent |
| `refused` | `failed` with the reason | 0 |
| `unknown`, or any other error | `failed` with the reason | stays |

While it waits:

- It asks every 3 s (fal) or 0.5 s (ffmpeg, mock). `unavailable` means: ask again.
- **Canceled**: T-B.6 only writes `canceled` into the row. The worker sees that at its next look and calls `provider.cancel`: this is the process that submitted the job, as ffmpeg and mock need it.
- **Time limit**: `ANIMATION_TIME_LIMIT_SECONDS`, counted from `started_at`, so a restart does not extend it. It also ends "completed" without a result. Then `provider.cancel` (its failure changes nothing) and `failed` (`time_limit`). The reserved price stays; a bill that was seen on the way is stored.
- **The provider failed**: ask for the bill of the failed job. When that answer is lost, ask again until the time limit. Then `failed` with the reason and the bill, or without a bill.
- `job_lost` of ffmpeg: submit once more in this run. A second loss ends the run with an error, so the retries of the queue are the limit.
- **A result**: store the files, then `processing → succeeded` with keys and bill. If the row is no longer `processing` (canceled meanwhile), delete the files again.

`giveUp(id)`, for a dead letter: `queued` → `failed` (`gave_up`), the reserved price goes to 0, because nothing was sent. `processing` → `failed` (`gave_up`), the price stays, and `provider.cancel` if there is a job id. A provider that this process does not have (the setting was changed) does not stop it.

**Stopping** (SIGTERM, Ctrl+C): fetch no more jobs and end the waiting. A `submit` on its way gets up to 10 s, so that its id is stored. The jobs go back to the queue, and the next worker goes on. The whole stop must fit into the 15 s of `check-dev.mjs`.

#### Errors and logs

- `describeError(error)`: when a failed query is anywhere in the chain of causes, only the code, the constraint and the lines of the stack below the message. Never the message or the detail, also not of the driver's error, because PostgreSQL quotes values there. The message is cut off the stack by its length, not by a pattern, because a prompt can look like a line of a stack. If that is not possible, no stack.
- The handler catches everything, logs `describeError`, and throws a new error with only a short code and no cause: pg-boss stores what it gets. The same for its `error` event.
- **For the human**, as warnings in the log of the worker (alarms: T-B.10):
  - after a loop of a fal model failed: when at least 3 of the last 5 finished loops of this model failed, with the model, the count and `ANIMATION_FAL_MODEL` as the switch. Counted from `animation`, no new state;
  - when a bill is higher than the reserved price: loop id, model, both amounts, and that the prices are in `fal-models.ts`.

#### Config

`ANIMATION_TIME_LIMIT_SECONDS`: whole number, 5 to 3600, default 300. Omni took up to 61 s in T-B.1, so this leaves five times that. It goes into `env.ts`, `.env.example` and `passThroughEnv` in `turbo.json`.

#### `pnpm dev`

`nest start --watch` compiles once and restarts one program. That program becomes `apps/backend/dev.mjs`, which starts `dist/main.js` and `dist/worker.js`, each with `node --watch-path` as today. A second `nest start --watch` would delete the `dist` of the first. `dev.mjs` ends when both have ended, passes SIGTERM on, and does not die at the first SIGINT, because the terminal sends it to all. A worker that crashes must not stop the API.

The entry in `APPS`: `worker`, ready at `/^backend:dev:.*\bWorker ready\b/`, no port, no page.

### Tasks

- [x] Add `pg-boss` 12.43.0, the custom migration `0011_job_queue`, and an integration test: version and drift against the package, the three queues exist without a worker. Check that `db:migrate` twice and `db:generate` change nothing.
- [x] `describeError` with unit tests (Drizzle error, bare driver error, nested causes, a prompt that looks like a stack line, an ordinary error), and `StorageProvider.read` with tests (content, missing file, bad key).
- [x] `waitForResult` from `live-check.ts`, which lets `unavailable` through when it asks for the bill of a failed job. Use it in `live-check.ts`; tests there: a failed job whose result is cut once and then gives 422 with units, and one whose bill never comes stays open for `resume`.
- [x] `canRestart` in the interface, the adapters and the contract tests; correct the comments of `MockAnimationProvider` and `AnimationJob` (only the process that canceled a mock job knows about it).
- [x] `ANIMATION_TIME_LIMIT_SECONDS` in `env.ts` (with tests), `.env.example` and `turbo.json`; `ANIMATION_PROVIDER=mock` in `test/setup/database-url.ts`, so that no integration test can meet a developer's `real`.
- [x] `AnimationQueue` and `AnimationsService.create` with integration tests: loop and job together, both gone after a rollback, second open loop, the right queue, only the id in the job.
- [x] `LoopStore` and `LoopFiles` with integration tests: each change only from the right status, two claims at once, all database checks accepted.
- [x] `LoopRunner` with integration tests for every row of the tables above, with the fake fal server and the mock: crash before, during and after the request, cancel, time limit, bills, `giveUp`.
- [x] `AnimationWorker`, `worker.module.ts`, `worker.ts` and the script `start:worker`, with integration tests through pg-boss: a loop from `create` to `succeeded`, a job taken over from a dead worker, dead letter, one ffmpeg loop at a time, stopping, nothing private in log and `pgboss.job`.
- [x] The two warnings for the human, with tests at their limits.
- [x] `dev.mjs`, the `dev` script and the entry in `APPS` of `scripts/check-dev.mjs`, with its test.
- [x] Docs: `architecture.md` (overview, Motion with the new edge `processing → queued`, how the queue's tables are upgraded, the rules for T-B.5 and T-B.6), `stack.md` (pg-boss), the queue row in `technology-choices.md` (built, link to the ADR), `README.md` (Redis line, "In progress"), and the comment of the bill in the runbook of the live check.

### Test plan

No test sends anything to a provider: `mock`, `ffmpeg` in its container, and the fake fal server only. A crash is a run that never gets its answer (the test holds it) while a second runner gets the same loop.

Unit: `describeError`, `waitForResult` with a fake clock, env, `canRestart` in the contract tests, `APPS`.

Integration, each file with its own database, because the worker takes every job it finds:

- **Money**, with the fake fal server; each case counts the requests that arrived:
  - crash before the claim: one request, `succeeded`;
  - crash after the claim, and while the answer is held: no second request, `failed` (`submit_lost`), reserved price unchanged; when the held answer comes after all, its id is stored and the job is canceled;
  - crash after the id was stored: no second request, `succeeded`;
  - two runners with the same loop at once: one request;
  - `submit` cut, or status 500: `failed`, price stays, never sent again;
  - 422: `failed`, price 0. 429: `queued` again, then sent once and `succeeded`;
  - storing the id fails once: stored at the next try, no second request.
- **Time limit** (fake clock): `test:hang`, `test:lost`, a job that was started long ago and is taken over. `test:slow` and `test:hiccup` succeed.
- **Bills**: over the reserved price (stored, warning), unknown, 422 with units, the same after one cut, never.
- **Cancel**: before the claim, while `submit` runs, while waiting, just before `succeeded` (no files left).
- **ffmpeg**: after a restart `job_lost` is made again and succeeds; two loops never run at the same time, while a mock loop goes on beside them.
- **Queue**: the cases of the task above; a storage that fails until the retries run out ends as `failed` with price 0.
- **Privacy**: a query on `animation` that fails with a prompt in its parameters, and one that breaks a check. The prompt is neither in the log nor in `pgboss.job`.

By hand in `verify-change`: `node scripts/check-dev.mjs`, and `kill -9` of a real worker process with a `test:slow` loop, then a new worker that finishes it.

### Acceptance criteria

1. The loop and its job are saved in one transaction: after a rollback neither exists.
2. The job holds only the id of the loop, and that id is also the id of the job.
3. A request to fal is sent at most once for each loop, unless fal surely refused it. Shown for a crash before, during and after the request, and for two workers at once.
4. After a crash before the request the loop is made; during it, it ends as `failed` with its price reserved; after it, the worker goes on with the stored job id.
5. Every loop that was started ends within the time limit plus the time to notice a dead worker, also when the provider says "completed" and has no result. It is then `failed`, and stays in the budget at the highest price unless a bill is known.
6. A canceled loop is canceled at the provider by the worker that submitted it. Its price stays reserved.
7. Errors are treated by their `kind`: `unknown` is never sent again, `refused` gives the price back, a retryable one is tried again with backoff, `unavailable` is asked again, `job_lost` of ffmpeg is made again.
8. When the retries run out, the loop is `failed` and does not block its user.
9. At most one ffmpeg loop runs at a time, and it does not hold up the others.
10. The bill of a failed job is asked for again when the answer was lost, in the worker and in the live check.
11. The human is warned when a fal model fails often and when a bill is over the reserved price.
12. The prompt, the message, the detail and the parameters of a failed query are neither in the log nor in the tables of pg-boss.
13. The worker is a process of its own: a long loop does not slow the API, and the API runs without it.
14. `pgboss` is created by `db:migrate`; a second run and `db:generate` change nothing; a pg-boss without its migration fails a test.
15. `pnpm dev` starts the worker, and scenario A2.3 passes with it (`node scripts/check-dev.mjs`, exit code 0).
16. The ADR, `technology-choices.md` and the README say that pg-boss is built.
17. No paid request was made, and no file with a code owner changed.

**Epic B scenarios**: this ticket makes none of them pass; they need the API (T-B.6) and the UI (T-B.7). It prepares AB.9 (criteria 5 and 7), the cancel in AB.4 (6) and AB.10. The time limit is a setting, as AB.9 asks; T-B.6 sets a short one for the test run (more than the 10 s of `test:slow`).

### Risks

- **A worker that is alive but looks dead** (blocked for more than 30 s): a second one takes the loop. The claim keeps the money safe. If the first is just submitting, the loop is lost, not paid twice.
- **A loop without a job** stays open and blocks its user: for example when nobody runs a worker for 14 days, and the queue deletes the waiting job. Accepted: the user can cancel it (T-B.6).
- **pg-boss updates** can need a migration by hand. The drift test finds that; Dependabot PRs for it will fail until somebody adds the migration.
- **`dev.mjs`** is the least tried part: signals, restarts and leftover processes. `check-dev.mjs` shows it. If Nest cannot run it through `--exec`, start the worker as a second script that waits for `dist/worker.js`, but never compile twice into `dist`.
- **Going back**: nothing in the app creates loops yet, so reverting the PR is enough. The schema `pgboss` can stay or be dropped in a new migration.

### Deviations from course

None: the course has no Motion.

### Assumptions, and open points for the human

- The time limit of 5 minutes is an assumption. It is a setting.
- "Fails often" means 3 of the last 5. It is a constant.
- **Open, does not stop this ticket**: what the runbook of the live check allows when the dashboard shows that a failed request cost nothing. The runbook keeps its rule (nothing more can be sent) until the human decides.
- `CLAUDE.md` says that `pnpm dev` runs web and backend. The human may add the worker there; the file has a code owner.
- This ticket is Motion cost control, so it is high-risk and needs the second review.

### Notes from implementing

Where the code says more than the plan, or does it in another order:

- Each job also carries the options of its queue. pg-boss copies them into a job when it is added, so a job added before the first worker had ever run would have had no heartbeat.
- A worker that loses the claim to another one ends with `claimed_by_another`, so the job stays in the queue. If it ended well, nobody would take the loop over when the faster worker dies.
- Files are deleted after a late cancel only when the loop is not `succeeded`: two workers with the same loop write the same file names.
- At the time limit the row is changed first and the provider is told after that, because a cancel at fal can take a minute to fail. A `submit` on its way is not cut off at the limit: the fal adapter ends it after 60 s, so a loop with a very short limit can end that much later.
- `ANIMATION_PROVIDER=mock` is set in `test/setup/database-url.ts`, as planned, because `vitest.config.ts` has a code owner.
- Tried once by hand (not a test): with `nest start --watch --exec "node dev.mjs"`, the API goes on after `kill -9` of the worker, both restart after a rebuild, and SIGTERM leaves no process. `node scripts/check-dev.mjs` passed (A2.3).

## For the human
<!-- only for `· you build` tickets: the parts the human writes, their files and tests, and pointers -->

## Review (round 1)
<!-- review-change: findings table · verdict -->

## Verification (round 1)

2026-12-30, on commit `55c7764`; `origin/main` has nothing that this branch lacks.

### Commands

| Check | Result |
|---|---|
| `pnpm lint` | ✅ 8 of 8 tasks (from the Turbo cache) |
| `pnpm check-types` | ✅ 6 of 6 tasks (from the Turbo cache) |
| `pnpm test` | ❌ 1 test failed. `@repo/scripts`: 1017 passed, 1 failed; backend: 910 passed; web: 496 passed; `@repo/trpc`: 185 passed |
| `pnpm build` | ✅ 4 of 4 tasks (from the Turbo cache) |
| Migrations on an empty database (throwaway project, port 5434) | ✅ 12 applied; the second `db:migrate` left the same 12 and the same columns; three queues, schema version 49 |
| `db:generate` | ✅ "No schema changes", no new file |
| `ACCEPTANCE_TICKETS=T-B.4 pnpm test:e2e` | ✅ 246 passed: `--shard=1/2` in this checkout (129), `--shard=2/2` in a temporary detached worktree with its own servers and database (117). The worktree is removed |
| `node scripts/check-dev.mjs` | ✅ exit code 0: web, backend and worker ready, both pages answered, nothing left 1.0 s after Ctrl+C |
| `node scripts/ci/guards.mjs`, `pnpm format:check` | ✅ no violations. Two `runs-code` warnings (`apps/backend/package.json`, `turbo.json`): say in the PR body what changed there |
| Scan of the diff | ✅ no secret, no new `any`, no disabled check, nothing in `e2e/acceptance` |

### The failure

`scripts/agent/merge-pr.test.mjs` → `humanGates` → "lets every migration so far through: none of them loses data":

```
0011_job_queue.sql: expected [ Array(1) ] to deeply equal []
+ "the migration apps/backend/drizzle/0010_x.sql may lose data: SET LOCAL lock_timeout = 30000"
```

- **Cause**: the merge gate knows a short list of safe statements (`SAFE_SQL` in `merge-pr.mjs`). The SQL of pg-boss has others (`SET LOCAL`, `SELECT`, `CREATE FUNCTION` with `DELETE` and `DROP TABLE` in its body, `INSERT`), so the gate leaves this migration to the human. The gate is right. The test assumes that no migration ever needs that.
- All older migrations pass: the test reads them in order, and 0011 is the last one.
- **This branch cannot fix it.** Taking out the `SET LOCAL` lines is not enough, because the functions stay. Moving the SQL out of the migration would go around the gate and against ADR 0012. The test file has a code owner (`/scripts/agent/`), and the ticket does not name it.
- **What the human must do**: a `chore(factory)` change on `main` that takes this one migration out of the list in the test, for example:

  ```js
  // The tables of pg-boss (ADR 0012): the gate leaves this one to the human.
  const FOR_THE_HUMAN = ['0011_job_queue.sql'];
  const names = readdirSync(folder).filter(
    (name) => name.endsWith('.sql') && !FOR_THE_HUMAN.includes(name),
  );
  ```

  `SAFE_SQL` should stay as it is. This suggestion was not run. Then merge `main` into this branch and repeat `pnpm test`.
- **Also for later**: `merge-pr.mjs` will refuse the PR of this ticket for the same reason, so the human merges it.

### Acceptance criteria

Test files are in `apps/backend/test/` unless a path is given; all of them passed.

| # | | Evidence |
|---|---|---|
| 1 | ✅ | `animations.service.int`: "stores neither when the transaction is rolled back" |
| 2 | ✅ | `animations.service.int`: "stores the loop and its job, which holds only the id"; seen in `pgboss.job` in the check by hand |
| 3 | ✅ | `loop-runner.int`, "is paid for once at most": crash before the claim, after it, during the request and after the answer; two workers at once; `loop-store.int`: many claims at once |
| 4 | ✅ | The same crash tests, and the check by hand below |
| 5 | ✅ | `loop-runner.int`, "the time limit": `test:hang`, `test:lost`, "is not extended by a restart"; "that was seen before the time ran out" for the bill |
| 6 | ✅ | `loop-runner.int`, "a canceled loop": five cases |
| 7 | ✅ | `loop-runner.int`: "that fal refuses" (price back; 429 goes back to the queue), "is paid for once at most" (unknown), "a loop of ffmpeg" (`job_lost`); `wait-for-result.test.ts`: "asks again when an answer was lost" |
| 8 | ✅ | `animation-worker.int`: "gives up when the retries run out, and nothing was paid"; `loop-runner.int`, "giveUp" |
| 9 | ✅ | `animation-worker.int`: "makes one loop of ffmpeg at a time, and others beside it" |
| 10 | ✅ | `loop-runner.int`: "although it failed, also when that answer was cut once"; `live-check.test.ts`: "asks again for the bill of a failed job when the answer was cut" |
| 11 | ✅ | `loop-runner.int`: "warns the human at 3 of the last 5, and not before", "that is over the highest price", "of exactly the highest price: no warning" |
| 12 | ✅ | `animation-worker.int`: "keeps the parameters and the row of a failed query out of the log and the queue"; `describe-error.test.ts` |
| 13 | ✅ | By hand: `/api/health` answered 200 before any worker had run, and in 5 ms just after the worker was killed. The worker is a process of its own. The speed of the API during a heavy ffmpeg loop was not measured |
| 14 | ✅ | The migration checks above; `job-queue.int`: "are those of the installed package" |
| 15 | ✅ | `check-dev.mjs`, exit code 0 |
| 16 | ✅ | ADR 0012, the queue row in `technology-choices.md`, the Redis line in `README.md` |
| 17 | ✅ | No file of `.github/CODEOWNERS` in the diff. The checks used the mock, ffmpeg and the fake fal server only |

### Killed worker, by hand

The built `main.js` and `worker.js` on a throwaway database, one `test:slow` loop, a temporary script (deleted):

- The loop waited as `queued` without a worker. The first worker took it and stored the job id, then got `kill -9`.
- A second worker finished it 40 s later: `succeeded`, the same provider job id, the same `started_at`, three files, `retry_count` 1.
- The prompt was neither in the log nor in `pgboss.job`. After SIGTERM the idle worker ended at once.

### Acceptance scenarios

- Epic B: no scenario names T-B.4 or an earlier ticket, so none is due. The scenarios of the shipped epics passed in the e2e run.
- A2.3 — ✅ — `node scripts/check-dev.mjs`, exit code 0.
- A2.2 — not due: `docker-compose.yml` did not change, and `pnpm dev` starts the database no differently.

No screenshots: the ticket changes no UI.

Verdict: **FAIL**

Only because of the one test above. The next step needs the human, so the status is `BLOCKED` and not `in-progress`.

## Verification (round 2)

2026-12-30, on commit `81fb32b`; `origin/main` (`7123015`) is merged in.

Since the commit of round 1 (`55c7764`) only this ticket file and `scripts/agent/merge-pr.test.mjs` changed (#151, from `main`). No file of the apps, the packages, the migrations or the e2e tests did.

### Commands

| Check | Result |
|---|---|
| `pnpm test` | ✅ `@repo/scripts`: 1019 passed, run again, with the `humanGates` test that failed in round 1; from the Turbo cache, inputs unchanged: backend 910, web 496, `@repo/trpc` 185 passed |
| `pnpm lint` | ✅ 8 of 8 tasks (7 from the Turbo cache) |
| `pnpm check-types` | ✅ 6 of 6 tasks (5 from the Turbo cache) |
| `pnpm build` | ✅ 4 of 4 tasks (from the Turbo cache) |
| `pnpm format:check` | ✅ |
| `node scripts/ci/guards.mjs` | ✅ no violations, the same two `runs-code` warnings (`apps/backend/package.json`, `turbo.json`) for the PR body |
| `git diff origin/main...HEAD -- e2e/acceptance` | ✅ empty |

Not repeated, because the fix cannot affect them: the migrations on an empty database, `db:generate`, the e2e run (246 passed), `node scripts/check-dev.mjs` (A2.3) and the killed worker by hand. Their results in round 1 stand.

### Acceptance criteria and scenarios

All 17 criteria ✅, with the evidence of round 1: the code and the tests behind it are the same. A2.3 ✅ (round 1). No scenario of Epic B is due.

For `ship-ticket`: `merge-pr.mjs` leaves `0011_job_queue.sql` to the human, so the human merges this PR.

Verdict: **PASS**

## Review (round 1)

Headless reviewer with Read, Grep and Glob only.

Summary: I read the ticket, the verification results, the commits and the diff, except the generated Drizzle snapshot (0011_snapshot.json) and the ticket file's part of the diff, which I read as a file. For context I read the fal and ffmpeg adapters, the provider interface, the animation schema with its checks, the pool, `withTimeout` and `main.ts`, and I searched the installed pg-boss code for its heartbeat and abort handling. Checked against the plan: the loop and its job in one transaction; only the id in the job; the claim before the request; crashes before, during and after the request; two workers at once; refused, retryable and unknown answers; `job_lost` of ffmpeg; the time limit, also after a restart; bills of failed jobs, also in the live check; cancel at every stage; dead letters; stopping; what is logged and what pg-boss stores; `pnpm dev`, `turbo.json` and `check-dev`. I found no path that sends a paid request twice, and no path that puts the prompt into the log or into pg-boss. The tests check behaviour and count the requests that reach the fake fal server. The file list has nothing in `e2e/acceptance`. Four findings, none of them blocking: two minor (a cancel that is skipped when the query for a warning fails, and files left behind by a loop that fails late) and two nits. Not checked, because I cannot run commands: the tests, lint, types and build; the migration on a real database and its comparison with pg-boss 12.43.0; `check-dev.mjs`; signals and restarts of `dev.mjs`; the killed worker by hand. For these I rely on the verification section. By its own account, the speed of the API during a heavy ffmpeg loop was not measured. I did not compare the changed files with CODEOWNERS myself. The lock file was not in the diff I got. The ticket is high-risk, so it still needs the second review, and the human merges it because of the migration.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | minor | apps/backend/src/animations/worker/loop-runner.ts:259 | `fail()` first writes `failed` and then awaits `checkModel()`, a second query that only serves a warning. If that query throws (database blip, pool timeout), `fail()` rejects after the row is already final. In `giveUp` (line 92 ff.) and in the `timed_out` case of `follow` (line 224) the cancel at the provider comes after `fail()`, so it is skipped. The retry of the queue then finds a `failed` row and does nothing, so the provider is never told, and a paid job runs on. The price stays reserved, so the budget is still right. | Catch and log errors of `checkModel` with `describeError` inside `fail()`, so that a failed warning never changes the course of a run. Add a test where `countFailures` rejects at the time limit and the cancel is still sent. |
| 2 | minor | apps/backend/src/animations/worker/loop-runner.ts:239 | Files of a loop that does not succeed can stay for ever. `files.save` writes the MP4, then the GIF, then the JPG. When a later write or `store.succeed` throws, the run is repeated, and if the loop then ends as `time_limit` or `gave_up`, nobody deletes `<id>.mp4`. The same happens when `files.delete` fails after a late cancel: the next run takes the `canceled` branch, which only cancels at the provider. The row has no keys (the database check demands that), so a later cleanup that reads the keys cannot find these files, and they are in the publicly served folder. | Delete the files by the id of the loop when it ends as `failed` after a job was made, and in the `canceled` branch of `run` (deleting a missing file is not an error). Or write this down as a follow-up for T-B.5, which owns the files. Test: the second `storage.save` fails until the time limit, and no file is left. |
| 3 | nit | apps/backend/src/animations/providers/wait-for-result.ts:92 | `orAborted` only listens for a future `abort` event. When the signal is aborted while `isWanted()` is awaited (line 56), the event is already over when the listener is added, so the question to the provider is not cut short. With a slow answer or a big download from fal, stopping then uses up the 10 s of `STOP_TIMEOUT_MS` instead of ending at once. No money is at risk, because the job id is stored. | Call `signal?.throwIfAborted()` again after `isWanted()`, or let `orAborted` reject at once when `signal.aborted` is true. |
| 4 | nit | docs/technology-choices.md:9 | The first cells of the queue row now link to ADR 0012, but its Source column still says "the ADR comes with the ticket". The row contradicts itself. Other rows also say _Built_, and this one does not. | Replace the end of the Source cell with a link to ADR 0012, and add _Built_ to the second column. |

High risk: yes — Motion cost control: the worker decides when a paid request to fal is sent, whether it may be repeated, and what stays reserved in the budget. The ticket also adds a hand-written migration with the pg-boss schema; it creates new objects only and changes no existing data.

Verdict: **APPROVE**. Findings (blocker / major / minor / nit): 0 / 0 / 2 / 2.

## Fixes after the reviews

2026-12-30. Two reviews: round 1 above, and the second review (`/code-review high`). The human checked the seven findings of the second one against the code and confirmed all of them. Every code fix has a test that failed on the old code.

### Round 1

| # | Answer |
|---|---|
| 1 | Fixed in `51e91c8`: `checkModel` catches and logs its own error |
| 2 | Fixed in `d5b0c73`: the files are deleted by the id of the loop when it fails, and in the `canceled` branch of `run` |
| 3 | Fixed in `d899986`: `orAborted` also ends for a signal that is already aborted |
| 4 | Fixed with the docs of this section: the queue row says _Built_, and its source is ADR 0012 |

### Second review

| # | Finding | Answer |
|---|---|---|
| 1 | A failed query for a warning skips the cancel (the same as 1 of round 1) | Fixed in `51e91c8` |
| 2 | An unanswered cancel is not tried again for a failed or deleted loop | Fixed in `dbf307c`: the run fails, so the queue repeats it, and `run` and `giveUp` cancel for a `failed` loop, too. Without a row, or when the job id could not be stored, the same run tries up to 5 times |
| 3 | A clip that is ready is thrown away after the time limit | Fixed in `013ece1`: the last question comes at the limit, or at once after it, and has 15 seconds for its answer |
| 4 | Stopping gives up on a request that fal accepts slowly | Fixed in `c0667e1`: 75 seconds, 15 more than a request may take. The grace period of the host is a follow-up in T-B.10 |
| 5 | Files of a loop that failed stay (the same as 2 of round 1) | Fixed in `d5b0c73`. Only a row that is `failed`, `canceled` or gone allows it, so the files of a loop that another worker finished stay |
| 6 | A failed loop stays `processing` while its bill cannot be read | Fixed in `e94cec2`: 30 seconds, then `failed` with an unknown bill, and the reserved price stays. The live check waits as before |
| 7 | Adding a job needs a second connection | Fixed in `f1a7b96`: a pg-boss for each call, on the transaction of the caller |

### What changed against the plan

- Stopping: up to 75 s for a `submit` on its way, not 10 s. So the stop fits into the 15 s of `check-dev.mjs` only when no request is on its way, as in A2.3.
- `run` for a `failed` loop cancels its job and deletes its files; for a deleted one it deletes the files. The plan said "nothing".
- A cancel that gets no answer makes the run fail, also at the time limit and in `giveUp`. The row is final before that, so the user does not wait for it.
- `waitForResult` asked nothing after the deadline. Now it asks once.
- The bill of a failed job is asked for 30 seconds, not until the time limit.
- Four tests expected the old behaviour of the last three points, so they now expect the new one: the unanswered cancel at the time limit and in `giveUp`, the question after the deadline, and the bill that never comes.

### Checked

`mock`, the fake `ffmpeg` and the fake fal server only; no paid request.

- `loop-runner.int` (64 tests, with all crash tests: each counts the requests that arrived), `animation-worker.int`, `animations.service.int`, `job-queue.int`, `wait-for-result`, `live-check`: passed.
- `node scripts/check-dev.mjs` (A2.3): exit code 0, nothing left 0.9 s after Ctrl+C.
- Not run here: the full suite and e2e. The driver runs them.

## Verification (round 3)

2026-12-30, on commit `068ef22`; `origin/main` has nothing that this branch lacks. After the fixes for both reviews everything ran again.

### Commands

| Check | Result |
|---|---|
| `pnpm lint` | ✅ 8 of 8 tasks (from the Turbo cache) |
| `pnpm check-types` | ✅ 6 of 6 tasks (from the Turbo cache) |
| `pnpm test` | ✅ backend 938, `@repo/scripts` 1019, web 496, `@repo/trpc` 185 passed (3 of 5 tasks from the Turbo cache) |
| `pnpm build` | ✅ 4 of 4 tasks (3 from the Turbo cache) |
| `pnpm format:check` | ✅ |
| `node scripts/ci/guards.mjs` | ✅ no violations. The same two `runs-code` warnings (`apps/backend/package.json`, `turbo.json`) for the PR body |
| Migrations on an empty database (throwaway project, port 5434) | ✅ 12 applied; the second `db:migrate` left the same 12 and the same 321 columns; three queues, schema version 49 |
| `db:generate` | ✅ "No schema changes", no new file |
| `ACCEPTANCE_TICKETS=T-B.4 pnpm test:e2e` | ✅ 246 passed, no retry: `--shard=1/2` in this checkout (129), `--shard=2/2` in a temporary detached worktree with its own servers and database (117). The worktree is removed |
| `node scripts/check-dev.mjs` | ✅ exit code 0: web, backend and worker ready, both pages answered, nothing left 0.9 s after Ctrl+C |
| Scan of the diff | ✅ no secret, no new `any`, no disabled check, no env file except the example, no file with a code owner; `git diff origin/main...HEAD -- e2e/acceptance` is empty |

### Killed worker, by hand

Repeated, because the fixes changed the runner and how a job is added. The built `worker.js` on the throwaway database, one `test:slow` loop, a temporary script outside the repo:

- The loop waited as `queued` without a worker. The first worker stored the job id, then got `kill -9`.
- The second worker finished it after 36.5 s: `succeeded`, the same provider job id, the same `started_at`, three files, `retry_count` 1.
- The prompt was neither in the log nor in `pgboss.job`. After SIGTERM the idle worker ended at once.

### Acceptance criteria

The tests named in round 1 passed again, except those that the fixes replaced. New evidence, in `apps/backend/test/` unless a path is given:

| # | | Evidence |
|---|---|---|
| 1, 2 | ✅ | As in round 1; also `animations.service.int`: "needs no second connection, also in an API that has just started" |
| 3, 4 | ✅ | The crash tests of `loop-runner.int` ("is paid for once at most") and the killed worker above; `animation-worker.int`: "waits for a request on its way when it stops, and keeps its job meanwhile" |
| 5 | ✅ | `loop-runner.int`, "the time limit", with "does not throw away a clip that was ready while no worker ran" and "is not extended for a job that still runs after it"; `wait-for-result.test.ts`: "waits only a short time for the last answer". That last answer may take up to 15 s more than the limit |
| 6 | ✅ | `loop-runner.int`, "a canceled loop" and "a late job that must be canceled" |
| 7 | ✅ | As in round 1 |
| 8 | ✅ | As in round 1, with the new cases of "giveUp" |
| 9 | ✅ | As in round 1 |
| 10 | ✅ | As in round 1; the worker now asks for 30 seconds: `wait-for-result.test.ts`: "asks for the bill of a failed job only as long as it may" |
| 11 | ✅ | As in round 1; `loop-runner.int`: "cancels the job also when the query for the warning fails" |
| 12 | ✅ | As in round 1, and seen in the killed worker above |
| 13 | ✅ | `check-dev.mjs`: a process of its own. That the API answers without a worker was seen in round 1 and not repeated: `main.ts` did not change. The speed of the API during a heavy ffmpeg loop was not measured |
| 14 | ✅ | The migration checks above; `job-queue.int`: "are those of the installed package" |
| 15 | ✅ | `check-dev.mjs`, exit code 0 |
| 16 | ✅ | ADR 0012, the queue row in `technology-choices.md` (now _Built_), the Redis line in `README.md` |
| 17 | ✅ | No file of `.github/CODEOWNERS` in the diff. The checks used the mock, ffmpeg and the fake fal server only |

### Acceptance scenarios

- Epic B: no scenario names T-B.4 or an earlier ticket, so none is due. The scenarios of the shipped epics passed in the e2e run.
- A2.3 — ✅ — `node scripts/check-dev.mjs`, exit code 0.
- A2.2 — not due: `docker-compose.yml` did not change, and `pnpm dev` starts the database no differently.

No screenshots: the ticket changes no UI.

For `ship-ticket`: `merge-pr.mjs` leaves `0011_job_queue.sql` to the human, so the human merges this PR.

Verdict: **PASS**

## Review (round 2)

Headless reviewer with Read, Grep and Glob only.

Summary: Round 2. I read the ticket with both earlier reviews, the verification, the commits and the diff, except the generated snapshot 0011_snapshot.json; the ticket file I read as a file. For context I read the fal and ffmpeg adapters, the animation schema, the pool, `withTimeout`, CODEOWNERS and parts of the installed pg-boss (start and stop, heartbeat, how a job is failed). Earlier findings: all four of round 1 and the seven of the second review are answered in the code. None was rejected. The cancel no longer depends on the warning query, files are deleted by the id of the loop only after a check of its status, an already aborted signal ends the question, and the queue row in technology-choices.md is consistent. The fix for unanswered cancels has one gap left, which is the only finding (minor): when another worker has already completed the queue job, no later run repeats the cancel. Also checked: the loop and its job in one transaction and on one connection; only the id in the job; the claim before the request; crashes before, during and after the request; refused, retryable and unknown answers; the last question after the time limit; the 30 seconds for the bill of a failed job; the 75 seconds for stopping against the 60 seconds of a request; dead letters; what is logged and what pg-boss stores; `pnpm dev`, turbo.json and check-dev. I found no path that sends a paid request twice and none that puts the prompt into the log or the queue. By the file list, nothing in e2e/acceptance and no file with a code owner changed. Not checked, because I cannot run commands: tests, lint, types and build; the migration on a real database and its comparison with pg-boss 12.43.0; check-dev.mjs; signals and restarts of dev.mjs; the killed worker by hand. For these I rely on verification round 3. I traced the finding in the code and did not reproduce it. The speed of the API during a heavy ffmpeg loop was not measured, as the verification says. The lock file was not in the diff I got. The second review for a high-risk ticket is recorded as done, but it ran before these fixes. The human merges this PR because of the migration.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | minor | apps/backend/src/animations/worker/loop-runner.ts:184 | For a late job, the cancel relies on a next run that usually does not exist. Case: worker A is submitting and is taken for dead. Worker B gets the job, finds `processing` without a job id, writes `failed` (`submit_lost`) and returns normally, so pg-boss marks the queue job as completed. Then A gets its answer, stores the id and calls `cleanUp(loop, job)`. If fal does not answer that one cancel, `cancel` throws after the first try, because `isJobStored` is true and the row exists. A's failure cannot bring the queue job back: `failJobsById` in pg-boss only touches rows with `state < 'completed'`. So nobody cancels again and the paid job runs to its end. The budget stays right, because the price stays reserved. The test 'is canceled by the next run when the loop has failed and fal did not answer' hides this, because it calls `run` by hand. The comment on `cancel` and the cleanup rule in docs/architecture.md also promise a repeat that does not come here. | In the late branch of `make` (the status after `saveJob` is not `processing`), use the in-run tries, as for a deleted user: pass `isJobStored = false` through `cleanUp` to `cancel`. Let the test expect several cancels in the same run, and correct the comment and the sentence in docs/architecture.md. |

High risk: yes — Motion cost control: the worker decides when a paid request to fal is sent, whether it may be repeated, when it is canceled and what stays reserved in the budget. The ticket also adds a hand-written migration with the pg-boss schema; it only creates new objects and changes no existing data.

Verdict: **APPROVE**. Findings (blocker / major / minor / nit): 0 / 0 / 1 / 0.

## Metrics
- Model: claude-opus-5-6
- Second review (`/security-review` or `/code-review`, high-risk tickets only): ran (`/code-review high`, 2026-12-30, 7 findings, all fixed)
- Started / shipped: 2026-12-30 / 2026-12-30 (PR open)
- Review rounds: 2
- Findings (blocker / major / minor / nit): 0 / 0 / 3 / 2 (2 minor and 2 nits in round 1, all fixed; 1 minor in round 2, open: a follow-up in T-B.6)
- Acceptance scenarios run (passed / total): 1 / 1 (A2.3, `node scripts/check-dev.mjs`); none is tagged with this ticket
- CI runs until green: 1
- Rescue interventions (count, reasons): 1 (the human merged #151, because a test with a code owner did not expect a migration that waits for the human)
- Learning interventions (count, what): 0

### Steps run by the driver
| Step | Result | Code | Model | Turns | Minutes | Output tokens | Cached tokens | Estimate, $ |
|---|---|---|---|---|---|---|---|---|
| plan | done | e3b0c44298fc | claude-opus-5-6 | 34 | 6.5 | 37570 | 1578766 | 2.58 |
| implement | done | e6cde6ebfeb9 | claude-opus-5-6 | 57 | 16.1 | 92824 | 7943536 | 5.95 |
| verify | blocked | e6cde6ebfeb9 | claude-opus-5-6 | 23 | 9.9 | 13889 | 588441 | 1.14 |
| verify | PASS | e6cde6ebfeb9 | claude-opus-5-6 | 9 | 1.2 | 2972 | 232153 | 0.43 |
| review | APPROVE | e6cde6ebfeb9 | claude-opus-5-6 | 27 | 1.7 | 11501 | 375688 | 1.6 |
| polish | skipped |  | claude-opus-5-6 | 0 | 0 | 0 | 0 | 0 |
| verify | PASS | a043aed1ff24 | claude-opus-5-6 | 22 | 11.3 | 10751 | 652614 | 0.92 |
| review | APPROVE | a043aed1ff24 | claude-opus-5-6 | 38 | 1.5 | 10542 | 685572 | 1.84 |
| ship | done | a043aed1ff24 | claude-opus-5-6 | 17 | 1.3 | 8150 | 655576 | 1.02 |
