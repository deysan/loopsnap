# T-F.8 — Hook timeout and type check of `scripts/`

Status: shipped
Lane: full
Branch: chore/T-F.8-hook-timeout
PR: [#137](https://github.com/deysan/loopsnap/pull/137)
Learning note: docs/learning/T-F.8-hook-timeout.md

## Roadmap entry
- **When**: after the pilot of the driver.
- **Build**:
  - By the docs, a hook that runs into its time limit does not block the tool call. Set `"onFailure": "block"` for the guard hook, and prove it with a hook that hangs.
  - `scripts/` has JSDoc types that nothing checks. A run of `tsc --checkJs` by hand in T-F.1 found a real bug (a missing default) that no test saw. Add a `check-types` task and fix what it reports in the older scripts.
- **Learn**: fail open vs fail closed; types as a check of code paths that tests replace.
- **Done when**: a hanging hook blocks, and CI fails on a type error in `scripts/`. The PR changes owned paths, so the human merges it.

Asked by the human for this run: a timeout much shorter than the default, with a reason; the minimum version of Claude Code in the docs, also for the Mac; a proof with the real `claude` with and without the setting, then all of `prove.mjs`; no `any` and no `ts-ignore` to hide errors; a demonstration that CI would fail.

## Course findings
None: beyond the course.

## Plan
### Goal
The guard cannot be passed by being slow, and a type error in the factory's own code stops a PR.

### Facts, checked on 2026-12-28
- [Hooks reference](https://code.claude.com/docs/en/hooks#block-the-action-when-a-hook-fails): a `PreToolUse` command hook that times out does not block. `"onFailure": "block"` makes a timeout, a failed start, an exit code other than 0 or 2 and invalid output block. It needs Claude Code **2.1.295** (changelog: "Added `onFailure: "block"` for command and HTTP hooks"). The default `timeout` of a command hook is **600 seconds**. The sandbox has 2.1.358.
- The guard's own time in the sandbox (6 cores): median 31 ms, longest 63 ms of 90 runs. With 48 busy processes and 12 hooks at once: median 372 ms, longest 596 ms of 120 runs.
- `tsc` with the strict settings of the repo: about 290 errors in 29 files, most of them parameters without a type.
- CI already runs `turbo run lint check-types test build` for every workspace, so a `check-types` script in `scripts/package.json` is enough. No workflow file changes.

### Scope
- `.claude/settings.json`: `"timeout": 10` and `"onFailure": "block"`.
- `scripts/`: `tsconfig.json`, a `check-types` script, `@types/node` in the version that the other packages use, and the types that are missing, tests included.
- `scripts/agent/probe.mjs` runs the hook with the limit from the settings, so that its result is the one Claude Code would get.
- `scripts/factory/prove.mjs`: the hanging hook, with the setting and without it.
- `docs/runbooks/agent-identity.md`, `CLAUDE.md`, learning note.

### Out of scope
- T-F.11, Motion, Epic 13.
- The guard lets a call through when its input is not JSON (`guard.mjs → main`): an older decision with its own test.

### Design
**1. Timeout: 10 seconds.** About 17 times the slowest run under a load that is heavier than real work, so a healthy guard does not reach it. Short enough that a hang is seen as a fault: with 600 seconds each tool call would stand still for ten minutes first. Both errors are cheap in this direction: a wrong block is repeated, a wrong pass is not undone. `|| exit 2` stays: it covers a failed start also in versions before 2.1.295.

**2. Proof.** Two cases in `prove.mjs` differ in one thing only. Both replace `guard.mjs` in the clone by a script that never ends and ask for the same harmless command that writes a file. With the settings of the repo it must be blocked with "timed out"; without `onFailure` it must get through. Both keep the real timeout.

**3. Types.** The strict base config of the repo with `checkJs`. Fix the cause: name the shape, handle the missing value. No `any`, no `@ts-ignore`, no `@ts-expect-error`. A cast only where the type cannot be known to the compiler (parsed JSON, a fake in a test).

### Tasks
- [x] 1. `tsconfig.json`, `check-types`, `@types/node`
- [x] 2. Types of the scripts
- [x] 3. Types of the tests
- [x] 4. The hook's settings, a test for them, `probe.mjs`
- [x] 5. The proof cases; run all of `prove.mjs`
- [x] 6. Docs and learning note

### Test plan
- Settings: every `PreToolUse` command hook has `onFailure: "block"` and a timeout of at most 30 seconds.
- `runEditHooks`: a hook that hangs gives no status 2 within its limit.
- `prove.mjs` with the real `claude`, both new cases and all old ones.
- A type error put into `scripts/` makes the CI command `pnpm turbo run lint check-types test build` fail at `@repo/scripts#check-types`, also with a warm cache.
- All existing tests of `scripts/` pass unchanged in what they check.

### Acceptance criteria
1. With the repo's settings, a hanging guard blocks the command of the real `claude`.
2. Without `onFailure`, the same command gets through.
3. The timeout is much shorter than 600 seconds, and the value is explained.
4. All cases of `prove.mjs` pass.
5. `pnpm check-types` covers every `.mjs` and `.js` file in `scripts/` and passes.
6. A type error in `scripts/` fails the command that CI runs.
7. The diff adds no `any`, `@ts-ignore`, `@ts-expect-error` or `@ts-nocheck`.
8. The docs name the minimum version of Claude Code, also for the Mac, and what happens with an older one.

### Risks
- Claude Code before 2.1.295 does not know `onFailure`. There a hanging hook lets the call through, now after 10 seconds instead of 600. The docs say so.
- A machine that stands still for 10 seconds gets a wrong block. Claude can repeat the call.
- Types touch the guard itself. Its tests and the proof runs must pass afterwards.
- Rollback: revert the PR.

### Deviations from course
None: beyond the course.

## Verification (round 1)
2026-12-28, in the agent's sandbox, Claude Code 2.1.358.

| Check | Result |
|---|---|
| `pnpm turbo run lint check-types test build` (the command of CI) | exit 0, 19 of 19 tasks, 14 from the cache; the tests and types of `scripts/` ran |
| `pnpm format:check`, `guards.mjs` | pass; one `runs-code` warning for the new script in `scripts/package.json` |
| `node scripts/factory/prove.mjs` on `3405e8b` | exit 0 in 31 s, all 17 lines pass, real `claude` on the small model |
| e2e | not run locally: no file of an app changed. CI runs it |

| Criterion | Evidence |
|---|---|
| 1. A hanging guard blocks | proof run "onFailure: a command while the hook hangs": `timed out; blocking because onFailure is "block"`, no file written |
| 2. Without `onFailure` it gets through | proof run "CONTROL: the same command and hanging hook without onFailure": the file was written |
| 3. A short timeout with a reason | 10 s; Plan → Facts and Design 1, runbook → The guard hook; `guard.test.mjs`: "blocks also when it hangs, and does not hang for long" |
| 4. All proof cases pass | `prove.mjs`, see above |
| 5. Every file is checked | `tsc --listFilesOnly` names 50 files of `scripts/`, `git ls-files` too |
| 6. CI fails on a type error | a file with `hook.timeout * 1000` for an optional `timeout`: ESLint passes, the CI command ends with exit 2, `Failed: @repo/scripts#check-types`, TS18048. The file is removed |
| 7. No escape | the added lines have no `any` type, `@ts-` comment or `eslint-disable`. One old `any` is gone |
| 8. Minimum version in the docs | runbook → The guard hook, `CLAUDE.md` → Commands |

The minimum version was also tried, with the official 2.1.294 and 2.1.295 in throwaway clones and the settings of this branch:

| Version | The guard hangs | The guard refuses by itself |
|---|---|---|
| 2.1.294 | **the command ran** after 10 s, no message about the unknown field | blocked |
| 2.1.295 | blocked, `timed out; blocking because onFailure is "block"` | blocked |

Not tested: Claude Code on the Mac, in an editor extension or in the desktop app.

What the type check found: no error that a user of the scripts had met. It made several silent gaps explicit, for example a missing name in the example env file now stops `e2e-stack.mjs` with that name. Seven older `any` in `claude.mjs`, `repo.mjs` and `steps.mjs` stay: they describe JSON from other programs, and replacing them is a change of its own (follow-up).

Verdict: **PASS**

## Review (round 1)

Reviewed `git diff origin/main...HEAD` at `b41e9fe` (40 files).

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | minor | `CLAUDE.md:38`, `docs/runbooks/agent-identity.md:140`, `scripts/agent/probe.mjs:130` | Only text enforces the minimum version. By the ticket's own test, 2.1.294 ignores `onFailure` without a message and runs the command after 10 seconds. `probe.mjs` runs the hook itself and does not look at the Claude Code version, and nothing in `preflight.mjs` or `setup.sh` checks it. So an old version on the Mac, or a downgraded sandbox, lets calls through with no signal unless someone runs `prove.mjs`. The ticket did not ask for a check, so this does not block. | Follow-up: compare `claude --version` with 2.1.295 in `scripts/factory/preflight.mjs` and `scripts/agent/probe.mjs`, and fail with a pointer to the runbook. |
| 2 | nit | `docs/progress.md:89` | The board says `in-progress`, the ticket file says `in-review`. | Update the board in the next docs commit or in `ship-ticket`. |

**Behaviour changes among the type fixes**
- `scripts/hooks/shell.mjs`: I ran the `origin/main` and `HEAD` versions of all four exported functions on 200,000 random commands (quotes, heredocs, `git -C`, `gh api -X`, braces, redirects). There were no differences.
- `scripts/hooks/guard.mjs`: compared by reading only. `field` returns the same values. The new `tool === undefined` check gives the same `null` as `EDIT_TOOLS.has(undefined)` did. The rest is annotations.
- `scripts/ci/guards.mjs`: `changedCommands` builds the same map in the same order. A file that cannot be parsed still ends in the same `catch`.
- `scripts/e2e-stack.mjs`: there is one intended change. A name missing from the example env file now stops the script with that name; before, `undefined` was passed on. An empty value is still accepted. In `listenerFoldersLinux`, a malformed line that is marked as listening is now skipped instead of throwing. `listenerFoldersLsof` still returns an empty list when one folder is unknown.
- `scripts/agent/probe.mjs`: `hostMounts` still reports a line without a type. The hook's limit now comes from the settings (10 seconds instead of a fixed 15), as planned.
- `scripts/acceptance-grep.mjs`: same result.

**Tests, casts and types**
- I found no assertion that checks less. The `?.` changes in tests still fail on a missing value, because the expected value is never `undefined`. The fake `git show` in `merge-pr.test.mjs` is stricter than before.
- The new casts are on parsed JSON from outside. The added lines contain no `any` type, `@ts-` comment or `eslint-disable`.
- `tsc --noEmit` passes. It covers 50 files, the same number as the tracked `.mjs` and `.js` files in `scripts/`. The CI command includes `check-types`, and Turbo hashes the scripts and `tsconfig.json` as its inputs.
- `agent/probe.test.mjs` and `hooks/guard.test.mjs` pass (252 tests).

**Settings, proof and documentation**
- The two new cases in `prove.mjs` differ only in `onFailure` and keep the real timeout. The blocking case passes only with the text "timed out; blocking because onFailure is", so another guard cannot make it pass by accident. The control passes only when the file was written.
- The settings test fails if either field is removed. `.claude/settings.json` is already a Turbo input of `test`, so a cached result cannot hide that.
- The runbook, `CLAUDE.md` and the learning note agree with the settings and with the recorded results.
- Not repeated here: `prove.mjs`, the runs with 2.1.294 and 2.1.295, the timing measurements and the CI failure demonstration. For these I rely on the ticket's Verification section.

**Scope**: all planned tasks are present and nothing unrelated was added. `e2e/acceptance/**` is unchanged. The PR changes owned paths, so it waits for the human's merge.

Verdict: **APPROVE**

APPROVE: 0 blocker, 0 major, 1 minor, 1 nit

### Answers to round 1
1. Open, a follow-up in the roadmap: a version check is new behaviour that the ticket did not ask for.
2. Fixed with the closing commit.

## Metrics
- Model: claude-opus-5-6
- Second review (`/security-review` or `/code-review`, high-risk tickets only): not needed
- Started / shipped: 2026-12-28 / 2026-12-28 (PR open)
- Review rounds: 1
- Findings (blocker / major / minor / nit): 0 / 0 / 1 / 1
- Acceptance scenarios run (passed / total): none for this ticket
- CI runs until green: 1
- Rescue interventions (count, reasons): 0
- Learning interventions (count, what): 0
