# T-B.6 — API, quotas and cost control

Status: BLOCKED: merge a chore(factory) PR that fixes the flaky driver test in scripts/factory/testing/fake-claude.mjs (code owner; the patch is in docs/tickets/T-B.6.md, "CI is red"), then merge main into this branch
Lane: full
Branch: feat/T-B.6-api-quotas-and-cost-control
PR: [#159](https://github.com/deysan/loopsnap/pull/159)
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
None: beyond the course.

## Plan

### Goal

A signed-in user can ask for a loop, follow it, cancel it, discard it and share it as a post, all through the API. No user can go around the 3 loops a day, and the app never spends more than its daily budget. The user still sees nothing new: the UI is T-B.7.

### Scope / Out of scope

In:

- `animations.create`, `get`, `list`, `cancel`, `discard`, `consent` and `limits`; `posts.create` with a loop; the loop in the answers of `posts.*`;
- the refusals in their fixed order, the limit per user, the global budget, the switch for the fal styles, the consent;
- the scheduled cleanup of the files of discarded and expired loops;
- `test:fail-once` of the fake provider;
- the follow-ups in the roadmap entry: private data in the error logs, the late cancel, the connection in the test of the story cleanup.

Out:

- **Everything the user sees, and the polling itself**: T-B.7. Decided here: the page polls `animations.get` until a final status, and there is no SSE. The answers are made for that.
- The safety check, the limit of 10 attempts and its setting, taking the consent back, reports: T-B.8.
- Deleting an uploaded photo that nothing uses any more. Today only the story cleanup deletes photos. An upload that was never posted already stays for ever, and so does the photo of a discarded loop. Suggested follow-up: one cleanup for all unused uploads.

### Design

[ADR 0013](../adr/0013-motion-limits-in-postgresql.md): the limits are counted from the rows of `animation`, under two locks. All paths are in `apps/backend/src/` unless they say otherwise.

#### Data

**No migration.** The tables of T-B.2 have all columns, checks and indexes: the day of a user reads `animation_user_id_created_at_idx`, the budget of a day `animation_created_at_idx`.

A day is the UTC day of `created_at`, written from the clock of the app.

| Question | Rows of today | Counted |
|---|---|---|
| How many loops has the user used? | their own | `queued`, `processing`, `succeeded`, and `canceled` with a `started_at` |
| What has the app spent? | all | `sum(coalesce(billed_cost_usd, reserved_cost_usd))`, whatever the status |

A loop that is being made counts as used, and comes back when it fails. `create` never meets one, because an open loop is refused earlier, so one condition serves both `create` and `limits`.

#### Config

In `config/env.ts` (with tests), `.env.example` and `dev.passThroughEnv` of the root `turbo.json`:

| Name | Values | Default |
|---|---|---|
| `ANIMATION_DAILY_BUDGET_USD` | digits with an optional fraction, checked as text (`/^\d{1,6}(\.\d{1,6})?$/`) and then turned into a number. Refuses an empty value, spaces, a minus, `1e3` and `NaN` | 1 |
| `ANIMATION_FAL_ENABLED` | exactly `true` or `false`, turned into a boolean | `true` |
| `ANIMATION_DAILY_LOOPS_PER_USER` (our name) | whole number, 1 to 1000, also checked as text | 3 |

`test/setup/database-url.ts` sets all three for the integration tests (budget 1000, `true`, 3), so that a developer's root env file cannot change a result. Tests of the budget make their own service with their own numbers.

#### Contracts (`packages/trpc/src/schemas`)

| Name | Shape |
|---|---|
| `createPostInput` | a union: `{ image, caption }` or `{ animationId, caption }`. The other key is `z.never().optional()` in each, so both together are refused and none is dropped in silence. Tried with the installed Zod: a bad caption or key still gives its own message, not `invalid_union` |
| `postSchema.animation` | new: `animationFilesSchema.nullable()`, null for a photo. Never the prompt, the loop's id or its style. `image` stays the uploaded photo |
| `motionLimitsSchema` | `{ isAvailable, falStyles: 'available' \| 'switched_off' \| 'budget_used_up', hasConsent, loopsPerDay, loopsLeft, resetsAt }`. No amount of money |

`animationSchema`, `animationPageSchema`, `animationIdInput`, `listAnimationsInput`, `createAnimationInput` and `motionConsentInput` exist (T-B.2).

#### API

All of `animations.*` uses `TrpcAuthMiddleware` (401) and takes the user only from the session. An extra `userId` in the input is dropped by Zod.

| Procedure | Input → output | What it does |
|---|---|---|
| `create` (mutation) | `createAnimationInput` → `animationSchema` | the rules below |
| `get` (query) | `animationIdInput` → `animationSchema` | 404 for a loop of somebody else and for one that does not exist, with the same message |
| `list` (query) | `listAnimationsInput` → `animationPageSchema` | own loops, newest first, paged as in ADR 0009. The open loop, if there is one, is always the first |
| `cancel` (mutation) | `animationIdInput` → `animationSchema` | below. 404 as in `get` |
| `discard` (mutation) | `animationIdInput` → `animationSchema` | closes a waiting loop as `discarded`. A second time: the same answer. 409 when it is being made or was shared, 404 as in `get` |
| `consent` (mutation) | `motionConsentInput` → `{ version }` | stores the consent with `on conflict do nothing`, so the first date stays. 409 when `version` is not the current one |
| `limits` (query) | none → `motionLimitsSchema` | what T-B.7 needs to show the styles, the loops left and when they come back |
| `posts.create` | `createPostInput` → `postSchema` | with `animationId`: shares the loop |

**Creating a loop**, in `AnimationsService.request(userId, input)`, one transaction:

```mermaid
sequenceDiagram
  participant API as animations.create
  participant DB as PostgreSQL
  participant W as Worker
  API->>DB: lock the row of the user (for no key update)
  Note over API,DB: requests of one user now go one after the other
  API->>DB: own upload? consent? open loop? loops of today?
  opt style of fal
    API->>DB: global lock (pg_advisory_xact_lock)
    API->>DB: spent today + highest price ≤ budget?
  end
  API->>DB: loop with its reserved price, and its job
  API->>DB: commit, both locks end
  W->>DB: takes the job
```

The first reason that is true is the answer. The numbers are those of `epic-b.md`:

| # | Reason | Code | The message must say |
|---|---|---|---|
| 1 | no session | 401 | (middleware) |
| 2 | wrong input; or the photo is not an own upload (`requireOwnUpload`) | 400 | (exists) |
| 3 | budget is 0 | 412 `PRECONDITION_FAILED` | Motion is "not available" at the moment |
| 4 | fal style, switch is off | 412 | this style is "not available" at the moment |
| 5 | fal style, no consent for the current version | 428 `PRECONDITION_REQUIRED` | "agree" first that the photo goes to other companies |
| 6 | open loop. One that has waited 24 hours is closed as `expired` first | 409 `CONFLICT` | one loop at a time |
| 7 | no loops left today | 429 | all loops of "today" are used |
| 8 | too many attempts: T-B.8 puts it here | — | — |
| 9 | fal style, `spent + highest price > budget` | 429 | the app has reached today's "limit" for this style, and it is not the user's own |

- Every refusal is a Nest `HttpException`, so `HttpExceptionMiddleware` gives it its code. 412 and not 503: a 5xx would become a generic 500 there, and a switch that a person has set is no fault of the server. 7 and 9 have the same code; T-B.7 shows the message and reads `limits` again.
- **`isFalPreset` decides 4, 5 and 9**, also with the mock. There is no second list.
- **The user's row is locked first**, then the upload, then the budget: always in this order, so two requests cannot wait for each other. The unique index of T-B.2 stays as the last guard: when `create(tx, …)` returns `undefined`, the answer is 409.
- **The global lock is taken only by fal styles, last**, and is held until the commit. The free styles never wait for it. The sum must be read by a statement after the one that takes the lock: under `read committed` only that one sees what the request before has stored.
- The sum and the comparison are made in SQL with `numeric`, so $0.54 is enough for exactly two loops of $0.27.
- `now` is read once, after the user's row is locked, and used for the day, the 24 hours and `created_at`.
- Everything uses the connection of the transaction. A second one per request could block the pool (ADR 0012).

**`cancel`** is one update with the condition `queued` or `processing`: status `canceled`, `finished_at`, and `reserved_cost_usd = 0` when the loop was still `queued`, because then surely nothing was sent. Otherwise its price stays reserved. When the loop had already ended, nothing changes and the answer is the loop as it is: the user clicked too late, and that is no error. The API never asks a provider: the worker sees the status and cancels the job.

**Sharing** is `closeAsShared(tx, userId, id, now)` in `animations/share-loop.ts`, a function like `requireOwnUpload`, called by `PostsService.create` in its transaction: read the own loop (404; 409 when it does not wait, before the photo is checked, because the photo of a loop that is over may be deleted), `requireOwnUpload` for its photo, close it as `shared` in one update that needs `succeeded`, not closed and `finished_at` less than 24 hours ago, then insert the post with `image = source_image`. When the update changes nothing: 409, and the message says which it is: not ready, already shared, or no longer kept. No limit, switch or budget is asked, so a finished loop can be shared when fal is off.

**What a loop looks like** (`animations/animation.mapper.ts`, the only place that shapes one, as `toPost`):

- `expiresAt` is `finished_at` + 24 hours while it waits, otherwise null.
- A loop that has waited 24 hours is shown as `closedReason: 'expired'`, also when no cleanup has run yet.
- `files` only while it waits or when it was shared.
- Never the error, the provider, the model or a price.

`selectPosts` gets a left join on `animation` with only the three keys, so no query of a feed ever loads a prompt.

#### Parts

| File | What it does |
|---|---|
| `animations/animations.module.ts`, `animations.router.ts` | wiring; the router only hands calls on |
| `animations/animations.service.ts` | `request`, `get`, `list`, `cancel`, `discard`, `limits`. `create(tx, …)` of T-B.4 stays the part that stores loop and job, and gets `createdAt` from its caller |
| `animations/motion-limits.ts` | the settings, the UTC day, both counts, the two locks |
| `animations/motion-consent.ts` | store a consent, ask for it. The current version is a parameter with the default `MOTION_CONSENT.version`, so a test can change the companies |
| `animations/animations.cleanup.ts` | the scheduled cleanup |

#### The cleanup

`AnimationsCleanup`, every hour in the backend, like `StoriesCleanup`:

1. Close loops that have waited 24 hours as `expired`, in one update.
2. For each loop that is `discarded` or `expired` and still has keys (at most 500 in a run): delete the three files, then empty the three keys. In this order, so that a failure leaves the keys and the next run tries again. Deleting a missing file is no error.

It needs no lock: a closed loop never opens again, the worker does not touch it, and a share needs an open one. One loop that fails is logged with `describeError`, and the others go on. The row, its cost and the uploaded photo stay.

#### `test:fail-once`

Only with the mock, `create(tx, …)` looks whether this user already has a loop with the same prompt. If not, it stores the model `test_fail`, and the mock fails every job with that model. So the row carries the answer to the worker, and neither the provider interface nor the table changes. With the real providers the word is ordinary text.

#### Follow-ups

- **Error logs**: `TrpcErrorLogger` and `StoriesCleanup` log `describeError(error)` and nothing else of the error.
- **Late cancel**: when the status after `saveJob` is not `processing`, `LoopRunner.make` treats the cancel as the last chance: up to 5 tries in the same run, as for a deleted user. If all fail, the run still rejects, so the queue repeats it when it can.

### Tasks

- [x] Private logs: `TrpcErrorLogger` and `StoriesCleanup` use `describeError`; tests with a failed query that has a prompt in its parameters, and an ordinary error that keeps its message and stack. In `stories.cleanup.int.test.ts` close the connection of "keeps the photo of a loop that is shared while the uses are counted" in `finally` with `other.release(true)`.
- [x] Late cancel in `LoopRunner.make`; change the test "is canceled by the next run when the loop has failed and fal did not answer" to several cancels in one run, and add one where fal answers at the third try. Correct the comment of `cancel`, `docs/architecture.md` and ADR 0012.
- [x] The three settings in `env.ts` with unit tests (each accepted and refused value of the table above), `.env.example`, `turbo.json` and `test/setup/database-url.ts`.
- [x] Contracts: `createPostInput`, `postSchema.animation`, `motionLimitsSchema`, the output of `consent`, with unit tests; `animation: null` in the mapper for now and in the web test helper `makePost`.
- [x] `motion-consent.ts` with integration tests: first date kept, old and unknown version refused, new version with its own date.
- [x] `motion-limits.ts` and `AnimationsService.request` with integration tests: every refusal and their order, both counts, both locks, midnight, one connection.
- [x] `test:fail-once` with tests: first request fails, second works, another user starts anew, no effect with the real providers.
- [x] `animation.mapper.ts`, `get`, `list`, `cancel`, `discard` and `limits`, with unit tests of the mapper and integration tests; `LoopWorld.cancel` uses the real one.
- [x] `AnimationsModule` and `animations.router.ts`, `trpc:generate`, and HTTP tests: codes, messages, no session, foreign and missing loop, a forged `userId`.
- [x] Sharing: `share-loop.ts`, `PostsService.create`, the join in `selectPosts` and `toPost`, with integration tests in all three lists (feed, profile, saved).
- [x] `AnimationsCleanup` with integration tests on a fake clock, and a test of its schedule like `stories.schedule.test.ts`.
- [x] Docs: `architecture.md` (overview line, Motion, the rules "for the code that comes next" that are now built, the new cleanup), `README.md` ("In progress"), and in `docs/roadmap.md` under T-B.7 the notes at the end of this plan. Then an early run of the six scenarios (`ACCEPTANCE_TICKETS=T-B.6`).

### Test plan

No UI and no client cache change, so there are no React Query cases here; they belong to T-B.7. Nothing is sent to a provider: the mock and the fake fal server only. Tests of the budget and of the cleanup use a database of their own, because both look at all rows.

**Unit**: env values; contracts (`image` and `animationId` together, neither, a bad caption in both forms); the mapper (one ms before and at 24 hours, shared, discarded with keys, failed: no error text in the answer); `TrpcErrorLogger`; the schedule.

**Integration**:

- **Order of the refusals**: for each neighbouring pair of the table, a request for which both are true gets the first one. A refused request leaves no row in `animation` and no job in `pgboss.job`.
- **Limit per user**: ten at once with three left and with one left: one starts, nine get 409. Counted: succeeded, shared, discarded, expired, canceled after the start. Not counted: failed, canceled in the queue. Another user is not affected.
- **Budget**: five users at once and $0.60: two loops; exactly $0.54: two; $0.53: one. A bill below the reserved price makes room; a failed loop with a bill counts, and one with an unknown bill counts with its reserved price; canceled in the queue costs 0, after the start it stays reserved. Slow zoom and parallax start with a used-up budget and do not change the sum. Budget 0: nothing starts.
- **The lock really works**: hold the global lock in one connection; a fal request waits and a Slow zoom does not; after the first one commits, the waiting one sees its price.
- **One connection**: `request` works with a pool of one.
- **Midnight UTC** (fake clock): at 23:59 both limits are used up, at 00:00 both are whole. A loop made at 23:59 and billed after midnight counts for the old day.
- **24 hours** (fake clock): at 23:59 the loop waits and can be shared; at 24:00 it cannot, and a new one can be created without a cleanup.
- **Cancel against the worker's claim**, both at once: either canceled with price 0 and never sent, or canceled with its price reserved.
- **Sharing**: two at once: one post, the other 409; own, foreign, missing, not ready, failed, discarded, expired; the photo is locked against `StoriesCleanup`; works with the switch off and the budget used up.
- **Cleanup**: Ada's loop at 23:59 stays; at 24:00 its files are gone and the row, its cost and the photo stay; a discarded one goes at once; a shared one of two days ago stays; a second run changes nothing and logs nothing; a storage that fails once leaves the keys, and the other loops are still cleaned.
- **Privacy**: a failed insert through `animations.create` logs neither the prompt nor the parameters. No answer of `posts.*` has the prompt.

**e2e**: AB.9, AB.13, AB.15, AB.18, AB.34 and AB.36 (`@T-B.6`). The full suite is run in `verify-change`.

### Acceptance criteria

1. `animations.create`, `get`, `list`, `cancel` and `discard` work for the user's own loops. Without a session each answers 401, and a loop of somebody else looks exactly like one that does not exist.
2. A finished loop can be shared as a post with `posts.create { animationId, caption }`, once, by its owner, within 24 hours. The post has the addresses of the video, the GIF and the still picture, and never the prompt.
3. The refusals have the order and the codes of the table above, and a refused request stores nothing: no loop, no job, no price.
4. A user can start at most `ANIMATION_DAILY_LOOPS_PER_USER` loops that count per UTC day, and one at a time, however many requests arrive at once.
5. The reserved and billed prices of a UTC day never go over `ANIMATION_DAILY_BUDGET_USD` when a loop starts, also when many ask at once. The highest price is reserved in the transaction that stores the loop; the bill replaces it.
6. With the budget used up or `ANIMATION_FAL_ENABLED=false`, only the three fal styles are refused. With a budget of 0, all five are.
7. A fal style needs a stored consent to the current version. The first date stays, and a new version needs a new consent.
8. The three settings refuse a wrong value at the start, an empty budget included, and reach the servers of `pnpm dev`.
9. `animations.limits` says how many loops are left, when they come back, which styles work and whether the user has agreed, without an amount of money.
10. The API never asks a provider: status comes from the database, and a cancel is carried out by the worker.
11. The files of discarded loops, and of loops that waited 24 hours, are deleted by the scheduled cleanup. Row, cost and uploaded photo stay.
12. A failed query logs neither its message nor its parameters, in tRPC and in the story cleanup.
13. A cancel that fal does not answer is tried up to 5 times in the same run when the loop ended during its request.
14. Posts with a plain photo behave as before.
15. No paid request was made, and no file with a code owner changed.

**Epic B scenarios that this ticket makes pass** (`epic-b.spec.ts`; `expectRefusal` always wants a JSON error with a message, 4xx and not 401):

| Scenario | "Then" lines and exact checks | Criterion or test |
|---|---|---|
| AB.9 | `test:hiccup` succeeds and counts once; `test:hang` is `failed` within 60 s and does not count; two more loops, then 429 | 4 |
| AB.13 | a foreign photo, an unknown name and an address: 4xx. An unknown style, nothing, no prompt, 201 characters: exactly 400. `list` is empty | 1, 3 |
| AB.15 | one of ten starts, the others 4xx, never 5xx; one more while it waits: 4xx; after three: exactly 429, message matches `/today\|\bday\b\|daily/i`; shared loops can still be read | 3, 4. "Not an attempt" is checked in T-B.8 |
| AB.16 (no browser test) | both limits before and after midnight UTC | 4, 5: integration test with a fake clock |
| AB.18 | two of five start; the others 4xx with `/limit/i`; "Slow zoom" and "Parallax" go on and count; again refused; after the third, 429; with budget 0 all five styles are refused, not 500, `/not available/i`, and `list` is empty | 5, 6. That the budget did not change: integration test |
| AB.34 | refused with `/consent\|agree/i`, nothing stored; both free styles work; no `isAdult`, `isAdult: false` and version 999: 4xx; without a cookie: 401; a forged `userId` does not agree for Ada; after her own consent a loop is made. The helper `agree` tries the versions 1 to 20 and takes the first that is accepted, so every other one must be refused | 7. Dates, the new version and "nothing handed over": integration tests |
| AB.36 | all three fal styles refused with `/not available/i`, not 500; `list` empty; three free loops work after that | 6 |

**Parts of scenarios of T-B.7** that `checked-elsewhere.md` expects here: AB.31, the cleanup and sharing too late (2, 11). The API half of AB.12 (1) gets HTTP tests here; its browser test is tagged T-B.7.

**Left to later tickets**: everything about the safety check and attempts in AB.18, AB.34 and AB.36 (T-B.8); what the open dialog says (T-B.7).

### Risks

- **Money**: a wrong sum or a missing lock lets more paid loops start than the budget allows. The credit at fal is prepaid, which is the last limit. This is Motion cost control, so the ticket is high-risk and needs the second review.
- **A deleted user takes the prices of their loops along** (cascade), so the budget of that day would forget them. The app has no way to delete an account today. Whoever adds one must keep the costs.
- **Waiting requests hold connections**: ten requests of one user can hold all ten of the pool for a moment. The transactions are short and never ask for a second connection. A limit on attempts comes in T-B.8.
- **Stopping the worker**: the tries of a late cancel add up to about 15 seconds after a request of up to 60, which is the whole 75 seconds that the worker gives itself. This is already so for a deleted user. T-B.10 must give the host more time.
- **Going back**: set `ANIMATION_DAILY_BUDGET_USD=0`, which stops every new loop without a deploy of code. There is no migration to undo, but posts with loops may exist: the old code shows them as ordinary photos.

### Deviations from course

None: the course has no Motion.

### Assumptions

- Hourly is often enough for the cleanup: no reader sees an expired loop, so the delay costs only disk space. Its files have random names, but who has an address can load them until then.
- `discard`, `consent` and `limits` are not in the roadmap's list of procedures. The scenarios need the first two (AB.6, AB.34). `limits` is here, not in T-B.7, because it uses the same counts as `create`.

### Notes for T-B.7 (into the roadmap with the docs task)

- Poll `animations.get` until a final status. To find the open loop after a reload, read the first entry of `animations.list`.
- After any refusal of `create`, show its message and read `animations.limits` again. 428 opens the consent dialog; 409 from `consent` means that its text is out of date.
- When the answer to a share is lost, the next try gets 409. Then read the loop: `closedReason: 'shared'` means that the post exists.

## For the human
<!-- only for `· you build` tickets: the parts the human writes, their files and tests, and pointers -->

## Review (round 1)
<!-- review-change: findings table · verdict -->

## Verification (round 1)

On 2026-12-31, commit `56a22ff`. The branch has everything from `origin/main`.

### Commands

| Check | Result |
|---|---|
| `pnpm lint`, `pnpm check-types` | ✅ 13 of 13 tasks, all run now (`--force`, nothing from the Turbo cache) |
| `pnpm test` | ✅ backend 1204, `@repo/scripts` 897, web 496, `@repo/trpc` 197, all run now (`--force`) |
| `pnpm build` | ✅ 4 of 4 tasks (3 from the cache) |
| `node scripts/ci/guards.mjs`, `pnpm format:check` | ✅ 54 files, no violation. One warning: `turbo.json` runs code, so the PR body must say what changed there (three names in `dev.passThroughEnv`) |
| `db:generate`, `trpc:generate` | ✅ no schema change, no difference in the generated router |
| `ACCEPTANCE_TICKETS=T-B.6 pnpm test:e2e` | ✅ 252 of 252. Run in two halves at the same time, each file once: 118 in the main checkout (own tests, epics 1 to 6, Epic B), 134 in an extra worktree of the same commit (epics 7 to 12) |
| A2.2, in the throwaway compose project | ✅ due, because the `dev` task in `turbo.json` changed. Migrations run on the empty database; a row is still there after `down` and `up`; 0 tables after `down -v` and `up` |
| A2.3, `node scripts/check-dev.mjs` | ✅ due for the same reason. Exit code 0 when run alone. It failed in the first run, which I had disturbed myself: see below |
| UI smoke test | not due: no UI changed |
| Scan of the diff | ✅ no secret, no disabled check, no env file except the example, no transcript, no file with a code owner, no migration. The only new `any` are the placeholders in the generated `server.ts`. `git diff origin/main...HEAD -- e2e/acceptance` is empty |

### The first run of A2.3 failed

`no answer from http://localhost:4000/api/health`: the API had said that it was ready and was then starting again. At that moment I ran `pnpm install` in a new worktree next to it.

- **Cause**: the install next to it. I repeated that three times, and the same failure came back once. Without an install the check passed 12 of 12 times, three of them with all 6 processors busy.
- **Probably why** (not proved): pnpm links the same package files into both checkouts, so the watchers of `pnpm dev` see changes and restart the API.
- **Not from this ticket**: its diff only adds three names to `passThroughEnv`. Nothing to fix here. Do not run `pnpm install` in a worktree while `check-dev.mjs` runs.

### Acceptance criteria

Test files are in `apps/backend/test/` unless they say otherwise.

| # | Result | Evidence |
|---|---|---|
| 1 | ✅ | `animations.http.test.ts`: "starts, shows, lists and cancels a loop of the user", "%s needs a session" (all seven procedures), "shows a loop of somebody else as one that does not exist"; `own-loops.int.test.ts` |
| 2 | ✅ | `share-loop.int.test.ts`: files and closing, "happens once, however many requests arrive at once", "is possible for 24 hours, also without a cleanup", "shows the loop in the feed, on the profile and in the saved posts, never the prompt"; `animations.http.test.ts`: "shares a finished loop once, through `posts.create`" |
| 3 | ✅ | `motion-limits.int.test.ts`: "%s comes before everything after it, and nothing is stored", for all 7 reasons, with code and message; it counts loops and jobs. 401 as in 1 |
| 4 | ✅ | `motion-limits.int.test.ts`: "lets one of ten requests at once start" (3 and 1 left), which loops count, "midnight UTC"; AB.15 |
| 5 | ✅ | `motion-limits.int.test.ts`: five users at once with $0.60, 0.54, 0.53, 0.27 and 0.26; bills, failed and canceled loops; "is counted under a lock that only the styles of fal wait for"; AB.18 |
| 6 | ✅ | `motion-limits.int.test.ts`: "the switch, the consent and the budget stop %s" (3 styles), "only a budget of 0 stops %s" (2 styles); AB.18, AB.36 |
| 7 | ✅ | `motion-consent.int.test.ts`: first date kept, unknown versions refused, "asks again when the companies change"; AB.34 |
| 8 | ✅ | `src/config/env.test.ts`: "takes %s=%s", "refuses %s=\"%s\"", with an empty budget. `turbo run dev --dry=json` with the three variables set lists all three as passed to the server |
| 9 | ✅ | `motion-limits.int.test.ts`: "limits" and "midnight UTC" compare the whole answer, so an amount of money would fail |
| 10 | ✅ | Read in the code: `AnimationsService` uses of the providers only `choose` (name, model, highest price); `cancel` is one update of the row. The worker's side: `loop-runner.int.test.ts`, "is canceled at the provider while the worker waits, by the same process" |
| 11 | ✅ | `animations.cleanup.int.test.ts` (one ms before and at 24 hours, discarded, shared, a file that cannot be deleted; row, cost and photo stay); `src/animations/animations.schedule.test.ts`, "runs every hour" |
| 12 | ✅ | `src/trpc/trpc-error-logger.test.ts`; `stories.cleanup.int.test.ts`, "logs a failed query without its parameters"; `animations.http.test.ts`, "logs neither the prompt nor the parameters when a loop cannot be stored" |
| 13 | ✅ | `loop-runner.int.test.ts`: "is canceled in the same run when the loop has failed meanwhile" (third try), "is canceled by the next run, if one comes, when fal did not answer 5 times" |
| 14 | ✅ | All scenarios and own e2e tests of the earlier epics pass; `src/posts/post.mapper.test.ts` gives `animation: null` for a photo |
| 15 | ✅ | The e2e run and `check-dev.mjs` use the mock and no real key, the tests the mock and a fake fal server. No file with a code owner in the diff |

### Acceptance scenarios

| Scenario | Result | Evidence |
|---|---|---|
| AB.9, AB.13, AB.15, AB.18, AB.34, AB.36 | ✅ | `epic-b.spec.ts`, all six ran and passed |
| AB.16 | ✅ | no browser test: `motion-limits.int.test.ts`, "gives everybody new loops and the app a new budget" (fake clock) |
| AB.31, the part of this ticket | ✅ | no browser test: the cleanup (11) and sharing too late (2) |
| AB.18, AB.34, AB.36: budget unchanged, nothing handed over | ✅ | no browser test: a refused request leaves no loop, so no price, and no job (3) |
| Epics 1 to 12 | ✅ | all their tests passed in the same run; A2.2 and A2.3 above. The other scenarios without a test are checked by CI |

Verdict: **PASS**

## Review (round 1)

Headless reviewer with Read, Grep and Glob only.

Summary: Checked by reading: the diff of the code, tests, configuration, ADRs, architecture, roadmap and learning note, the ticket file, the verification results, and the surrounding code (loop store, runner and worker, animation and post schemas, providers, queue, upload ownership, error description, keyset paging, HTTP error mapping). - Limits and budget: the order of the refusals matches epic-b.md and the codes map correctly to tRPC. The user's row is locked before the counts, and the budget lock is taken last, only for fal styles, with the sum read in a later statement. The sum is numeric in SQL. I found no lock order that could deadlock between create, share, cancel and the two cleanups. - Cancel: the reserved price goes back to 0 only from `queued`, decided in the same update, so it is safe against the worker's claim. - Ownership: every procedure uses the session user, and a foreign loop answers 404 like a missing one. - Sharing: closing the loop and inserting the post are one transaction, with a conditional update and a unique constraint behind it. Post queries select only the three file keys, never the prompt. - Late cancel, settings, consent, expiry after 24 hours and the file cleanup follow the plan. The list of changed files has no migration and nothing under e2e/acceptance. The three findings are two minor and one nit; none blocks the merge. Not checked, because I could not run commands: the tests, type check, lint, build, e2e and acceptance runs (I rely on the verification report), whether the generated router is current, the real behaviour of the locks under load, the query plans, and the Zod messages of the new union. I read the diff file and not git itself, so I also rely on the report that the branch is up to date with main. No real provider was involved.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | minor | apps/backend/src/stories/stories.cleanup.ts:31 | The first query of `deleteExpired` is outside the try block. When it fails, the error reaches the wrapper of @nestjs/schedule (dist/schedule.explorer.js:123), which calls `logger.error(error)` with the raw DrizzleQueryError: its message, its stack and its parameters. Criterion 12 and docs/architecture.md ("TrpcErrorLogger, the two cleanups and the worker log errors only through it") say that this never happens. The only parameter today is a timestamp, so nothing private leaks, but the stated rule is not true. The new AnimationsCleanup does handle this case. | Wrap the lookup in the same try/catch as `AnimationsCleanup.deleteFiles` and log `describeError(error)`. Add a test in which the first select fails. |
| 2 | minor | apps/backend/test/own-loops.int.test.ts:175 | `select 1 from pg_locks where not granted` sees the whole PostgreSQL server, and the integration test files run in parallel against one container with several databases. A lock wait in another file's database ends the `waitFor` before this test's own request is waiting. The transaction then commits early, and the test passes without exercising the race. The same query is at share-loop.int.test.ts:194 and 227. The advisory variant at motion-limits.int.test.ts:331 expects exactly 1 row, so a waiting advisory lock in another database can satisfy it early or make it time out. | Look only at the test's own database, for example by joining pg_stat_activity on pid with `datname = current_database()`. One shared helper in test/support can replace the four copies. |
| 3 | nit | apps/backend/src/animations/animations.cleanup.ts:58 | Each run takes the 500 loops with the oldest `closed_at`. Loops whose files can never be deleted keep their keys and stay at the front, so 500 of them would stop the cleanup of all newer loops. The limit itself has no test either. | Accept it with a comment, or page past the loops that failed within the same run. Add a small test of the limit, for example with the limit as a parameter. |

High risk: yes — The ticket is Motion cost control: the daily budget, the limit per user, the switch for the fal styles, the consent gate, and how often a paid job is canceled. It also adds authorization on the user's own loops. The second review has to be recorded before the merge.

Verdict: **APPROVE**. Findings (blocker / major / minor / nit): 0 / 0 / 2 / 1.

### Answers to round 1

- **1 (minor)**: fixed. `StoriesCleanup.deleteExpired` catches a failed search too and logs only `describeError(error)`. New test: "logs a failed search for expired stories without its parameters".
- **2 (minor)**: fixed. `LoopWorld.waitForBlocked` in `test/support/loops.ts` replaces the four queries and looks only at the test's own database. A temporary test with two databases showed that it ignores a lock wait in the other one, which the old query saw.
- **3 (nit)**: fixed with the smaller suggestion. A comment at `MAX_LOOPS` accepts the limit and says why, and a new test covers it: "takes the 500 oldest loops in a run, and the next run takes the others". The limit is no parameter of `deleteFiles`, because the scheduler calls that method and may pass arguments of its own.

## Verification (round 2)

On 2026-12-31, commit `052f62c`. The branch has everything from `origin/main`. Since round 1 only the two cleanups (`stories.cleanup.ts`; in `animations.cleanup.ts` only a comment) and the backend tests have changed, so this round runs what they can affect.

### Commands

| Check | Result |
|---|---|
| `pnpm lint`, `pnpm check-types` | ✅ 8 of 8 and 6 of 6 tasks. The backend ran now; the other packages have not changed and came from the Turbo cache |
| `pnpm turbo run test --filter=backend` | ✅ 1206 of 1206 in 77 files, run now: the 1204 of round 1 and the 2 new ones |
| `pnpm turbo run build --filter=backend` | ✅ run now |
| `node scripts/ci/guards.mjs`, `pnpm format:check` | ✅ 54 files, no violation. The same warning as in round 1: the PR body must say what changed in `turbo.json` |
| `ACCEPTANCE_TICKETS=T-B.6 pnpm test:e2e … --project acceptance` | ✅ 59 of 59: `epic-b` and `epic-12` in the main checkout (40), `epic-10` in an extra worktree of the same commit (19). Epics 10 and 12 are the ones about stories |
| Scan of the diff | ✅ since round 1: no secret, no disabled check, no new `any`, no file with a code owner. `git diff origin/main...HEAD -- e2e/acceptance` is empty |

Not repeated, because nothing they check has changed since round 1: the tests of `web`, `@repo/trpc` and `@repo/scripts`, the build of `web`, the other e2e files, the migrations and `db:generate`, `trpc:generate`, A2.2 and A2.3. CI runs its full suite on the PR. No UI smoke test: no UI changed.

### Acceptance criteria

| # | Result | Evidence |
|---|---|---|
| 11 | ✅ | `animations.cleanup.int.test.ts`, with the new "takes the 500 oldest loops in a run, and the next run takes the others" |
| 12 | ✅ | `stories.cleanup.int.test.ts`: "logs a failed query without its parameters" and the new "logs a failed search for expired stories without its parameters", which closes finding 1 of the review |
| 2, 5 and the cancel of 1 | ✅ | `share-loop.int.test.ts`, `motion-limits.int.test.ts` and `own-loops.int.test.ts` pass with the new `waitForBlocked`, which looks only at the test's own database (finding 2) |
| The others | ✅ | Evidence as in round 1. Their code has not changed, and their backend tests ran again in this round |

### Acceptance scenarios

| Scenario | Result | Evidence |
|---|---|---|
| AB.9, AB.13, AB.15, AB.18, AB.34, AB.36 | ✅ | `epic-b.spec.ts`, all six ran and passed |
| AB.16, AB.31 (the part of this ticket) | ✅ | no browser test: the integration tests named in round 1 ran again and passed |
| Epics 10 and 12 | ✅ | `epic-10.spec.ts`, `epic-12.spec.ts` |
| Epics 1 to 9 and 11 | ✅ in round 1 | not repeated, see above |

Verdict: **PASS**

## Review (round 2)

Headless reviewer with Read, Grep and Glob only.

Summary: I read the whole diff against main, the ticket with round 1 and its answers, and the round 2 verification. I also read the loop runner and store, the animation schema, the post columns for loops, upload ownership, describeError, the provider choice, the story cleanup and the refusal order in epic-b.md. Round 1 findings, all three closed: 1. `StoriesCleanup.deleteExpired` now catches a failed search and logs only `describeError(error)`. A new test makes that search fail. 2. `LoopWorld.waitForBlocked` joins `pg_stat_activity` and filters on `current_database()`. It replaces the four server-wide queries. 3. The limit of 500 loops per cleanup run is accepted in a comment, with a reason that holds: each stuck loop is logged as an error in every run. A new test covers the limit. Checked again by reading: - Refusals: the order matches epic-b.md, and a refusal rolls back the whole transaction. - Locks: the order is user, upload, budget. I found no deadlock between create, share, cancel and the two cleanups. The sum is read in a statement after the budget lock and compared as `numeric`. - Cancel: the reserved price goes back to 0 only from `queued`, decided in the same update, so it is safe against the worker's claim. - Ownership: every procedure takes the user from the session, and a foreign loop answers 404 like a missing one. - Sharing: a conditional update and the post insert are in one transaction, backed by the unique constraint on `post.animation_id`. Post queries select only the three file keys. - Late cancel: up to 5 tries in the same run, as planned. - Scope: the list of changed files has no migration, nothing under `e2e/acceptance`, and nothing outside the ticket. I found no new problem worth reporting. Not checked, because I could not run commands: - Tests, types, lint, build and the e2e and acceptance runs: I rely on the verification report. In round 2 it repeated only what the fixes can affect; the rest was last run in round 1. - Whether the generated tRPC router is current, and whether the branch is up to date with main. - How the locks behave under real load, and the query plans. - Any real provider: the report says that only the mock and a fake fal server were used.

No findings.

High risk: yes — Motion cost control: the daily budget and its lock, the limit per user, the switch for the fal styles, the consent gate, and the retries when a paid job is canceled. It also adds authorization on the user's own loops. The second review must be recorded before the merge.

Verdict: **APPROVE**. Findings (blocker / major / minor / nit): 0 / 0 / 0 / 0.

## Second review

`/code-review high` on 2026-12-31, on commit `e4c9372`: one finding. The tool called it "important". Checked against the code it is real but minor, because the app can only spend too little, and it needs a refusal in the short time of the request.

| # | Severity | File:line | Finding | Fix |
|---|---|---|---|---|
| 1 | minor | apps/backend/src/animations/worker/loop-runner.ts:211 | A loop that ends while its request is on its way (canceled, or failed by another worker) keeps its reserved price for the day, also when the provider then surely refuses the request. `release` and `end(…, { isUnused: true })` change only a loop that is still `processing`. | Fixed: `LoopStore.giveBack` sets only `reserved_cost_usd` to 0, for a `canceled` or `failed` loop without a job id and without a bill. The runner calls it only after a sure refusal, after `release` or `end`. |

- **One condition more than the finding asks for**: `giveBack` also compares `started_at` with that of the refused request. After `release` another worker can claim the loop and send a request of its own, and the price of that one must stay reserved.
- **Not changed**: the status, the error and `finished_at` stay, and a canceled loop that was started still counts for the user's day. After a lost or unknown answer the price stays reserved.
- **Tests**: 6 in `loop-runner.int.test.ts` ("a loop that ended while its request was on its way"); the 4 about a refusal failed before the fix. 1 in `loop-store.int.test.ts` for the conditions.
- **Checked after the fix**: `loop-runner`, `loop-store`, `animation-worker`, `motion-limits` and `own-loops` (157 of 157 tests), lint and check-types of the backend, `format:check`. Only the fake fal server was used, no paid request. The full suite was not repeated; CI runs it on the PR.

## Verification (round 3)

On 2026-12-31, commit `97a20b9`. The branch has everything from `origin/main`. Since round 2 only the fix of the second review has changed code (`831efd7`: `loop-runner.ts`, `loop-store.ts`, their two test files and a line in `docs/architecture.md`), so this round runs what the worker can affect.

### Commands

| Check | Result |
|---|---|
| `pnpm lint`, `pnpm check-types` | ✅ 8 of 8 and 6 of 6 tasks, all from the Turbo cache: the same files had already passed after the fix |
| `pnpm turbo run test --filter=backend --force` | ✅ 1213 of 1213 in 77 files, run now: the 1206 of round 2 and the 7 new ones |
| `pnpm turbo run build --filter=backend` | ✅ the backend was built now, `@repo/trpc` came from the cache |
| `node scripts/ci/guards.mjs`, `pnpm format:check` | ✅ 56 files, no violation. The same warning as before: the PR body must say what changed in `turbo.json` |
| `ACCEPTANCE_TICKETS=T-B.6 pnpm test:e2e epic-b --project acceptance` | ✅ 6 of 6, with the mock provider and the worker |
| Scan of the diff | ✅ since round 2: no secret, no disabled check, no new `any`, no migration, no file with a code owner. `git diff origin/main...HEAD -- e2e/acceptance` is empty |

Not repeated, because the fix changes nothing they check: the tests of `web`, `@repo/trpc` and `@repo/scripts`, the build of `web`, the other e2e files, the check of the migrations, `db:generate`, `trpc:generate`, A2.2 and A2.3. CI runs its full suite on the PR. No UI smoke test: no UI changed.

### Acceptance criteria

| # | Result | Evidence |
|---|---|---|
| 5 | ✅ | `loop-runner.int.test.ts`, "a loop that ended while its request was on its way": 4 tests in which the price goes back after a sure refusal, 2 in which it stays after a cut answer or an error of fal. `loop-store.int.test.ts`: "gives the price back only for an ended loop without a job, a bill or a later start". `motion-limits.int.test.ts` passes again |
| 4 | ✅ | The same tests compare the whole row: only the price changes, so a canceled loop that was started still counts for the day. AB.15 |
| 13 | ✅ | `loop-runner.int.test.ts`: the tests of the late cancel pass with the changed runner |
| The others | ✅ | Evidence as in rounds 1 and 2. Their code has not changed, and their backend tests ran again in this round |

### Acceptance scenarios

| Scenario | Result | Evidence |
|---|---|---|
| AB.9, AB.13, AB.15, AB.18, AB.34, AB.36 | ✅ | `epic-b.spec.ts`, all six ran and passed |
| AB.16, AB.31 (the part of this ticket) | ✅ | no browser test: the integration tests named in round 1 ran again and passed |
| Epics 1 to 12 | ✅ in rounds 1 and 2 | not repeated: they make no loops, and only the worker has changed |

Verdict: **PASS**

## Review (round 3)

Headless reviewer with Read, Grep and Glob only.

Summary: I read the whole code, test, config and docs diff against main, the ticket with both earlier rounds and the second review, and the round 3 verification. I also read the full loop runner and loop store, the animation schema, upload ownership, describeError, the provider choice and the order of refusals in epic-b.md. **New since round 2: the fix of the second review (831efd7)** - `giveBack` runs only after a `refused` error, which the provider contract defines as surely not taken. Lost answers and fal errors keep the reserved price. - Its single update needs status `canceled` or `failed`, the same `started_at`, no job id and no bill. A later claim by another worker, which may be paid, is therefore not touched. - It runs after `release` or `end`, so it also covers a cancel that lands just before them. A cancel after `release` finds the loop `queued` and sets the price to 0 itself. - Only the price changes, so a started and canceled loop still counts for the user's day. - If the database fails at this point, the price stays reserved, so the app can only spend too little. - The tests cover both kinds of refusal, cancel and failure by another worker, the two cases that keep the price, and the conditions of the update. **Earlier findings:** all three of round 1 are closed. The reason for accepting the limit of 500 loops per cleanup run holds, because every stuck loop is logged as an error in each run. **Checked again by reading** - Refusals: order and codes match epic-b.md, and a refusal rolls back the transaction. - Locks: always user, upload, budget. I found no deadlock between create, share, cancel and the cleanups. The sum is read in a statement after the budget lock and compared as `numeric`. - Ownership: every procedure takes the user from the session, and a foreign loop answers 404 like a missing one. - Sharing: a conditional update and the post insert are in one transaction. Post queries load only the three file keys, never the prompt. - Settings are checked as text, and an empty budget is refused. - Scope: the list of changed files has no migration, nothing under `e2e/acceptance` and nothing outside the ticket. I found no new problem worth reporting. **Not checked, because I could not run commands** - Tests, types, lint, build and the e2e and acceptance runs: I rely on the verification reports. Round 3 repeated the backend tests and the Epic B scenarios; the web, trpc and scripts tests and most other e2e files last ran in round 1. - Whether the generated tRPC router is current, and whether the branch is up to date with main. - How the locks behave under real load, and the query plans. - Any real provider: the report says that only the mock and a fake fal server were used.

No findings.

High risk: yes — Motion cost control: the daily budget and its lock, the limit per user, the switch for the fal styles, the consent gate, giving reserved prices back, and the retries when a paid job is canceled. It also adds authorization on the user's own loops. The second review is recorded in the ticket (/code-review high: 1 minor finding, fixed in 831efd7).

Verdict: **APPROVE**. Findings (blocker / major / minor / nit): 0 / 0 / 0 / 0.

## CI is red: a flaky test of the ticket driver

[Run 52951079068](https://github.com/deysan/loopsnap/actions/runs/52951079068), job `checks`: 1 of 897 tests in `scripts/` failed, `factory/run-resume.test.mjs` → "stops the step when the terminal closes, and goes on later" (`expected 16 to be 10`). The lint, type, build and other test tasks passed. The e2e tests did not run in CI, because this step comes before them.

**Not caused by this ticket**: the branch changes nothing in `scripts/`, and the same code is on `main`.

**Cause**: a race in the stand-in for `claude`, `scripts/factory/testing/fake-claude.mjs`. It writes its call to `calls.jsonl` first and takes its behaviour out of `queue.json` after that. The test sends the stop signal as soon as it sees the call. `writeFileSync` empties the file before it writes, so a SIGTERM between the two leaves an empty `queue.json`. Then every later start of the stand-in crashes in `JSON.parse('')`, the driver uses up its three attempts of `plan`, and ends with 16 instead of 10.

**Evidence**: a temporary test (deleted) ran the same scenario with a pause of 400 ms between emptying and writing `queue.json`.

| Stand-in | Pause | `queue.json` after the stop | Exit code of the second run |
|---|---|---|---|
| as on `main` | yes | empty | 16, "plan failed 3 times": the failure of CI |
| with the patch | yes | whole | 10 |
| both | no | whole | 10 |

The log of CI does not show the content of `queue.json`, so that it was empty there is concluded from the same exit code and the short time (3.5 seconds).

**The patch**: announce the call only after the queue is written. It is not on this branch, because `/scripts/factory/` has a code owner.

```diff
--- a/scripts/factory/testing/fake-claude.mjs
+++ b/scripts/factory/testing/fake-claude.mjs
@@
 const id = /T-\w+\.\d+/.exec(prompt)?.[0] ?? '';
-appendFileSync(join(dir, 'calls.jsonl'), `${JSON.stringify({ step, args, prompt })}\n`);
 
@@
 writeFileSync(queuePath, JSON.stringify(queue));
+// Last: a test may stop this process as soon as it sees the call, and the queue must be whole by then.
+appendFileSync(join(dir, 'calls.jsonl'), `${JSON.stringify({ step, args, prompt })}\n`);
```

**To go on** (the human):
1. Merge the patch to `main` in a `chore(factory)` PR.
2. On this branch merge `origin/main`, set the status back to `shipped` here and in `docs/progress.md`, and push.
3. Start the driver again. It waits for CI, which then also runs the e2e tests.

## Metrics
- Model: claude-opus-5-6
- Second review (`/security-review` or `/code-review`, high-risk tickets only): ran (/code-review high: 1 minor finding, fixed)
- Started / shipped: 2026-12-31 / 2026-12-31 (PR open)
- Review rounds: 3
- Findings (blocker / major / minor / nit): 0 / 0 / 2 / 1 (all in round 1; the minor ones fixed, the nit accepted with a comment and a test; none in rounds 2 and 3)
- Acceptance scenarios run (passed / total): 6 / 6 of this ticket (AB.9, AB.13, AB.15, AB.18, AB.34, AB.36); those of epics 1 to 12 passed in verification round 1
- CI runs until green: 2 (the first was red: a flaky test of the driver; the second is still to come)
- Rescue interventions (count, reasons): 1 (the fix of the flaky driver test is in a file with a code owner)
- Learning interventions (count, what): 0

### Steps run by the driver
| Step | Result | Code | Model | Turns | Minutes | Output tokens | Cached tokens | Estimate, $ |
|---|---|---|---|---|---|---|---|---|
| plan | done | e3b0c44298fc | claude-opus-5-6 | 33 | 4.6 | 32529 | 1220029 | 2.54 |
| implement | done | bb5c38c8ce1f | claude-opus-5-6 | 50 | 15.4 | 77664 | 5996748 | 4.89 |
| verify | PASS | bb5c38c8ce1f | claude-opus-5-6 | 35 | 12.7 | 17312 | 1465873 | 1.62 |
| review | APPROVE | bb5c38c8ce1f | claude-opus-5-6 | 42 | 1.6 | 10632 | 776485 | 1.88 |
| polish | done | 7cfb105d6013 | claude-opus-5-6 | 14 | 1.9 | 8670 | 507384 | 0.77 |
| verify | PASS | 7cfb105d6013 | claude-opus-5-6 | 15 | 5.7 | 6055 | 495630 | 0.66 |
| review | APPROVE | 7cfb105d6013 | claude-opus-5-6 | 22 | 0.8 | 4994 | 457286 | 1.57 |
| verify | PASS | 37f0ea0732fd | claude-opus-5-6 | 10 | 3 | 3693 | 257681 | 0.5 |
| review | APPROVE | 37f0ea0732fd | claude-opus-5-6 | 19 | 0.7 | 4230 | 389451 | 1.46 |
| ship | done | 37f0ea0732fd | claude-opus-5-6 | 23 | 1.8 | 9617 | 825104 | 1.06 |
| fix-ci | blocked | 37f0ea0732fd | claude-opus-5-6 | 15 | 1.4 | 7747 | 427136 | 0.94 |
