# T-B.12 — Motion ready for production

Status: shipped
Lane: full
Branch: feat/T-B.12-motion-ready-for-production
PR: [#182](https://github.com/deysan/loopsnap/pull/182)
Learning note: docs/learning/T-B.12-motion-ready-for-production.md

## Roadmap entry
What Motion still needs before it is deployed, and what needs no AWS account. Before T-13.6 ([order](#order-of-the-tickets-that-lead-to-aws)).
- **Follow-up of T-B.3**: refuse `ANIMATION_PROVIDER=mock` in production: it is the default, and every user would get the same yellow square.
- **Follow-up of T-B.6**: the worker takes up to 75 seconds to stop, with no reserve left. A request may take 60, and the 5 tries of a late cancel about 15 more, without the time that fal needs to answer them. Measure it and give the worker more time. **Fargate allows at most 120 seconds.**
- **Follow-up of T-B.11**: write the backend tests that `e2e/acceptance/checked-elsewhere.md` marks as "No test": "Parallax" is refused when the user has no loops left (AB.16); the cookie of a real session is not in the log (AB.28); the addresses of the files of a deleted loop answer 404 (AB.31); later loops change neither the date nor the version of the stored consent, and a loop can be made after agreeing to a changed text (both AB.34).
- **Follow-up of T-B.11**: the tests look for the key of fal only in errors. Check that it is not in the log either (AB.28).
- No paid request: the mock, ffmpeg and the fake servers are enough.
- **Done when**: with production settings the API and the worker refuse to start with the mock provider; the measured time to stop is in the ticket, fits into the 120 seconds and is the number that T-B.10 uses; each of the gaps above has a test that fails without the behaviour. Then the lines "No test" in `checked-elsewhere.md` are out of date: change them through `write-acceptance`.

## Course findings
None: beyond the course.

## Plan
### Goal
Motion cannot go live with the fake provider by mistake, a deploy does not lose a loop that was paid for, and what the scenarios promise about limits, logs, deleted files and consent is proven by tests.

### Scope
- Production settings with `ANIMATION_PROVIDER=mock`, also by default, stop the API and the worker at the start.
- A late cancel gets a fixed longest time, the worker gets enough time for it, and the whole stop is measured.
- The backend tests for the gaps of AB.16, AB.28, AB.31 and AB.34.

### Out of scope
- `e2e/acceptance/checked-elsewhere.md`: it has a code owner and changes only on a `test/*` branch through `write-acceptance`, after this ticket is merged (follow-up 1).
- The ECS service and its `stopTimeout` (T-B.10), the list of all settings (T-13.6).
- No UI, API, database or cache change, so no migration and no test of the client cache.

### Design

**Refusing the mock** (`config/env.ts`). In the production part of `superRefine`, an issue on `ANIMATION_PROVIDER`: `must be real in production: mock gives every user the same test clip`. The API and the worker read the same schema (`configModuleOptions`), so one rule covers both. Nothing that uses the mock today runs with `NODE_ENV=production`: `compose` and `scripts/images/check.mjs` set `development`, and in `second-app.ts` only the web app has `production`. The migrations read only `DATABASE_URL`.

A consequence: `real` needs `FAL_KEY` and `OPENAI_API_KEY`, so a production API needs both keys even while Motion is off. Two tickets have to know it (follow-ups 2 and 3).

**The time to stop.** Found by reading the code, to be confirmed by the measurement:

| Part of the stop | Today | Planned |
|---|---|---|
| Request on its way (`REQUEST_TIMEOUT_MS`) | 60 s | 60 s |
| 5 tries of a late cancel | each one **up to 60 s**, as `cancel` uses the limit of `submit`: 300 s | 5 s each: 25 s |
| Pauses between them (1, 2, 4, 8) | 15 s | 15 s |
| Worst case | **375 s** | **100 s** |
| `STOP_TIMEOUT_MS`, when pg-boss gives up waiting | 75 s | **110 s** |
| Time of the host | 90 s in `compose`, none on ECS yet | **120 s**, the most that Fargate allows |

So more time alone is not enough: the roadmap's estimate left out the answers of fal, and with them the worst case does not fit into 120 seconds.

- `FalAnimationProvider.cancel` gets its own limit, `CANCEL_TIMEOUT_MS = 5_000`, which covers the body, too. `submit`, `getStatus` and `fetchResult` keep 60 s. A cancel may be repeated: if fal took the one we stopped waiting for, the next one gets "already completed" or is accepted again. That 5 s is enough for a healthy fal is an assumption; an ordinary cancel that fails is repeated by the queue.
- `loop-runner.ts` exports `LATE_CANCEL_MS`, computed from the tries, the pauses and `CANCEL_TIMEOUT_MS` (40 s). `STOP_TIMEOUT_MS = REQUEST_TIMEOUT_MS + LATE_CANCEL_MS + 10_000`, so it follows when one of them changes. The 10 s are for preparing the photo before the request and for the database.
- The other 10 s, up to 120, are for pg-boss to put unfinished jobs back and for closing the database.
- `docker-compose.yml`: `stop_grace_period: 120s`, and its comment.

What may still be cut off, and why that is acceptable: fetching a clip and storing its files is repeated for free by the next worker. A database that is down during the whole stop is the one case that can lose a paid job; its id is in the log, as today.

```mermaid
sequenceDiagram
  participant H as Host (ECS, compose)
  participant W as Worker
  participant F as fal
  H->>W: SIGTERM
  Note over W: takes no new job
  W->>F: the request already on its way, up to 60 s
  F-->>W: id of the paid job
  Note over W: the loop is gone or has ended meanwhile
  loop up to 5 tries, 40 s in all
    W->>F: cancel, up to 5 s
  end
  W-->>H: ends by itself, 110 s at most
  Note over H: SIGKILL after 120 s
```

**How it is measured** (once, by hand; about 2 minutes are too long for every CI run). A temporary script outside of the repo starts the real `dist/worker.js` in the worker image with `docker stop --time 120`, because there it is process 1 and a signal to itself does not end it. `NODE_OPTIONS=--import` loads a small file that sends the addresses of fal to a fake server, and refuses every other address. The loop is stored with `check_result = 'allowed'`, so OpenAI is not asked. The fake answers the request after 59 s, the user is deleted meanwhile, and no cancel is ever answered. Measured: seconds from the signal to the end, the exit code, and the number of cancels that arrived. Once with the code of `main` and once with the new one. Write down also the time without work and with a loop that only waits. No key, no request to fal or OpenAI.

**Tests for the gaps.** Each one is shown to fail once: break the behaviour for a moment, run the test, take the change back. Write the change and the failure into the ticket.

| Gap | Test | Break it with |
|---|---|---|
| AB.16 | `motion-limits.int.test.ts`, 'gives everybody new loops and the app a new budget': one minute before midnight and at its last millisecond "Parallax" gets `NO_LOOPS_LEFT`, too; after midnight it starts (for another user, as one loop at a time is allowed) | no day limit for `parallax` |
| AB.28, cookie | New file `loops.http.test.ts`: sign-up, sign-in, a loop from `create` to its end by the worker's `LoopRunner`, a refused request and a 500. Everything logged is collected (all levels of `Logger`, `console`, stdout and stderr). It holds the id of the loop and the error of the 500, and not the cookie: not as sent, not decoded, not the token alone | logging the headers of the request in an error |
| AB.28, key of fal | `loop-runner.int.test.ts`: a recognisable key, all log levels collected, checked after **each** test. One new test in which fal repeats the key in its answers to submit, status, result and cancel, and cuts a connection. It also checks that the key was sent, or the test would prove nothing | the text of an answer in `AnimationProviderError` |
| AB.31 | `loops.http.test.ts`, for the local folder and for S3: the addresses of the video, the GIF and the still picture, as the API gives them, answer 200 before 24 hours; after `AnimationsCleanup` all three answer a JSON 404. The same for a discarded loop. The files of a shared loop still answer 200 | a cleanup that forgets the GIF |
| AB.34, later loops | `motion-limits.int.test.ts`: consent, then loops on that and on the next day; the stored rows are still exactly the first one | an update of `agreed_at` in `request` (a `give` there changes nothing, as it keeps the first date) |
| AB.34, changed text | The same file: after the change all fal styles get 428, "Slow zoom" and "Parallax" start; the old version is refused; after the new one a fal style starts, and both versions are stored with their own dates | `isGiven` that looks for the first version |

Two traps for `loops.http.test.ts`:
- The cleanup works on the loops of all users, so it needs a database of its own: `LoopWorld` and `createApp(world.url, …)`.
- `LoopWorld.clear` deletes every file of its storage, and the app serves the local files from `UPLOAD_DIR`, which all test files share. So set `UPLOAD_DIR` to a folder of its own in `vi.hoisted`, before `AppModule` is loaded, and give the world that folder.

### Tasks
- [x] Refuse the mock in production in `config/env.ts`. Tests in `env.test.ts` (the default and an explicit `mock` are refused, `real` with both keys is accepted, development and test keep the mock; the two existing production cases get `real`). A test that loads `AppModule` and `WorkerModule` with production settings: both reject and name `ANIMATION_PROVIDER`. Comments in `.env.example`
- [x] Measure the stop with the code as it is, as described above, and write the numbers under "Measured" in this ticket
- [x] `CANCEL_TIMEOUT_MS` in the fal adapter, with tests: a cancel without an answer and one whose body never ends are `unavailable` after that limit; a submit keeps 60 s
- [x] `LATE_CANCEL_MS` and the new `STOP_TIMEOUT_MS`, with tests: the pauses that a runner really makes plus 5 limits are `LATE_CANCEL_MS`; `STOP_TIMEOUT_MS` leaves at least 10 of 120 seconds. `stop_grace_period: 120s`
- [x] Measure again with the new code and write the numbers down
- [x] Tests for AB.16 and both parts of AB.34 in `motion-limits.int.test.ts`
- [x] The key of fal is in no log line: `loop-runner.int.test.ts`
- [x] `loops.http.test.ts`: the files of a deleted loop answer 404, with both storages
- [x] `loops.http.test.ts`: the cookie of a real session is in no log line
- [x] Documents: the 75 seconds in `architecture.md`, ADR 0012 and ADR 0016; the mock in production in `architecture.md` and `motion-safety.md`; in the roadmap `stopTimeout` = 120 for T-B.10 with the measured time, and follow-ups 2 and 3 in T-13.6 and T-13.7

### Test plan
- **Unit**: the schema, both modules at the start, the limit of a cancel, the sums of the times.
- **Integration**: the six rows of the table above. All existing tests of the worker stay as they are, above all 'waits for a request on its way when it stops'.
- **By hand**: the measurement. Both images with `NODE_ENV=production`, otherwise valid settings and no `ANIMATION_PROVIDER` end with exit code 1 and name the setting; no value of a secret is in the log.
- **e2e**: no new scenario. The full suite runs in `verify-change`, and with it those of Epic B, as the worker changes. `docker-compose.yml` changes, so `verify-change` also repeats A2.2 and A2.3.

### Acceptance criteria
1. With production settings the API and the worker refuse to start with `ANIMATION_PROVIDER=mock` and without the setting. The exit code is 1, and the message names the setting and what to do.
2. With `real` and both keys the same settings are accepted. Development, the tests, `pnpm stack:up` and the check of the images go on with the mock.
3. The measured time to stop in the worst case is in this ticket, before and after. After: all 5 cancels were sent, the worker ended by itself, and it took less than 110 seconds.
4. The longest stop follows from the limits in the code, and a test fails when it no longer fits into 120 seconds with 10 to spare.
5. T-B.10 in the roadmap names `stopTimeout` 120 and the measured time; `compose` uses 120 as well.
6. AB.16: with no loops left, "Parallax" is refused until midnight UTC and starts after it.
7. AB.28: neither the cookie of a real session nor the key of fal is in the log, on any level, also after errors.
8. AB.31: the addresses of the video, the GIF and the still picture of a deleted loop answer 404, with both storages; those of a shared loop still load.
9. AB.34: later loops change neither the date nor the version of the consent. After a changed text and a new consent a fal style is made, and the new version has its own date.
10. Each test of 6 to 9 was seen to fail without the behaviour; how is in this ticket.
11. No request to fal or OpenAI was sent.

The other "Then" lines of these four scenarios have their tests already (`checked-elsewhere.md`).

### Risks
- **A cancel that fal answers after more than 5 seconds** counts as lost and is repeated. Worst case: five such answers, and the clip is paid although nobody wants it, about $0.27. Roll back: raise `CANCEL_TIMEOUT_MS`; the test of criterion 4 says how far.
- **A production API that does not start** because of the new rule. That is its purpose; nothing is deployed yet.
- **Two deploys at once**: a worker that stops may live 2 minutes next to the new one. This is safe today: the row in `animation` decides who sends.

### Deviations from course
None: beyond the course.

### Follow-ups
1. After the merge, on a `test/*` branch through `write-acceptance` (the human merges): replace the "No test" lines for AB.16, AB.28, AB.31 and AB.34 in `checked-elsewhere.md` by the names of the new tests, and the sentence about the key of fal.
2. T-13.6: running both images "as in production" needs `ANIMATION_PROVIDER=real`. With made-up keys and `ANIMATION_FAL_ENABLED=false` nothing is sent, and "Slow zoom" and "Parallax" work.
3. T-13.7: the API goes live before the worker (T-B.10). It needs `real` and both keys from the start, and `ANIMATION_DAILY_BUDGET_USD=0` until the worker runs, or loops wait in the queue for nobody.
4. T-B.10 (review round 1, finding 2, a nit): measure how fast fal answers a cancel. In the same change say in the comment of `CANCEL_TIMEOUT_MS` that a repeated cancel is accepted again or gets "already completed", and that 5 seconds is an assumption, not measured.

## Measured
On 2027-01-02, in the worker image with 0.5 vCPU and 1 GB, `docker stop --time 120`, a network without a way out and a fake fal. The times count from the signal.

| Case | Code of `main` | New code |
|---|---|---|
| No work | 0.2 s, exit code 0 | 0.1 s, exit code 0 |
| A loop that waits for its clip | 0.1 s, exit code 0 | 0.1 s, exit code 0 |
| **Worst case**: fal answers the request after 59 s, the user was deleted meanwhile, no cancel is answered | **killed after 120.2 s** (exit code 137), **1 of 5** cancels sent | **99.1 s**, exit code 0, **5 of 5** cancels sent (at 58.9, 64.9, 71.9, 80.9 and 94.0 s) |

- No request went anywhere but to the fake, and the made-up keys were not in the log.
- For the new code its compiled `dist` was mounted over the one in the image: the disk of Docker was too full for a second image. The packages are not the same: the local worker image was built before T-14.1 and lacks `@aws-sdk/client-s3`. Verification repeated the run with the `node_modules` of the checkout: 99.2 s, 5 of 5 cancels.
- Production settings without `ANIMATION_PROVIDER` and with `mock`, run the same way, `dist/main.js` and `dist/worker.js`: all four end with exit code 1 and `ANIMATION_PROVIDER: must be real in production: mock gives every user the same test clip`. No secret is in the log.

## Each test was seen to fail
The behaviour was broken for a moment, the test was run, and the change was taken back.

| Gap | The change | What failed |
|---|---|---|
| AB.16 | `request` asks for no free place when the style is `parallax` | 'gives everybody new loops and the app a new budget': `started` instead of 429 |
| AB.28, cookie | `TrpcErrorLogger` adds the headers of the request | 'has the loop and the error of a user, but never the cookie of the session': the cookie is in the log |
| AB.28, key of fal | `cancel` throws the text of the answer; and, separately, `safeReason` lets every text through | 'is in no log line when fal repeats it in every answer' and the check after each test, both times |
| AB.31 | the cleanup forgets the GIF | 'answer 404 once a loop has waited for 24 hours, and not before' and 'answer 404 after the loop was discarded', with both storages: the GIF answers 200 |
| AB.34, later loops | `request` sets `agreed_at` to now | 'keeps its date and its version when the user makes loops later' |
| AB.34, changed text | `isGiven` looks for the version of the code, not for the current one | 'is needed again after the text has changed, and only for the styles of fal': `started` instead of 428 |

## For the human
<!-- only for `· you build` tickets: the parts the human writes, their files and tests, and pointers -->

## Verification (round 1)

2027-01-02, on 9d5a083. `origin/main` has nothing that this branch does not have.

Verdict: **PASS**

### Commands

| Check | Result |
|---|---|
| `pnpm lint` | pass, 8 tasks (all from the Turbo cache, for the same files) |
| `pnpm check-types` | pass, 6 tasks (all from the Turbo cache) |
| `pnpm test` | pass: backend 1487, web 645, trpc 220, scripts 962 tests (the backend ran, the others came from the Turbo cache) |
| `pnpm build` | pass, 4 tasks (3 from the Turbo cache) |
| `ACCEPTANCE_TICKETS=T-B.12 pnpm test:e2e`, in two parts at the same time | pass, 294 tests, no repeat: our own e2e tests and Epics 1 to 9 (172) in the main checkout, Epics 10 to 12 and B (122) in an extra worktree |
| `node scripts/check-dev.mjs` (A2.3) | pass, exit code 0 |
| `node scripts/ci/guards.mjs` | pass, 21 files, no violations, no warnings |
| Scan of the diff | no secret (only made-up keys in tests), env file, transcript, disabled check or new `any`; no file with a code owner |
| `git diff origin/main...HEAD -- e2e/acceptance` | empty |

Not due: migrations on an empty database and `db:generate` (no schema or migration changed), and the UI smoke test (no UI changed).

### The stop, measured again
With a new script, not the one of the step before: `dist/worker.js` of this branch as process 1, 0.5 vCPU and 1 GB, `NODE_ENV=production`, `docker stop --time 120`, a fake fal; every other address is refused and written down.

| Case | Time from the signal | Exit code | Cancels sent |
|---|---|---|---|
| No work | 0.0 s | 0 | none |
| A loop that waits for its clip | 0.1 s | 0 | none |
| Worst case | **99.2 s** | 0 | 5 of 5, at 59.0, 65.1, 72.1, 81.1 and 94.1 s |

No other address was asked for, and none of the made-up secrets was in the log.

**A note under "Measured" does not hold for the image that is here now**: "The packages are the same". `loopsnap-worker` was built on 2027-01-01, before T-14.1 (#181). It has no `@aws-sdk/client-s3`, and the `dist` of this branch does not start with its packages. So this run took only Node and ffmpeg from the image, and the code and `node_modules` from the checkout. The result is the same. The time of `main` (killed after 120.2 s) was not measured again.

### Acceptance criteria

| # | Result | Evidence |
|---|---|---|
| 1 | ✅ | `dist/main.js` and `dist/worker.js` in a container, each without the setting and with `mock`: all four end with exit code 1 and `ANIMATION_PROVIDER: must be real in production: mock gives every user the same test clip`; no secret in the log. `production-start.test.ts`; `env.test.ts`, "refuses the mock provider of Motion when it is …" |
| 2 | ✅ | The worker of the measurement started with production settings, `real` and both keys. `env.test.ts`, "accepts https addresses, a private secret and the real providers of Motion" and "allows the mock provider in …". The e2e run and `pnpm dev` use the mock. `pnpm stack:up` and `scripts/images/check.mjs` set `NODE_ENV=development`: read, not run here; CI runs `check.mjs` on the PR |
| 3 | ✅ | "Measured" has both numbers; measured again: 99.2 s, exit code 0, 5 of 5 cancels |
| 4 | ✅ | `animation-worker.test.ts`, "can end a paid request and cancel it before the host kills the worker"; `loop-runner.int.test.ts` compares the real pauses with `LATE_CANCEL_MS`; `fal-animation.provider.test.ts`, "end a cancel … after 5 seconds" and "give every other request 60 seconds" |
| 5 | ✅ | T-B.10 in the roadmap: `stopTimeout` 120, the worst case took 99; `stop_grace_period: 120s` in `docker-compose.yml`, checked by "gets the same time from Docker Compose" |
| 6 | ✅ | `motion-limits.int.test.ts`, "gives everybody new loops and the app a new budget" |
| 7 | ✅ | `loops.http.test.ts`, "has the loop and the error of a user, but never the cookie of the session"; `loop-runner.int.test.ts`, "is in no log line when fal repeats it in every answer" and the check after each test |
| 8 | ✅ | `loops.http.test.ts`, with the local folder and S3: "answer 404 once a loop has waited for 24 hours, and not before", "answer 404 after the loop was discarded", "still load for a loop that was shared" |
| 9 | ✅ | `motion-limits.int.test.ts`, "keeps its date and its version when the user makes loops later" and "is needed again after the text has changed, and only for the styles of fal" |
| 10 | ✅ | The table above, and seen again here: with all six behaviours broken, each of these tests failed (see below) |
| 11 | ✅ | The tests and the e2e run use the mock and fake servers, the measurement refused every address but the fake, and no real key is in this sandbox's settings |

**Criterion 10 again.** In the extra worktree: no day limit for "Parallax", the headers in the error of tRPC, a cleanup that forgets the GIF, `agreed_at` set by `request`, `isGiven` with the version of the code. The tests of AB.16, AB.28 (cookie), AB.31 (both storages) and both parts of AB.34 failed for the expected reason. For the key of fal, the text of the answer in `cancel` was not enough: `AnimationProviderError` filters it, so the test failed only because the reason was another one. With `safeReason` letting every text through, the key was in the log and the check after the test failed. All changes were taken back.

### Acceptance scenarios

| Scenario | Result | Evidence |
|---|---|---|
| Epics 1 to 12, every scenario with a test | ✅ | The e2e run |
| AB.1 to AB.15, AB.17 to AB.27, AB.29, AB.32 to AB.39 | ✅ | The e2e run |
| AB.16, AB.28, AB.31 | ✅ | No Playwright test (`checked-elsewhere.md`). The backend tests named there passed in `pnpm test`, and the gaps are closed by criteria 6, 7 and 8 |
| AB.34, the stored consent | ✅ | Criterion 9 |
| AB.30 | not due | Belongs to T-B.9, which is not shipped |
| A2.2 | ✅ | `docker-compose.yml` changed, so by hand in the throwaway project: the row was there after `down` and `up`; after `down -v` and `up` the database was there and the table was gone |
| A2.3 | ✅ | `check-dev.mjs`: web, backend and worker ready, both addresses answer, nothing left 0.8 s after Ctrl+C |
| A2.1, A2.8, A2.9, A3.4, A3.15 | CI | As `checked-elsewhere.md` says |

## Review (round 1)
<!-- review-change: findings table · verdict -->

## Review (round 1)

Headless reviewer with Read, Grep and Glob only.

Summary: I read the whole diff, the ticket with its plan and verification, and the full current code of loop-runner.ts, animation-worker.ts and fal-animation.provider.ts, the relevant part of env.ts, and the test helpers (LoopWorld, storages, createApp, vitest config). Checked: - Mock refused in production: the rule is in the schema that both programs use. Compose and scripts/images/check.mjs set NODE_ENV=development, and a comment in ci.yml says the same, so I found no user of the mock that breaks. - Time to stop: 60 s for the request + 5 x 5 s + 15 s of pauses = 100 s, with STOP_TIMEOUT_MS at 110 s and the host at 120 s. The sum is derived from the constants and tested against the pauses the runner really makes. The cancel limit also covers the body of the answer. Submit, status, result and download keep 60 s. An ordinary cancel that fails is still repeated by the queue. - Gap tests: AB.16, AB.28 (cookie and key of fal), AB.31 with both storages, and both parts of AB.34 assert behaviour. The log tests also assert that the log is not empty and that the key was sent. The new HTTP test has its own database and upload folder. - Documents: the places that said 75 seconds are updated in the architecture document, ADR 0012, ADR 0016 and the roadmap entry of T-B.10. - Scope: e2e/acceptance and the files with a code owner are not in the list of changed files. Updating checked-elsewhere.md is correctly left as a follow-up. No blocker, major or minor finding; two nits about wording. Could not check without running a command: the test, lint, type and e2e results, the measured stop times, the exit codes of the real programs, that each gap test fails when its behaviour is broken, and that pg-boss keeps the job's heartbeat during the longer stop. For the first five I rely on the verification record; for the heartbeat, on the existing test 'waits for a request on its way when it stops, and keeps its job meanwhile', which I did not read in full. That 5 seconds is enough for the real fal to answer a cancel is an unmeasured assumption, which the plan names as a risk.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | nit | docs/tickets/T-B.12.md:151 | The note under "Measured" says "The packages are the same". Verification round 1 found that the worker image now on this machine was built before T-14.1, has no @aws-sdk/client-s3, and cannot start the dist of this branch. The roadmap (T-B.10) links to this section, so a reader who repeats the measurement as described gets a worker that does not start. | Correct the sentence, or add that verification repeated the run with the node_modules of the checkout (99.2 s, 5 of 5 cancels) because the local image was too old. |
| 2 | nit | apps/backend/src/animations/providers/fal-animation.provider.ts:31 | The comment says that after a cancel fal took too late, "the next one gets 'already completed'". The plan says the next one may also simply be accepted again (200 or 202, which `cancel` handles). The comment also does not say that 5 seconds is an assumption about fal, which the plan does say. Somebody who tunes the constant would not learn that from the code. | Write that the next one is accepted again or gets "already completed", and that 5 seconds is assumed to be enough for a healthy fal, not measured. |

High risk: yes — The change touches Motion cost control: it shortens the time limit of every cancel of a paid fal job from 60 to 5 seconds, and changes how long a stopping worker waits to store or cancel a paid job. It also decides when production starts with the paid provider. There is no change to auth, uploads or migrations, and nothing is deployed.

Verdict: **APPROVE**. Findings (blocker / major / minor / nit): 0 / 0 / 0 / 2.

## Metrics
- Model: claude-opus-5-6
- Second review (`/security-review` or `/code-review`, high-risk tickets only): ran (`/code-review high`, 2027-01-02, no important findings)
- Started / shipped: 2027-01-02 / 2027-01-02 (PR open)
- Review rounds: 1
- Findings (blocker / major / minor / nit): 0 / 0 / 0 / 2 (1 corrected in this file, 1 is follow-up 4)
- Acceptance scenarios run (passed / total): all of the shipped tickets pass; this ticket has none of its own
- CI runs until green: 1 so far (no red run; the green one is still to come)
- Rescue interventions (count, reasons): 0
- Learning interventions (count, what): 0

### Steps run by the driver
| Step | Result | Code | Model | Turns | Minutes | Output tokens | Cached tokens | Estimate, $ |
|---|---|---|---|---|---|---|---|---|
| plan | done | e3b0c44298fc | claude-opus-5-6 | 27 | 3 | 20033 | 1089292 | 2.17 |
| implement | done | ff973c472893 | claude-opus-5-6 | 51 | 15 | 39376 | 4304363 | 3.38 |
| verify | PASS | ff973c472893 | claude-opus-5-6 | 32 | 23.1 | 20718 | 1723739 | 1.69 |
| review | APPROVE | ff973c472893 | claude-opus-5-6 | 25 | 0.9 | 6083 | 310031 | 1.07 |
| ship | done | ff973c472893 | claude-opus-5-6 | 15 | 1.4 | 7779 | 576541 | 0.87 |
