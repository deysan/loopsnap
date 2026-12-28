# T-F.8 — Hook timeout and type check of `scripts/`

Status: in-progress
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
- [ ] 1. `tsconfig.json`, `check-types`, `@types/node`
- [ ] 2. Types of the scripts
- [ ] 3. Types of the tests
- [ ] 4. The hook's settings, a test for them, `probe.mjs`
- [ ] 5. The proof cases; run all of `prove.mjs`
- [ ] 6. Docs and learning note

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
