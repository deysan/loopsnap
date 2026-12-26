# T-F.5 — Gaps left by T-F.2

Status: in-progress
Lane: full, in parts (one PR each)
Branch: fix/T-F.5-typegen-race (part 1)
PR: — (part 1)
Learning note: docs/learning/T-F.5-factory-gaps.md (grows with each part)

The ticket stays open until every point of the roadmap entry has a recorded result.

| Part | Content | State |
|---|---|---|
| 1 | CI race between `next typegen` and `next build` | this PR |
| next | The other points of the roadmap entry; the split is agreed with the human after part 1 | not started |

## Roadmap entry
See `docs/roadmap.md → T-F.5`. Part 1 is its first point:

- CI race: `next typegen` (`web#check-types`) and `next build` write to `.next` at the same time, and `checks` failed once with ENOENT on `.next/types/routes.d.ts`. Make one wait for the other.
- Done when (its share): `checks` no longer depends on which of the two tasks runs first.

## Course findings
None: beyond the course.

## Plan (part 1)

**Goal**: `checks` never fails because of the order in which Turbo starts two tasks.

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
