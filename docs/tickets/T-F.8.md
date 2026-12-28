# T-F.8 — Hook timeout and type check of `scripts/`

Status: in-review
Lane: full
Branch: chore/T-F.8-hook-timeout
PR: —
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

## Metrics
- Model: claude-opus-5-6
