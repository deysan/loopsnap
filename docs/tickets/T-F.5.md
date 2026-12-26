# T-F.5 — Gaps left by T-F.2

Status: shipped
Lane: full, in parts (one PR each)
Branch: fix/T-F.5-typegen-race (part 1), fix/T-F.5-lint-and-dev-env (part 2), test/T-F.5-photo-address and fix/T-F.5-story-photo-key (part 3), fix/T-F.5-parallel-worktrees (part 4), fix/T-F.5-owners-and-hook (parts 5 and 6), docs/T-F.5-agent-instructions (part 7), test/T-F.5-close-browser-contexts (part 7b), chore/T-F.5-acceptance-test-import (part 8, step 1), ci/T-F.5-workflow-pr-test (part 8, step 2, pushed by the human), chore/T-F.5-close (closing)
PR: [#112](https://github.com/deysan/loopsnap/pull/112) (part 1), [#113](https://github.com/deysan/loopsnap/pull/113) (part 2), [#114](https://github.com/deysan/loopsnap/pull/114) and [#115](https://github.com/deysan/loopsnap/pull/115) (part 3), [#116](https://github.com/deysan/loopsnap/pull/116) (part 4), [#117](https://github.com/deysan/loopsnap/pull/117) (parts 5 and 6), [#119](https://github.com/deysan/loopsnap/pull/119) (part 7), [#120](https://github.com/deysan/loopsnap/pull/120) (part 7b), [#121](https://github.com/deysan/loopsnap/pull/121) (part 8, step 1), [#122](https://github.com/deysan/loopsnap/pull/122) (part 8, step 2), [#123](https://github.com/deysan/loopsnap/pull/123) (closing)
Learning note: docs/learning/T-F.5-factory-gaps.md (finished)

Every point of the roadmap entry has a recorded result: see "Roadmap entry, point by point".

| Part | Content | State |
|---|---|---|
| 1 | CI race between `next typegen` and `next build` | [#112](https://github.com/deysan/loopsnap/pull/112) |
| 2 | Lint needs no generated types; Turbo passes every backend variable to `dev` | [#113](https://github.com/deysan/loopsnap/pull/113) |
| 3 | A12.34 waits for the photo's address, and every other single read of it (`test/*` PR, the human merges); then a component test for the `key` on the story photo | [#114](https://github.com/deysan/loopsnap/pull/114), [#115](https://github.com/deysan/loopsnap/pull/115), done |
| 4 | Two worktrees run the e2e tests at the same time; one Playwright worker locally | [#116](https://github.com/deysan/loopsnap/pull/116), done |
| 5 + 6 | One PR after part 4: code owners and a `guards` warning for files that run code; a hook that cannot start blocks (the human approves) | [#117](https://github.com/deysan/loopsnap/pull/117), done |
| 7 | `CLAUDE.md` and skills: the stale `@repo/trpc` build, stop servers at the end, commands of part 4 (the human approves) | [#119](https://github.com/deysan/loopsnap/pull/119), done |
| 7b | After part 7: the acceptance scenarios close their extra browser contexts (`test/*` PR, the human merges) | [#120](https://github.com/deysan/loopsnap/pull/120), done |
| 8 | The points not proven in T-F.2, the new code owners with a PR that is not a draft, then close the ticket (needs the human) | step 1: [#121](https://github.com/deysan/loopsnap/pull/121); step 2: [#122](https://github.com/deysan/loopsnap/pull/122) and `setup.sh` in a brand-new sandbox; closing: [#123](https://github.com/deysan/loopsnap/pull/123) |

## Decisions of the human (2026-12-26)
The split above is approved.

- **A. A12.34** is fixed by this session. First prove the cause by delaying the photo, then make the test wait without weakening it. Check the other scenarios for the same single read of a photo's address and fix them in the same PR.
- **B. Playwright** uses one worker locally, as in CI.
- **C. Files that run code but have no owner**: both ways.
  - Files that rarely change get @deysan as code owner: `lefthook.yml`, `scripts/prepare.mjs` and the ESLint, Playwright and Vitest configs.
  - For files that change often (`package.json` scripts, the pnpm config, `turbo.json`), `guards` shows a visible warning that does not block, and the PR body says what changed there and why.
- **D. The hook** gets `|| exit 2`. Test it with `node` missing from `PATH`, and write in the runbook how the human repairs it.
- Parts 5 and 6 are one PR, after part 4 is merged.

## Roadmap entry
See `docs/roadmap.md → T-F.5`. Part 1 is its first point:

- CI race: `next typegen` (`web#check-types`) and `next build` write to `.next` at the same time, and `checks` failed once with ENOENT on `.next/types/routes.d.ts`. Make one wait for the other.
- Done when (its share): `checks` no longer depends on which of the two tasks runs first.

## Course findings
None: beyond the course.

## Plan (part 1)

**Goal**: `checks` never fails because of the order in which Turbo starts `web#check-types` and `web#build`.

**Cause.** `turbo.json` gives `web#build` and `web#check-types` the same dependencies and no edge between them, so Turbo starts them together. Both use `apps/web/.next`:
- `next build` first deletes everything in `.next` except `cache`, `dev`, `diagnostics`, `lock` and `trace` (`next/dist/build/index.js`, the `clean` span), so also `.next/types`;
- `next typegen` makes sure that `.next/types` exists, then writes `routes.d.ts` into it (`route-types-utils.js`, `writeRouteTypesManifest`).

If the delete falls between these two steps, the write fails with ENOENT. The failed run on #60 ([job](https://github.com/deysan/loopsnap/actions/runs/51108839071/job/157823622478)) shows exactly this, and `Failed: web#check-types`.

**Design.** A package config `apps/web/turbo.json` adds `check-types` to the `dependsOn` of `web#build`. `env` and `outputs` are still inherited from the root file.

| Option | Why (not) |
|---|---|
| **The build waits for `check-types`** (chosen) | `pnpm check-types` stays quick. A type error stops the run before the build |
| `check-types` waits for the build | Every type check would need a full build of the app first |
| Remove `next typegen` or the build from the command | Weakens a check |
| Retry | Hides the race |

**Tasks**
- [x] Reproduce the failure on purpose
- [x] Add the edge
- [x] Run the same reproduction again

**Acceptance criteria**
1. The cause is shown with the error from CI.
2. In the task graph of the CI command, `web#build` depends on `web#check-types`.
3. The interleaving that fails before the change cannot happen after it.
4. No check is removed or weakened: CI runs the same command, and `web#check-types` still runs `next typegen && tsc --noEmit`.
5. `pnpm check-types` alone does not build the web app.

**Test plan.** No permanent test: it would only repeat the line of configuration. The proof is a probe that forces the bad order, run before and after the change.

**Risks.** `pnpm build` now type-checks the web app first, which adds a few seconds. This also applies to a deploy that builds through Turbo (T-13.4). Commands started by hand in two terminals can still collide: Turbo orders tasks only inside one run. Rollback: delete the file.

**Deviations from course**: none.

## Verification (part 1, round 1)

| Command | Result |
|---|---|
| `pnpm turbo run lint check-types build` | pass, 14 of 14 tasks |
| `pnpm turbo run test` | pass, 5 of 5 tasks; test files: trpc 6, scripts 9, web 44, backend 46 |
| `pnpm test:e2e` | not run locally: no application code changes; CI runs it on the PR |

**The probe.** A preload script (not committed), active only in `next typegen`, holds the write of `routes.d.ts` until another process deletes `.next/types`, for at most 5 s. Run in a separate clone with an empty `.next`: `turbo run check-types build --filter=web --force`.

| | Runs | What happened |
|---|---|---|
| Before | 3 of 3 fail | the folder was deleted 51–69 ms later, then `ENOENT … open '…/.next/types/routes.d.ts'` and `Failed: web#check-types`, as in CI |
| After | 3 of 3 pass | nobody deleted the folder in 5 s; `next build` started after `tsc` had finished |

| # | Criterion | Evidence |
|---|---|---|
| 1 | Cause shown with the CI error | ✅ the log of the failed job on #60 and the probe give the same error on the same file |
| 2 | Edge in the graph of the CI command | ✅ `turbo run lint check-types test build --dry=json`: `web#build` depends on `web#check-types`; before, it did not |
| 3 | The bad interleaving cannot happen | ✅ probe, table above; Turbo starts a task only after its dependencies have ended |
| 4 | No check weakened | ✅ `ci.yml` and all `package.json` scripts are unchanged; `env` and `outputs` of `web#build` are the same in the dry run |
| 5 | `pnpm check-types` does not build the web app | ✅ dry run: `web#check-types` depends only on the builds of the three workspace packages |

Acceptance scenarios: none for this ticket; `e2e/acceptance/` is unchanged.

Verdict: **PASS**

## Review (part 1, round 1)

Scope: `git diff main...HEAD`, part 1 only. The open points of T-F.5 and the empty PR, metrics and close-out fields are not findings.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | minor | `apps/web/turbo.json:9`, `docs/tickets/T-F.5.md:28` | **`web#lint` also depends on `.next/types`, and still has no edge to either task.** `apps/web/src/app/(app)/users/[userId]/page.tsx:12` uses the generated global `PageProps<…>`, and the web lint is type-aware. I linted that file with `.next` hidden from TypeScript, in memory. It fails with two `@typescript-eslint/no-unsafe-assignment` errors (lines 17 and 22); with `.next` present it is clean. So lint can fail in two cases: it loads its types before `next typegen` has written them on a fresh checkout, or it loads them while `next build` is cleaning `.next`. The second window still exists after this change; the delete now comes after `tsc`. I found no CI failure from this in the five failed CI runs I looked at, and I did not reproduce it through Turbo. The dependency is older than this branch, and the roadmap point names only the other two tasks, so it does not block. The plan's goal, "`checks` never fails because of the order in which Turbo starts two tasks", is broader than what was fixed. | Narrow the goal to `check-types` and `build`, and record lint as a follow-up. Smallest fix: type the prop in `page.tsx` explicitly (`{ params: Promise<{ userId: string }> }`), so lint needs no generated file. An edge `lint → check-types` is not enough: `check-types` declares no `outputs`, so a cache hit does not restore `.next/types`, and the build could still delete the folder during lint. |
| 2 | nit | `docs/learning/T-F.5-factory-gaps.md:44` | "Типові помилки" warns only about new tasks that **write** to `.next`. Finding 1 shows that a task that **reads** it needs a place in the graph too. | Say "пише в `.next` або читає з неї". |

**What I checked**
- **Cause**: confirmed in the installed Next.js 16.5.3. The `clean` step of `next build` keeps only `cache`, `dev`, `diagnostics`, `lock` and `trace`. `next typegen` creates `.next/types` and writes `routes.d.ts` later. The log of the linked job shows the same `ENOENT` and `Failed: web#check-types`.
- **Fix**: in a dry run of the CI command, `web#build` depends on `web#check-types` and on the three `^build` tasks. `env: ["API_URL"]` and the `outputs` are still inherited. There is no cycle.
- **`pnpm check-types`**: its dry run does not contain `web#build`.
- **No weakened check**: `ci.yml`, the `package.json` scripts and the root `turbo.json` are unchanged. ESLint on `next.config.ts` and `src/lib/api-url.ts` still passes with the new package config, and Prettier passes on the changed files.
- **No permanent test**: acceptable, because it would only repeat the configuration line. I did not rerun the before/after probe; its result agrees with the code and the task graph.
- **Scope**: only part 1, and `e2e/acceptance/**` is unchanged. Security, data, API contract and frontend items do not apply. There is no course material in the diff.

Verdict: **APPROVE**. Finding 1 can be fixed now or recorded as a follow-up.

### Answers to round 1
- 1: right, checked by linting the file with and without `.next`. The human limited part 1 to typegen and build, so the goal is narrowed and the lint point is in the roadmap entry of T-F.5.
- 2: fixed.

## Metrics
The totals of the whole ticket are in `docs/agent-metrics.md`; the other parts have their own line below. Part 1:
- Model: claude-opus-5-6
- Second review: not needed
- Started: 2026-12-26
- Review rounds: 1
- Findings (blocker / major / minor / nit): 0 / 0 / 1 / 1
- Acceptance scenarios run: none for this ticket
- Rescue interventions: 0
- Learning interventions: 0

## Plan (part 2)

**Goal**: `pnpm lint` works on a fresh clone, and `pnpm dev` works with the example values loaded in the shell.

**Design**
- `users/[userId]/page.tsx` types its `params` by hand instead of using `PageProps`, which exists only after `next typegen` or a build. An edge from `lint` to `check-types` would not be enough: `check-types` has no `outputs`, so a cache hit does not bring the folder back.
- `turbo.json → dev → passThroughEnv` lists everything `apps/backend/src/config/env.ts` reads. New: `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `UI_URL`. `NODE_ENV` is left out on purpose: the web app's `next dev` gets the same list and expects `development`.

**Acceptance criteria**
1. Web lint passes on a clone without `.next` and `next-env.d.ts`.
2. A wrong use of the route parameter's value still fails `check-types`. A key that differs from the folder name `[userId]` no longer does (review, finding 1).
3. `pnpm dev` starts without a root env file when the example values are in the shell, and `/api/health` answers through the web app.

**Deviations from course**: none.

## Verification (part 2, round 1)

| # | Before | After |
|---|---|---|
| 1 | ❌ fresh clone: two `no-unsafe-assignment` errors, `Failed: web#lint`. So it failed every time there, not only in a race | ✅ same clone without both: 3 of 3 tasks pass |
| 2 | not checked | ✅ `userId: number` gives `TS2322` in `check-types` |
| 3 | ❌ `BETTER_AUTH_SECRET: is required`, `UI_URL: is required` | ✅ `localhost:3000/api/health` answers 200 after 5 s |

`pnpm turbo run lint check-types build` and `pnpm turbo run test` pass; tests: trpc 143, backend 494, scripts 312, web 495. `pnpm test:e2e` was not run locally: the page behaves the same, and CI runs it on the PR. `e2e/acceptance/` is unchanged.

Verdict: **PASS**

## Review (part 2, round 1)

Scope: `git diff main...fix/T-F.5-lint-and-dev-env`, part 2 only. Parts 3 to 8 and the empty PR link, metrics and close-out are not findings.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | minor | `apps/web/src/app/(app)/users/[userId]/page.tsx:12`, `docs/learning/T-F.5-factory-gaps.md:60`, `docs/tickets/T-F.5.md:151` (criterion 2) | **`check-types` no longer checks that the parameter name matches the route folder, but the docs say type errors are still caught.** I type-checked variants of the page in memory, with the generated `validator.ts` included. With `params: Promise<{ id: string }>` and `const { id: userId } = await params`, the new code gives **0 errors**. The same mistake with `PageProps` gave `TS2339`. Next's validator does not help, because it types the props as `{ params: … } & any`, which is `any`. The `TS2322` in the verification comes from passing a number to `<UserProfile userId>`, not from a check against the route. So if someone renames `[userId]` or mistypes the key, `userId` is `undefined` at runtime while lint and types stay green. The epic 11 and 12 acceptance scenarios open this page and should catch it, so this does not block. | Keep the hand-written type, since lint needs it. Correct the claim in the learning note and narrow criterion 2: `check-types` catches a wrong use of the value, not a name that differs from the folder. Add to the code comment that the key must match the folder name `[userId]`. |
| 2 | minor | `turbo.json:28-39`, `apps/backend/src/config/env.ts:24` | **Nothing at the place of change reminds the next developer to update the list.** The new comment is in `turbo.json`, but a new variable is added in `env.ts`, which does not mention Turbo. That is how `BETTER_AUTH_SECRET` and `UI_URL` were missed. Anyone with a root env file will not notice, because the backend reads the file itself. The next required variable would break `pnpm dev` again only for shell-only setups, such as the agent sandbox. | Add one line above `envSchema`: a new variable also goes into `dev.passThroughEnv` in `turbo.json`. A test that compares the two lists is optional. |
| 3 | nit | `docs/learning/T-F.5-factory-gaps.md:79` | Self-check question 2 asks why `NODE_ENV` is not in the list, but the note never explains it. The answer is only in `turbo.json` and the ticket. | Add one sentence after the table: `next dev` gets the same list and expects `development`. |

**What I checked**
- **Lint**: this page was the only user of a generated global type (`PageProps`, `LayoutProps`, `RouteContext`) in `apps/web`, and none is left. The unchanged branch version of the page has 0 type errors. I did not rerun lint on a fresh clone; that result is the author's.
- **Edge `lint → check-types`**: the reason for rejecting it is right, because `check-types` declares no `outputs`.
- **`passThroughEnv`**: the list has every key of `envSchema` except `NODE_ENV`, plus the web app's `API_URL`. The names match `.env.example`. The `POSTGRES_*` values are not in the backend schema. Leaving out `NODE_ENV` is sound.
- **Security**: only variable names are committed. The web dev server now also receives `BETTER_AUTH_SECRET` in its process environment. This affects local development only, and Next.js does not put variables without the `NEXT_PUBLIC_` prefix into browser code. The web app reads the environment in `next.config.ts` and `session.ts`, both through `resolveApiUrl`.
- **Cache**: `dev` has `cache: false`, so `passThroughEnv` is enough. The `build` task is unchanged.
- **Runtime behaviour**: only the type annotation of the page changed.
- **Tests**: no new permanent test is acceptable for a type annotation and a configuration list. I ran no builds, servers or test suites, as instructed, so the `pnpm dev` result is also the author's.
- **Scope**: only part 2 and its documents. `e2e/acceptance/**` is unchanged, and there is no course material in the diff. Data, API contract and UI state items do not apply.

Verdict: **APPROVE**. Findings 1 and 2 can be fixed now with small text changes or listed as follow-ups.

### Answers to round 1
All three are right and fixed: comments at both places of change, criterion 2 narrowed, the learning note corrected.

Metrics of part 2: model claude-opus-5-6; second review not needed; 1 review round; findings 0 / 0 / 2 / 1; rescue 0; learning 0.

## Verification (part 3)

The cause, the changed scenarios and the evidence are in [#114](https://github.com/deysan/loopsnap/pull/114). Its follow-up is a component test: `story-viewer.test.tsx`, "does not keep the last photo while the next one loads". It passes with the `key`, and is the only one of 496 web tests that fails when the `key` is removed.

Verdict: **PASS**

## Review (part 3, round 1)

Scope: `git diff main...fix/T-F.5-story-photo-key` at `14477a2`. Parts 4 to 8 are open on purpose and are not findings.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | minor | `docs/tickets/T-F.5.md:15`, `docs/learning/T-F.5-factory-gaps.md` | Part 3 is marked "done", but the learning note stops at part 2. The ticket says the note "grows with each part". Part 3 has two ideas worth teaching: a single read of an address that is not there yet, and why `src` changes at once while the old picture stays on screen. | Add a short "Частина 3", or note in the ticket that it comes at close-out. |
| 2 | nit | `apps/web/src/components/stories/story-viewer.tsx:194` (unchanged line) | The `key` on the avatar has a comment that says why it is there; the `key` on the photo has none. The reason is now only in the test. | Optional: add a one-line comment like the avatar's. |

**What I checked**
- **The test catches the fault.** Without the `key`, React would reuse the same `<img>` and only change its `src`, so `not.toBe(lastPhoto)` would fail. `expectStory(1)` runs first, so the test cannot pass by staying on the first story.
- **It checks the right thing.** jsdom paints nothing, so comparing the elements is a reasonable stand-in for "the old picture is gone". The comment in the test explains this.
- **Test run**: I ran only the new test, and it passes. I did not remove the `key`, because this review is read-only. "The only one of 496 that fails" is therefore the author's result; the code supports that this test fails.
- **Scope**: one test and two status documents. No application code changes, `e2e/acceptance/**` is unchanged, and there is no course material. Security, data and API items do not apply.

Verdict: **APPROVE**. Finding 1 can be fixed now or listed as a follow-up.

### Answers to round 1
Both are right and fixed.

Metrics of part 3 (the component test): model claude-opus-5-6; second review not needed; 1 review round; findings 0 / 0 / 1 / 1; rescue 0; learning 0.

## Plan (part 4)

**Goal**: agents in several git worktrees can run `pnpm test:e2e` at the same time, and the human's setup in the main checkout stays as it is.

**Rules of the human (2026-12-26)**
- The main checkout keeps its compose project name, database volume and ports 3000 and 4000. Only extra worktrees get their own values.
- A run never silently uses a server or a database of another worktree: it uses its own or stops with a clear message.
- Proof with two worktrees at the same time; their containers, volumes and servers are removed afterwards.

**Design.** `scripts/e2e-stack.mjs` computes where the tests find their servers. The Playwright config and `support/urls.ts` read it.

| | Main checkout | Extra worktree (`.git` is a file that points to `…/worktrees/…`) |
|---|---|---|
| Ports: web, backend, database | 3000, 4000, from the root env file | 21000, 22000 and 23000 plus a number from the hash of the path |
| Compose project | `loopsnap`, untouched | `loopsnap-e2e-<folder>-<hash>` |
| Variables | nothing added | all values of the stack; they win over the shell and a root env file, which hold the values of the main checkout |
| Database | started by the human, as before | started empty and migrated by every run; `pnpm test:e2e:clean` removes it |
| Server already on the port | reused if its process runs in this checkout; otherwise the run stops and names the folder | the run stops |
| After the servers have answered | both ports must belong to this checkout | the same |

`docker-compose.yml` does not change. The owner of a port comes from `/proc` on Linux and `lsof` on macOS. If it cannot be read (Windows, another user's process), the run stops; after startup, outside Linux, it warns and continues.

| Option for the values | Why (not) |
|---|---|
| **Computed from the path** (chosen) | Nothing to store or clean up. Two worktrees can get the same ports, about once in 1000 pairs; then the second one stops, it never shares |
| Next free port | Changes between runs, so the database would have to move too |
| A file per worktree, written by hand | Forgotten once, and the tests silently use the main database |

| Option for the owner of a server | Why (not) |
|---|---|
| **Folder of the listening process** (chosen) | Also recognises servers of old branches; no application code |
| A header with the path in development | Test tooling inside the product |

CI mode stops in an extra worktree: the production build has the backend's address built in, so it would talk to port 4000.

**Tasks**
- [x] `e2e-stack.mjs` with unit tests
- [x] Playwright config, `urls.ts`, one worker everywhere, `test:e2e:clean`
- [x] Proof with two worktrees; checks in the main checkout
- [x] Clean up; architecture, README, learning note

**Acceptance criteria**
1. In the main checkout, ports, compose project and variables are as before, and `docker-compose.yml` is unchanged.
2. Two extra worktrees run the full suite at the same time and pass, also when the shell holds the values of the main checkout. The main database does not change.
3. In the main checkout, a server of another worktree on port 3000 or 4000 stops the run with a message that names the port and the folder; its own running `pnpm dev` is reused.
4. In an extra worktree, any server on its ports stops the run.
5. Playwright uses one worker locally.
6. `pnpm test:e2e:clean` removes the container and the volume of the worktree, and refuses to run in the main checkout.

**Out of scope.** `pnpm dev` and a plain `docker compose` in an extra worktree still use the ports and the database of the main checkout. Separate clones count as main checkouts.

**Risks.** A mistake here could touch the human's database; so `up` and `down` refuse to run in the main checkout. Rollback: revert the PR.

**Deviations from course**: none.

## Review (part 4, round 1)

Scope: commit 0e03760 against `## Plan (part 4)`. I ran no tests, servers or containers because the two e2e runs were active. My evidence is the code, the installed Playwright 1.66.1 source, and read-only looks at `/proc` and `lsof`. I did not reproduce findings 1 and 2 end to end.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | major | `scripts/e2e-stack.mjs`, `checkoutOf` | **A server of a removed worktree inside the main checkout counts as the main checkout's own.** If `<main>/.claude/worktrees/b` is removed while its `pnpm dev` backend still runs, Linux reports its folder as `<main>/.claude/worktrees/b/apps/backend (deleted)`. That path no longer exists, so the walk upwards passes the missing `.git` of `b` and stops at the main checkout. The run then silently reuses the old server. I ran the same loop on such a path, with and without the ` (deleted)` suffix, and both returned the main root. The second form covers macOS if `lsof` still prints the old path. A worktree beside the main checkout is not affected. | Return `null` when the folder itself does not exist, so the run stops. Add a unit test: start a server in a worktree inside the main checkout, delete that worktree, expect a stop. |
| 2 | major | `e2e/playwright.config.ts`, `assertPortsAreOurs` call | **Ownership is checked only before the servers start.** In the main checkout, ports are free at the check. While the backend builds, someone runs `pnpm dev` in an extra worktree, which still uses 4000. Our backend fails with a port conflict, but `nest start --watch` with `node --watch-path` stays alive after a crash. Playwright therefore sees no exit, polls `localhost:4000/api/health`, gets 200 from the other worktree, and tests its code and database. The window is short, but the result is the silent sharing the human ruled out. Two worktrees with the same slot have a similar window, though there the database port conflict usually stops the second run. | Check again after the servers are up, for example in a Playwright `globalSetup`, which runs after `webServer`. Every listener on both ports must then belong to `stack.root`, in both kinds of checkout. |
| 3 | minor | `scripts/e2e-stack.mjs`, `loadStack` / `up` | **A new worktree at an old path inherits the old database.** The project name depends only on the path. Remove `loopsnap-wt-a` without `test:e2e:clean`, create another branch there, and the run uses the old volume with its rows and migrations. If the old branch had a newer migration, Drizzle can skip an older one that is missing, and the schema is wrong. The learning note mentions the leftover container, not this effect. | Start each run in an extra worktree from an empty database, or store the worktree's identity as a label and stop on a mismatch. At least document it. |
| 4 | minor | `scripts/e2e-stack.mjs`, `listenerFoldersLsof` | **The macOS branch has no test and no recorded run**, and it decides whether the human's own `pnpm dev` is reused. From reading, the arguments and the `p` / `n` field parsing are right. On this Linux machine `lsof` 4.99.4 returned the correct folder for both backends but did not list either `next-server` process. Linux uses `/proc`, so that does no harm here, and I have no evidence that macOS behaves the same. If it did, the run would stop instead of reusing the server: safe, but it breaks criterion 3. | Unit-test the parsing. Before merge, ask the human to run `pnpm test:e2e` on the Mac once with `pnpm dev` running, and record the result. |
| 5 | minor | `e2e/playwright.config.ts`, `TEST_WORKER_INDEX` condition | **`playwright test --ui` probably fails in an extra worktree.** UI mode loads tests in a separate loader process, which loads the config again. `TEST_WORKER_INDEX` is set only in workers, so the check runs there and finds the run's own servers. Normal CLI runs load in-process and are not affected. | Set an own marker variable after the first successful check and test for that, or move the check as in finding 2. |
| 6 | minor | `scripts/e2e-stack.test.mjs` | **The refusal of `up` and `down` in the main checkout has no test.** The plan names it as the protection for the human's database, and `down` runs `down -v`. | Test that both commands fail in a main checkout before any `docker` call. |
| 7 | minor | `CLAUDE.md`, Commands, `pnpm test:e2e` | **The instructions agents read are now incomplete.** They say the command needs a migrated database and reuses running servers. In an extra worktree it does neither, and `test:e2e:clean` is not mentioned. | Update the line in a PR the human merges, or list it as a follow-up. |
| 8 | nit | `scripts/e2e-stack.mjs`, `listenerFoldersLinux` | One `try` covers all descriptors of a process. If one closes between `readdirSync` and `readlinkSync`, the rest are skipped and the run can stop with "a process whose folder cannot be read". It fails safe, but would look flaky. | Catch errors per descriptor. |

**Checked and found correct**
- **`/proc` parsing:** state, hex port and inode columns are right for IPv4 and IPv6. Run against the live ports, the function returned the right folder for all four web and backend servers, and "unknown" for a Docker-owned port.
- **Several listeners on one port:** on Linux, one foreign or unreadable listener is enough to stop the run.
- **Main checkout:** ports 3000 and 4000 are unchanged, no variables are added, and `docker-compose.yml` is untouched. The web command is the same as the package's `dev` script.
- **Extra worktree values:** `-p` and `-f` win over the compose file's `name` and over shell settings. The backend and Drizzle let real variables win over the root env file, so the worktree's database address is used.
- **Scope:** `e2e/acceptance/**` has no changes against `main`.

**Known limit, no change asked:** ownership means the process's working folder. A server started by hand from the main checkout with a path to another worktree's build would pass as the main checkout's own.

**Verdict: CHANGES REQUESTED.** Findings 1 and 2 each leave a way to silently test another worktree's server. Both fixes are small.

### Answers to round 1
- 1, 2, 5, 6, 8: right and fixed, 1 and 6 with tests. For 2, `global-setup.ts` checks both ports again after the servers have answered.
- 3: right. A run in an extra worktree now starts from an empty database.
- 4: the parsing has tests now. Nobody has run it on macOS yet, so the human is asked to. If it could not read the owner there, the run would stop with a message instead of using the server.
- 7: planned as part 7 of this ticket, because `CLAUDE.md` needs the human's approval.

## Review (part 4, round 2)

Scope: commit 64d26cc and "Answers to round 1". I ran no tests, servers or Docker commands. I checked the code against the Playwright 1.66.1 source.

**Round 1 findings**

| # | Status |
|---|---|
| 1 | Fixed. A folder that no longer exists belongs to nobody. The test deletes the worktree under a running server. |
| 2 | Fixed. Playwright runs `globalSetup` after the config's `webServer` entries and before the tests. The check covers both ports in both kinds of checkout. |
| 3 | Fixed in the normal case; see finding 2 below. |
| 4 | Parsing is tested. The run on macOS is still open and now matters more; see finding 1 below. |
| 5 | Fixed. The loader and worker processes inherit `E2E_PORTS_CHECKED`. |
| 6 | Fixed. The test would fail if the guard were removed. |
| 7 | Accepted as part 7, because `CLAUDE.md` needs the human's approval. |
| 8 | Fixed. |

**New findings**

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | major | `e2e/support/global-setup.ts`, `assertServersAreOurs` | **Local e2e runs can no longer pass where the owner cannot be read.** The new check needs a readable folder even for servers the run has just started. Windows has neither `/proc` nor `lsof`, so every local run there now stops after startup, including in the main checkout with free ports. That worked before this commit, and `CLAUDE.md` says the repo must also work on Windows. My round 1 suggestion caused this: I did not consider Windows. macOS has the same exposure: if `lsof` misses `next-server` there, as it did on this Linux machine, the human cannot run the suite at all. | On Windows, when the owner is unknown after startup, print a clear warning and continue. Keep the stop for a known foreign owner, and keep the stop before startup. Alternatively, record the human's decision that local e2e does not support Windows. For macOS, run the suite once **before merge**, both with free ports and with `pnpm dev` running. |
| 2 | minor | `scripts/e2e-stack.mjs`, `up` | **The result of `down -v` is ignored.** If it fails and `up` then succeeds, the run silently uses the old data, which is what the fix for round 1 finding 3 should prevent. | Throw when its status is not 0, as the `down` command already does. |
| 3 | nit | `scripts/e2e-stack.mjs`, header comment | The comment says `up` will "start and migrate its database". It now also **deletes** the existing data, which matters to someone who runs it by hand. | Say that it starts from an empty database. |

**Checked, no problem found**
- **`down -v` and other databases:** it always gets the worktree's own project name, and the main checkout is refused first. It cannot reach the human's volume or another worktree's.
- **`down -v` and a second run in the same worktree:** once the first run's backend listens, the port check stops the second run before `down`. If both start within the first seconds, the second can wipe the first one's database. That stays inside one worktree, so it does not break the human's rule.
- **A leaked `E2E_PORTS_CHECKED`:** if it is already set in the shell, only the early check is skipped. `globalSetup` still checks the owner, and in an extra worktree Playwright itself refuses a URL that already answers.

**Verdict: CHANGES REQUESTED.** Both round 1 majors are closed, and I found no remaining way for a normal run to silently use another worktree's server. The open major is the opposite problem: the new check is too strict on Windows, and unproven on macOS.

### Answers to round 2
All three are right and fixed. Outside Linux, an owner that cannot be read after startup gives a warning. So on macOS free ports always work; only the reuse of a running `pnpm dev` depends on `lsof`, and there the run would stop with a message.

## Review (part 4, round 3)

Scope: commit c218f3f and "Answers to round 2". I read the code and tests but ran no tests, servers or Docker commands.

**Round 2 findings**

| # | Status |
|---|---|
| 1 (major) | Fixed. Outside Linux, an unreadable owner after startup gives a warning naming the port, and the run continues. A known foreign owner still stops the run on every platform, and so does an unreadable owner before startup. Linux still stops in both cases. Tests cover `win32`, `darwin` and `linux`. |
| 2 (minor) | Fixed. `up` and the `down` command share one function, which throws if the removal fails, so old data is not reused silently. |
| 3 (nit) | Fixed. The header says that `up` deletes the data. |

**New findings**

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | nit | `docs/tickets/T-F.5.md`, Design (part 4); `docs/learning/T-F.5-factory-gaps.md`, "Чий це сервер" | Both still say that a run always stops when the owner cannot be read. After startup that is now true only on Linux. | Add: "after startup, outside Linux, it warns and continues". |

**Remaining limits, no change asked**
- **Outside Linux, if the owner cannot be read:** another checkout that takes a port during startup could still be used, but the run prints a warning, so it is not silent. This is the trade-off I suggested in round 2.
- **`E2E_PORTS_CHECKED` exported by hand:** this skips the early check. Where the owner cannot be read outside Linux, only the warning is left in the main checkout. This narrows what I wrote in round 2, but no normal run does it.
- **macOS:** reuse of a running `pnpm dev` is still unproven. If `lsof` cannot read the owner, the run stops with a message. Record the result of the human's try in the ticket, because the `pnpm dev` half of criterion 3 depends on it on that machine.

**Verdict: APPROVE.** No blocker or major findings are open. This covers the code only: the verification of part 4, including the two-worktree proof on the final code, still has to be recorded before shipping.

### Answers to round 3
Right and fixed.

## Verification (part 4)

Run on the code of round 3 (`c218f3f`). Two extra worktrees next to the main checkout, both started at the same moment, with the values of the main checkout loaded in the shell on purpose.

| # | Criterion | Evidence |
|---|---|---|
| 1 | Main checkout as before | ✅ `loadStack` test; `docker-compose.yml` unchanged; own tests pass there (19 of 19) on 3000 and 4000 |
| 2 | Two worktrees at the same time | ✅ all 188 tests passed in both, always the same tests at the same moment, in five groups (72, 35, 30, 17, 34); see "Memory" below. Ports 21181, 22181, 23181 and 21484, 22484, 23484. The main database had the same numbers of users and sessions before and after |
| 3 | Foreign server stops the main checkout, own one is reused | ✅ a server of a worktree on 3000, and one on 4000: the run stops and names port and folder. A server that takes 4000 after the first check: the second check stops the run. Own `pnpm dev`: 19 of 19, same process ids before and after. All on Linux. ✅ macOS, by the human on their Mac (2026-12-26): their own servers on 3000 and 4000 were recognised, and refused for another folder |
| 4 | Any server on the ports of a worktree stops its run | ✅ during a run in progress; and once for real, when servers were left behind by a killed run |
| 5 | One worker locally | ✅ `workers: 1` |
| 6 | `test:e2e:clean` | ✅ removed container, volume and network of both worktrees; refuses in the main checkout (test and by hand) |

**Memory: two whole runs in one go failed on this machine.** In one piece, 1 to 3 of the 188 tests failed per worktree, in every attempt (on earlier commits of this branch), with timeouts and once a dropped connection between a worktree's web app and its own backend. No failure showed data or servers of the other worktree. The cause: many scenarios open a browser context for a second user and never close it. With one worker the browser lives for the whole run, so they pile up (from 2 to 18 page processes within Epic 11), until two stacks use up the 6 GB of the sandbox. In smaller groups the browser starts fresh, and everything passes. The fix is in the protected scenarios, so it is a follow-up.

After the proof the containers, volumes, networks, servers and both worktrees were removed; only `loopsnap-db-1` is left.

Verdict: **PASS**, with the memory limit above.

Metrics of part 4: model claude-opus-5-6; second review not needed; 3 review rounds; findings 0 / 3 / 6 / 3; rescue 0; learning 0.

## Plan (parts 5 and 6)

**Goal**: nobody changes a file that runs code without it being noticed, and a guard hook that cannot start blocks instead of letting everything through.

**Decisions of the human**: C and D above, plus (2026-12-26) `scripts/acceptance-grep.mjs` and `scripts/e2e-stack.mjs` get an owner.

**Design**
- `.github/CODEOWNERS`: the files of decision C. The patterns match in every folder and also cover files that do not exist yet but would take over: `lefthook-local.yml`, another lefthook format, a `vite.config` (Vitest reads it when it has no config of its own). The shared rules in `packages/eslint-config/*.js` belong to the ESLint configs. Its `package.json` has no owner, so that dependency updates do not wait.
- `guards`: a new rule `runs-code` writes `::warning` and does not change the exit code. It covers `turbo.json`, `pnpm-workspace.yaml`, `.npmrc` and `.pnpmfile.*` in any folder, and a `package.json` only when its `scripts` or `packageManager` differ (the message names them). A warning on every dependency update would teach everybody to ignore it.
- The PR template gets a section "Files that run code".
- `.claude/settings.json`: `|| exit 2` after the hook command.
- `probe.mjs` accepted exit code 2 as proof that the guard works. Now a missing `node` gives 2 as well, so it also asks for the guard's reason.
- `CLAUDE.md`: the list of paths that wait for the human names the new ones. The rest of `CLAUDE.md` is part 7.

**Tasks**
- [x] Code owners, `runs-code` warning, PR template
- [x] Hook command, probe
- [x] Tests; runbook, architecture, learning note

**Acceptance criteria**
1. Every file of decision C and the two additions have @deysan as owner; GitHub finds no error in the file.
2. A change of `package.json` scripts, `turbo.json` or the pnpm config gives a visible warning, and `guards` still passes. A dependency update gives none.
3. An ordinary file has no owner and gives no warning.
4. With `node` missing from `PATH`, the hook command ends with 2. With `node`, a normal command passes and a forbidden one is blocked.
5. The runbook says how the human repairs the hook.

**Test plan.** `scripts/ci/owners.test.mjs` checks owner and warning together for the three kinds of file, with the real `CODEOWNERS`. `guards.test.mjs`: scripts compared, new, deleted, renamed and broken files. `guard.test.mjs`: the real command of `settings.json` through `/bin/sh`.

**Risks.** On a machine where the hook cannot find `node`, Claude Code can do nothing until the human repairs it: that is the point of decision D. Rollback: revert the PR.

**Deviations from course**: none.

## Verification (parts 5 and 6, round 1)

| Command | Result |
|---|---|
| `pnpm turbo run lint check-types build` | pass, 14 of 14 tasks |
| `pnpm turbo run test` | pass; tests: trpc 143, web 496, backend 494, scripts 375 |
| `pnpm format:check` | pass |
| `pnpm test:e2e` | not run locally: no application or e2e code changes; CI runs it on the PR |

Each rule was also tried for real. For the first three, one commit per case in a throwaway clone, then `node scripts/ci/guards.mjs`:

| # | Criterion | Evidence |
|---|---|---|
| 1 | Owned file | ✅ `owners.test.mjs`: 19 paths match a pattern with @deysan and give no warning. `lefthook.yml` changed in the clone: no warning. GitHub reads the file of this branch without errors (`codeowners/errors`: empty). ⚠️ That GitHub really holds back such a PR can only be seen after the merge, because it reads `CODEOWNERS` from `main` |
| 2 | Warning only | ✅ a new `postinstall` in `package.json`: warning that names `postinstall`, exit 0. The same for `turbo.json` and `pnpm-workspace.yaml`. A changed dependency version: no warning |
| 3 | Ordinary file | ✅ `README.md` and `apps/backend/src/main.ts`: no owner, no warning |
| 4 | Hook | ✅ table below; also in Claude Code itself: with the new command it blocked a shell command that named an env file, with the guard's message, and let normal ones through |
| 5 | Runbook | ✅ `agent-identity.md → Repair the guard hook` |

| Hook command, `git status` as input | `node` missing from `PATH` | `node` works |
|---|---|---|
| Before | 127: Claude Code runs the command | 0 |
| After | 2: blocked | 0 |

`probe.mjs` in the sandbox: the line about the guard hook is `ok`. `e2e/acceptance/` is unchanged.

Verdict: **PASS**

## Review (parts 5 and 6, round 1)

Reviewed `git diff main...HEAD` (4 commits, 18 files) against decisions C and D, the plan and the verification.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | minor | `.github/CODEOWNERS:25-30`, `scripts/ci/guards.mjs:26` | `commitlint.config.mjs` has no owner and gives no warning. It is JavaScript that the `commit-msg` hook in `lefthook.yml` loads at every commit on the human's Mac. It also decides what the required `pr-title` check accepts. A ticket PR could put any code there, or drop the `extends`, and merge with nobody told. That misses the plan's goal ("nobody changes a file that runs code without it being noticed"). Decision C does not name the file, so this is a gap in the list, not a broken decision. I confirmed that `findWarnings` returns nothing for it and that `CODEOWNERS` has no commitlint pattern. It has changed in only one or two commits, so an owner costs almost nothing. | Add `commitlint.config.*` and `.commitlintrc*` under "They run on the owner's machine", and `commitlint.config.mjs` to the first list in `owners.test.mjs`. As this extends decision C, name it in the PR body. |
| 2 | minor | `.claude/skills/ship-ticket/SKILL.md:21` | Decision C says the PR body states what changed in these files and why. The template has the new section, but the skill that writes the body lists its sections one by one and leaves this one out. No skill mentions `runs-code` either. An agent that follows the list can skip the section, and the job stays green because the warning blocks nothing. | Add "files that run code (one line for each `runs-code` warning)" to that list, here or explicitly in part 7. |
| 3 | minor | `scripts/ci/guards.mjs:230-242` | `changedScripts` compares only `scripts`, so a changed `packageManager` in the root `package.json` gives no warning (confirmed). That field decides which pnpm version `setup.sh` and the CI setup action install, so it also decides what code runs. | Compare the root `packageManager` too and name it in the message, or record in the plan why it is left out. |
| 4 | nit | `scripts/agent/setup.sh:69-70` | The comment is now false: it says that without the link the hook ends with 127 and Claude Code runs the command as if it were allowed. After this PR, the same case blocks every call. | Say that without the link the hook cannot start and blocks everything. |
| 5 | nit | `scripts/agent/probe.mjs:236` | `GUARD_MESSAGE` also starts the guard's own failure text ("the guard itself failed (…)", `guard.mjs:206`). A guard that crashes inside its checks would still show `ok` in the probe, although it blocks everything. The unit test avoids this by also asking for `acceptance scenarios`. The weakness is older than this PR, but the new comment presents the prefix as proof. | Also require `acceptance scenarios` in the probe. |

**Checklist**
- **Correctness**: The hook command gives 2 for a missing `node` and for any other failure, and leaves 0 and 2 unchanged. `readManifests` handles added, copied, deleted and renamed files. A manifest that cannot be parsed gives a warning, not silence.
- **CI**: Warnings are printed before violations and do not change the exit code. The `guards` job has the full history that `merge-base` needs. On this branch, `guards.mjs` reports no violations and one warning, for `scripts/turbo.json`. The PR body needs a line for it.
- **Security**: File names and script names in the annotations are escaped. The new `CODEOWNERS` patterns only add protection. GitHub applies them only after the merge, as the verification says.
- **Tests**: `owners.test.mjs` reads the real `CODEOWNERS`, and `guard.test.mjs` runs the real command from `settings.json`, so both would fail if the protection were removed. I ran `owners.test.mjs` and `guards.test.mjs`: 92 of 92 pass. The Turbo inputs include both files, so a cached result cannot hide a change.
- **Scope**: Everything in the plan is there and nothing is unrelated. `e2e/acceptance/**` is unchanged. There is no course material in the diff.
- **Runbook**: The repair steps match how `setup.sh` creates the `node` link, and the diagnostic command exits 0 with a working guard, as described.
- **Not applicable**: data, API contract and frontend.

Verdict: **APPROVE**. Finding 1 is best fixed in this PR: `CODEOWNERS` already waits for the human here, and a later change would need another approval.

### Answers to round 1
All five are right and fixed. Finding 1 adds `commitlint.config.*` and `.commitlintrc*` to the owned files, which goes beyond the list of decision C, so the PR names it for the human to decide. After the fixes: 378 tests of `scripts` and its lint pass, `probe.mjs` says `ok` for the hook, `guards` has no violations.

Metrics of parts 5 and 6: model claude-opus-5-6; second review not needed; 1 review round; findings 0 / 0 / 3 / 2; rescue 0; learning 0.

### The new owners on GitHub (2026-12-26, after the merge of #117)
CI on `main` is green for the merge commit `1221a9f`.

Test: [#118](https://github.com/deysan/loopsnap/pull/118), a draft PR by the App that changed only a comment in `commitlint.config.mjs`. Closed without a merge, its branch deleted. For comparison, [#119](https://github.com/deysan/loopsnap/pull/119), which changes `CLAUDE.md` and the skills (owned since T-F.2).

| PR | `reviewDecision` | Review requested from | `mergeStateStatus` |
|---|---|---|---|
| #118, draft, new owner | empty; expected `REVIEW_REQUIRED` | nobody | `BLOCKED`, but the `checks` job had not finished |
| #119, draft, old owner | empty | nobody | `BLOCKED`, the same |
| #119, ready for review | empty | @deysan | `BLOCKED`, the same |

**Result: not proven for the new paths.**
- `reviewDecision` says nothing in this repo: it is empty also where the owner rule applies. Probable reason: the ruleset asks for 0 approvals in general (`required_approving_review_count: 0`) and only for the owner's.
- What shows the owner is the review request, and in this comparison it appeared only when the PR left the draft state.
- What speaks for the new paths: `codeowners/errors` for `main` is empty, the ruleset has `require_code_owner_review: true`, and `owners.test.mjs` matches the patterns.
- Open: the same test with a PR that is ready for review; expected is a review request to @deysan. Moved to part 8, because the human asked for a draft.

## Plan (part 7)

**Goal**: an agent that reads only `CLAUDE.md` and the skills does not test an old build, leaves no servers behind, never stops the human's, and can use an extra worktree without touching the main checkout's data.

**Design.** `CLAUDE.md` says what is surprising and points to the procedure. The procedures are two sections of `verify-change`, "Servers" and "Extra worktree", because most servers are started there. `implement-ticket` and `run-ticket` point to them.

| Option for finding an agent's own servers | Why (not) |
|---|---|
| **Background task, then `TaskStop`; the session id for what is left** (chosen) | The task owns the whole process tree. Needs no new code |
| Kill by name (`pkill node`) | Also hits the human's servers |
| Kill what listens on the port | The watchers and Turbo stay, and the owner is unknown |
| A script or a hook that cleans up at the end | It cannot know who started a server in the main checkout. Worth it only if the text is not enough |

**Acceptance criteria**
1. `CLAUDE.md` names the stale build, the servers and the extra worktree in at most three more lines; the steps are in the skills.
2. Every command in the new text was run and does what the text says.
3. The text forbids stopping a server that the agent did not start, and says how to tell.

**Tasks**
- [x] Measure how servers stop and what a killed run leaves
- [x] Reproduce the stale build
- [x] `CLAUDE.md`, three skills, learning note

**Risks.** Text can be ignored, unlike a guard. Rollback: revert the PR.

**Deviations from course**: none.

## Verification (part 7, round 1)

Tried in the sandbox; the worktree cases in a throwaway worktree, removed afterwards with its container and volume.

| Case | Result |
|---|---|
| `pnpm dev` as a background task, then `TaskStop` | no process left, ports 3000 and 4000 free |
| `pnpm dev &` inside a command | survives the command. Killing the listener of 4000 leaves the web server on 3000; `pkill -TERM -s <sid>` ends everything |
| `pnpm test:e2e` in a worktree, then `TaskStop` | both servers gone, the container stays |
| The same, Playwright killed with `SIGKILL` | both servers stay, each in its own session. The next run stops with "Port … is taken" and names the folder. `pkill -TERM -s <sid>` for each port ends them |
| Who listens | `lsof` does not show the web server on this machine, `ss` shows both. So the skill uses `ss` |
| `pnpm test:e2e:clean` | removes container, volume and network of the worktree; refuses in the main checkout |
| UI smoke test in a worktree | a temporary test took its screenshot and passed |
| File names with `--project` | after it: "Project(s) … not found"; before it: works |
| Changed message in a schema of `@repo/trpc`, with a test for it in the backend | `pnpm --filter backend …`: fails, gets the old message. `pnpm turbo run test --filter=backend`: passes |
| Pattern for one test file | `test -- env.test` ignored it and ran all 494 tests, `test env.test` ran 31. `implement-ticket` had the first form; corrected |

| Command | Result |
|---|---|
| `pnpm turbo run lint check-types build test` | pass, 18 of 18 tasks (16 from the cache: no code changed); tests: trpc 143, web 496, backend 494, scripts 378 |
| `pnpm format:check` | pass |
| `pnpm test:e2e` | not run in full: only text changes; CI runs it on the PR |

| # | Criterion | Evidence |
|---|---|---|
| 1 | Short `CLAUDE.md` | ✅ one new line, two longer ones; the steps are in `verify-change` |
| 2 | Commands were run | ✅ first table |
| 3 | Never the human's servers | ✅ after round 1 of the review: "Servers", step 4: only after a killed run or `&`, and only the session id that the agent printed itself, or a server that started during its own run. A background task prints the session id that `ps` shows for it (tried) |

The acceptance scenarios are unchanged.

Verdict: **PASS**

## Review (part 7, round 1)

Scope: `git diff main...docs/T-F.5-agent-instructions` (7 files, text only). I compared the text with `scripts/e2e-stack.mjs`, `e2e/playwright.config.ts`, `e2e/package.json`, `turbo.json`, `docker-compose.yml` and the `package.json` scripts. I started and stopped nothing and ran no tests. The results for stopping servers and for the stale build come from the ticket's verification table.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | major | `.claude/skills/verify-change/SKILL.md`, Servers, steps 3 and 4 | The checks can match a server of the human. Example in the main checkout: ports are free in step 1, the agent runs `pnpm dev` and stops it cleanly, and meanwhile the human starts `pnpm dev` in the same folder. Step 3 says "look at the ports again", and the agent finds a listener. All of step 4's conditions hold: the port was free in step 1, the folder is this checkout, and the process started after the agent's command. `pkill -s <sid>` then stops the human's servers, and the whole session with them, which can be their terminal. "Started after" has no upper limit, so acceptance criterion 3 is not met. | Tie the process to the agent's own run. Go to step 4 only if a run was killed or `&` was used, never after a clean `TaskStop`. Require a start time within the run (after its start, before it was killed). For `&`, print `$$` in the same command and require `<sid>` to equal it. List the session with `ps -s <sid> -o pid,lstart,args` before the kill. If in doubt, leave it and report it. |
| 2 | minor | same file, Servers, steps 1 and 4; Extra worktree, "Port … is taken" | Step 4 is allowed "only when the port was free in step 1", but step 1 looks only at 3000 and 4000. An extra worktree uses 21000–21999 and 22000–22999 (`scripts/e2e-stack.mjs`), so nobody has checked those ports there. The worktree section sends the agent to "Servers" for this case. Read literally, the agent may never stop its own leftovers there, and every later `pnpm test:e2e` keeps failing. | Say that in an extra worktree the port comes from the message. A run that got past the port check proves that the ports were free before it (`assertPortsAreFree` refuses any listener there). The folder and start-time checks still apply. |
| 3 | minor | same file, Extra worktree, "Do not run … `db:migrate`" against Automated checks, item 5 | Item 5 requires `db:migrate` with an explicit `DATABASE_URL` against the throwaway project; the new section forbids `db:migrate` in a worktree without an exception. An agent there must break one rule or skip the migration check. Item 5 also uses a fixed project (`loopsnap-verify`) and port 5434, so two worktrees doing it at once share one database, and the first `down -v` deletes it under the other. | Add: "Item 5 above is fine, because it names its own database, but run it in one worktree at a time." |
| 4 | nit | same file, Servers, step 1 | It does not say what to do when a port is taken but `/api/health` does not answer (only one server up, or the database down). | Add: "If it does not answer, leave it and tell the human", as in step 4. |

Checked and correct:
- **Stale build**: `test`, `lint` and `check-types` all depend on `^build` in `turbo.json`, so the Turbo form builds `@repo/trpc` first.
- **Step 4 syntax**: `ps -o sid=,lstart=,args= -p <pid>` prints all three columns with the installed procps 4.0.4. Each Bash call of the agent has its own session here, so `pkill -s` on such a session does not hit the agent itself.
- **Extra worktree**: own ports and compose project, an empty and migrated database on every run, no reuse of servers. `test:e2e:clean` refuses to run in the main checkout. Cleaning before `git worktree remove` is the right order, because the script and the project name depend on the folder.
- **Compose and `pnpm dev` in a worktree**: `docker-compose.yml` has a fixed project name and `pnpm dev` has fixed ports, so the warning is right.
- **`CLAUDE.md`**: one new line and two longer ones; the procedures are in the skill. Criterion 1 is met.
- **Scope**: `e2e/acceptance/**` is unchanged, there are no secrets and no course text, and the roadmap marks match what was done.

Verdict: **CHANGES REQUESTED**. Finding 1 is a change of a few sentences, but it concerns the main promise of this part. Findings 2 and 3 are best fixed in the same edit.

### Answers to round 1
All four are right and fixed. For 1, the agent prints the session id when it starts a server, so it does not have to guess later.

## Review (part 7, round 2)

Scope: commit a6faf64, and the "Servers" and "Extra worktree" sections as a whole. I read files from the branch and started or stopped nothing. In my own shell I confirmed that `echo "sid $$"` prints the session id that `ps` shows, and that `ps -s <sid> -o pid,lstart,args` lists that session. I did not test this with real servers.

**Round 1 findings**

| # | Was | Status | Why |
|---|---|---|---|
| 1 | major | fixed | After a clean `TaskStop`, any server on the port counts as not the agent's, so the example from round 1 no longer leads to a kill. Step 4 applies only after a killed run or `&`. `pnpm dev` is identified by the printed session id. For Playwright's servers the start time now has an upper limit, and the session is listed before the kill; one that holds a terminal shell or `pnpm dev` is left alone. |
| 2 | minor | fixed | In an extra worktree the port comes from the message. The text also says why a run that started its servers proves that the ports were free, which matches `assertPortsAreFree`. |
| 3 | minor | fixed | Item 5 is named as an exception, one worktree at a time, with the reason. |
| 4 | nit | fixed | Step 1 says to leave the server and tell the human. |

**New findings**

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 5 | nit | `.claude/skills/verify-change/SKILL.md`, Servers, step 4 | For Playwright's servers, "every process in the list started between the start and the end of that run" can be false for the agent's own leftovers. The backend runs in watch mode, so a source edit or a rebuild of `@repo/trpc` after the killed run restarts its child with a later start time. The agent then leaves its own server and reports it. This is the safe direction, but the port stays taken. | Apply the time limit to the session's first process (the one whose pid equals `<sid>`), which a restart does not replace. Keep the other conditions. |

The new text brings no other problems: the commands are valid with the installed procps, `CLAUDE.md` did not grow in this round, the learning note matches the skill, and `e2e/**` is unchanged on the branch.

Verdict: **APPROVE**. Finding 5 is optional and needs no further review round.

### Answers to round 2
Right and fixed, with the oldest process in the list, because the first one may have ended when the run was killed.

Metrics of part 7: model claude-opus-5-6; second review not needed; 2 review rounds; findings 0 / 1 / 2 / 2; rescue 0; learning 0.


## Part 7b: the scenarios close their extra browser contexts
[#120](https://github.com/deysan/loopsnap/pull/120), merged by the human on 2026-12-26. That PR could change nothing outside `e2e/acceptance/`, so its results are recorded here.

One automatic fixture in `e2e/acceptance/helpers/test.ts` closes them after every test, also after a failed or timed-out one. The eight specs import `test` from there. No expected value, time limit or step of a scenario changed.

Measured in the 6 GB sandbox: all 188 tests in one go, one worker. "Before" is the same code with the closing taken out.

| | Before | After |
|---|---|---|
| Extra contexts open at the end of a run | 71 (38 from Epic 11, 33 from Epic 12) | 0 after every test |
| Most page processes at once | 73 | 4 |
| Peak memory in use, whole machine | 4.8 GB (0.5 GB before the start) | 2.7 GB (0.6 GB before the start) |
| Result | 188 passed, 8.0 min | 188 passed, 7.3 min |

- ✅ Two worktrees, the whole suite at the same time: 188 of 188 in both, 7.7 min each. Peak 4.3 GB in use, 1.7 GB still available. One attempt. This removes the memory limit of part 4. Three worktrees are not tried.
- ✅ Temporary tests that pass, fail and time out: the extra context is closed each time, and the trace of the failed ones still shows the extra user's page.
- Independent review: approved, findings 0 / 0 / 1 / 1. The minor one (a new spec could import Playwright's own `test` and leak again) is the lint rule of part 8; the nit is fixed.
- CI on `main` for the merge commit `edfbd46`: green ([run](https://github.com/deysan/loopsnap/actions/runs/51976290696)).

## Plan (part 8, step 1)

**Goal**: a new acceptance spec does not leave contexts open again unnoticed, the advice that #120 made obsolete is gone, and every unproven point that needs no hands of the human has a result.

**Design.** `no-restricted-imports` in `e2e/eslint.config.js`, for `acceptance/**` except `helpers/test.ts`. It bans `test` and the default export (the same function); `expect` and the types still come from `@playwright/test`. The own tests in `e2e/tests/` are not covered: the fixture lives with the scenarios.

**Acceptance criteria**
1. Lint fails when a file in `e2e/acceptance/` imports Playwright's `test`, and passes on the current files.
2. No document advises groups for two worktrees; `verify-change` and the roadmap say that three are not tried.
3. The result of the code owner test says what it proves and what not.

**Step 2, with the human**: the App opens a PR that changes a workflow; `setup.sh` in a brand-new sandbox. Then close the ticket.

**Deviations from course**: none.

## Verification (part 8, step 1)

**Lint rule.** Wrong content went through `eslint --stdin` under the name of a real file, so no scenario was changed.

| Import in `epic-5.spec.ts` | Result |
|---|---|
| `import { test } from '@playwright/test'` | error |
| `import { test as … }` | error |
| `import test from` (default) | error |
| `import * as pw from` | error |
| `export { test } from`, in a helper; `export * from` | error |
| `await import('@playwright/test')` | pass: a known limit, nobody writes that by accident |
| The file as it is; `helpers/test.ts`; a test in `e2e/tests/` | pass |
| `pnpm lint` and `pnpm check-types` in `e2e` | pass |

**The new code owners on GitHub: proven for `e2e/eslint.config.js`.** #120 proved nothing about them, because `e2e/acceptance/` had an owner before #117. `.claude/` is an old path too, so a PR with both would not show which one caused the request. So the first push of #121 held only `e2e/eslint.config.js`:

| State of #121 | Files | Review requested from |
|---|---|---|
| Draft | `e2e/eslint.config.js` | nobody |
| Ready for review, 2026-12-26 16:37:44 UTC | `e2e/eslint.config.js` | @deysan, in the same second |

- `eslint.config.* @deysan` on `main` is the only pattern that matches the file, and it came with #117. `.claude/` was pushed afterwards.
- It proves that GitHub applies the new `eslint.config.*` pattern. The other patterns of #117 were not tried one by one; for them there is `owners.test.mjs` and the empty `codeowners/errors`.
- A request alone does not prove that the merge is blocked. The ruleset values below say that it is.
- It also confirms the result of #119: a draft gets no request.

**Ruleset of `main`**, read by the human's adviser with the owner's login on 2026-12-26 (the App cannot see the bypass list):

| Value | Result |
|---|---|
| `bypass_actors` | empty: nobody goes around the rules |
| `require_code_owner_review` | `true` |
| `required_approving_review_count` | 0, probably why `reviewDecision` is always empty here |

| Command | Result |
|---|---|
| `pnpm turbo run lint check-types` | pass, 12 of 12 tasks |
| `pnpm format:check`, `node scripts/ci/guards.mjs` | pass, no violations, no warnings |
| `pnpm test`, `pnpm build`, `pnpm test:e2e` | not run locally: no application or test code changes; CI runs them on the PR |

Verdict: **PASS**

## Review (part 8, step 1, round 1)

By the `code-reviewer` subagent, shortened: it also confirmed the numbers of part 7b against #120, the timeline of #121 and the lint results.

| # | Severity | File | Finding |
|---|---|---|---|
| 1 | minor | `verify-change` | "Two worktrees can run the whole suite" does not say that it was one attempt, and gives no hint about memory if tests time out |
| 2 | nit | `docs/roadmap.md`, this ticket | "cannot leave contexts open again" is too strong: a dynamic import passes lint |
| 3 | nit | this ticket | "`.claude/` was pushed afterwards" is true only after the push; the PR body must be replaced |

Verdict: **APPROVE**.

### Answers to round 1
All three are right and fixed.

Metrics of part 8, step 1: model claude-opus-5-6; second review not needed; 1 review round; findings 0 / 0 / 1 / 2; rescue 0; learning 0.

## Results (part 8, step 2, 2026-12-26)

**1. The App opens a PR that changes a workflow: proven.** [#122](https://github.com/deysan/loopsnap/pull/122), one comment line in `pr-title.yml`. The human pushed the branch from the agent's patch.

| Question | Result |
|---|---|
| Does GitHub let the App open it? | yes, at the first try |
| PR author | the App |
| Review requested from @deysan | yes, when the PR was opened (ready for review) |
| With green CI, before the approval | `BLOCKED` |
| After the human's one approval | merged by the human; `require_extra_approval_for_unattributed_changes` asked for nothing more. The commit had the bot as author and the human as committer |
| CI on `main` for `950d9a8` | green ([run](https://github.com/deysan/loopsnap/actions/runs/52002147024)) |

**2. `setup.sh` in a brand-new sandbox: proven without the App's key.** Run by the human's adviser, who reported these values; the agent did not see the run. `sbx` 0.57.0, created with the runbook's command under another name, fresh clone of `main` at `950d9a8`, script unchanged and without flags. One attempt. The sandbox is removed.

| Check | Result |
|---|---|
| `setup.sh` | exit code 0 after 748 s |
| Unit and integration tests | 1511 passed (trpc 143, scripts 378, web 496, backend 494) |
| End-to-end tests | 188 of 188, 7.1 min |
| `/bin/sh` finds Node | v26.15.1 |
| Guard hook | blocks an edit of the acceptance scenarios |
| `probe.mjs` | 11 ok, 2 FAIL: the App's permissions and its installation. Expected, because the key was deliberately not copied there |

- **Not proven on a brand-new sandbox: the identity step of `setup.sh` with a key** (the bot's name for commits, `git push` and `gh` through the App). Without a key the step installs the credential helper and the `gh` wrapper, which cannot work yet, does not set the bot's name, prints a message and goes on. The next real rebuild of the sandbox can show the rest. `probe.mjs` does not check it, so runbook step 4 now names the checks.
- Harmless: the FFmpeg download first got a 403 for `playwright.download.prss.microsoft.com`, then Playwright used `cdn.playwright.dev`. The runbook says so.

## Roadmap entry, point by point

| Point | Result | Where |
|---|---|---|
| CI race between `next typegen` and `next build` | done: the build waits | part 1, #112 |
| `web#lint` reads `.next/types` | done: the prop is typed by hand | part 2, #113 |
| Files that run code but have no owner | done: owners for files that rarely change, a `guards` warning for the others | parts 5 and 6, #117 |
| Turbo passes only four variables to `dev` | done | part 2, #113 |
| Stale build of `@repo/trpc` in `CLAUDE.md` | done | part 7, #119 |
| Parallel worktrees share data and servers | done | part 4, #116 |
| Several Playwright workers locally | done: one worker | part 4, #116 |
| Extra browser contexts stay open | done; two whole runs at once pass (one attempt), three not tried | part 7b, #120 |
| Lint rule for the acceptance helper | done; a dynamic `import()` passes | part 8, #121 |
| Servers outlive the agent's session | done: instructions in the skills | part 7, #119 |
| The hook lets a command run when it cannot start | done: `\|\| exit 2` | parts 5 and 6, #117 |
| GitHub asks the owner for the new paths | proven for `eslint.config.*`; the other new patterns not one by one | part 8, #121 |
| `setup.sh` on a brand-new sandbox | proven without a key; the identity step with a key is not | part 8, above |
| The App opens a workflow PR | proven | part 8, #122 |
| The ruleset's bypass list | empty | part 8, #121 |

| Done when | Met |
|---|---|
| `checks` does not depend on which of the two tasks runs first | yes, part 1 |
| A PR that changes one of those files is visible as such | yes, by an owner or a warning |
| Two worktrees can run the e2e tests at the same time | yes, parts 4 and 7b |
| A hook that cannot start blocks the command | yes, parts 5 and 6 |
| Each unproven point has a recorded result | yes; one result is partial (`setup.sh` with a key) |

## Verification (closing)
Only text changes: documents, `CLAUDE.md` and one skill.

| Check | Result |
|---|---|
| "not tried yet" about the workflow PR | gone from `CLAUDE.md`, `ship-ticket`, `docs/workflow.md`, ADR 0007 and the runbook; only the history in `T-F.2.md` still has it |
| `pnpm format:check`, `node scripts/ci/guards.mjs` | pass, no violations, no warnings |
| `pnpm lint`, `pnpm check-types`, `pnpm test`, `pnpm build`, `pnpm test:e2e` | not run locally: no code changes; CI runs them on the PR |

Verdict: **PASS**

## Review (closing, round 1)

By the `code-reviewer` subagent, shortened: it also confirmed the point-by-point table, the metrics row and the data of #122 on GitHub.

| # | Severity | File | Finding |
|---|---|---|---|
| 1 | minor | this ticket, "Not proven" | An all-`ok` `probe.mjs` would not prove the identity step: it never looks at the bot's name, the `gh` wrapper or a push. The runbook does not name the open point |
| 2 | minor | this ticket, learning note | "Without a key the step only prints a message" is wrong: it also installs the credential helper and the `gh` wrapper |
| 3 | nit | `docs/roadmap.md` | The point about the new code owners claims more than `eslint.config.*` |
| 4 | nit | `docs/progress.md` | #115 is missing in the row |

Verdict: **APPROVE**.

### Answers to round 1
All four are right and fixed. For finding 1, runbook step 4 now has the two checks.

Metrics of the closing step: model claude-opus-5-6; second review not needed; 1 review round; findings 0 / 0 / 2 / 2; rescue 0; learning 0.
