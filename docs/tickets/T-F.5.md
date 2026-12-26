# T-F.5 — Gaps left by T-F.2

Status: in-progress
Lane: full, in parts (one PR each)
Branch: fix/T-F.5-typegen-race (part 1), fix/T-F.5-lint-and-dev-env (part 2), test/T-F.5-photo-address and fix/T-F.5-story-photo-key (part 3)
PR: [#112](https://github.com/deysan/loopsnap/pull/112) (part 1), [#113](https://github.com/deysan/loopsnap/pull/113) (part 2), [#114](https://github.com/deysan/loopsnap/pull/114) (part 3)
Learning note: docs/learning/T-F.5-factory-gaps.md (grows with each part)

The ticket stays open until every point of the roadmap entry has a recorded result.

| Part | Content | State |
|---|---|---|
| 1 | CI race between `next typegen` and `next build` | [#112](https://github.com/deysan/loopsnap/pull/112) |
| 2 | Lint needs no generated types; Turbo passes every backend variable to `dev` | [#113](https://github.com/deysan/loopsnap/pull/113) |
| 3 | A12.34 waits for the photo's address, and every other single read of it (`test/*` PR, the human merges); then a component test for the `key` on the story photo | [#114](https://github.com/deysan/loopsnap/pull/114), done |
| 4 | Two worktrees run the e2e tests at the same time; one Playwright worker locally | todo |
| 5 + 6 | One PR after part 4: code owners and a `guards` warning for files that run code; a hook that cannot start blocks (the human approves) | todo |
| 7 | `CLAUDE.md` and skills: the stale `@repo/trpc` build, stop servers at the end, commands of part 4 (the human approves) | todo |
| 8 | The points not proven in T-F.2, then close the ticket (needs the human) | todo |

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
The row in `docs/agent-metrics.md` comes when the whole ticket closes. Part 1:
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
