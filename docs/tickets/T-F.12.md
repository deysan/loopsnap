# T-F.12 — Scenario A2.3 as a script that a driver step can run

Status: shipped
Lane: full
Branch: chore/T-F.12-dev-scenario
PR: [#147](https://github.com/deysan/loopsnap/pull/147)
Learning note: docs/learning/T-F.12-dev-scenario.md

## Roadmap entry
- **When**: before T-B.4, which adds a worker process to `pnpm dev`. Decided by the human on 2026-12-30: T-B.3 stopped as `BLOCKED`, because its verify step may not run `pnpm dev`.
- **Build**:
  - One script that runs scenario A2.3 in the foreground with a hard time limit. It refuses when port 3000 or 4000 is taken, starts `pnpm dev` with the example values and without any `ANIMATION_*` variable or `FAL_KEY`, waits until both apps are ready, checks `/login` and `/api/health`, sends Ctrl+C (SIGINT), and checks that no process and no listener is left.
  - It stops only processes that it started, also after a failure, a timeout or a signal. Anything left after SIGINT fails the scenario, even if the script then cleans it up.
  - Exit code 0 only when every point passed. Short output that can be used as evidence. A new process of `pnpm dev`, such as the worker of T-B.4, is one more entry in a list.
  - The driver's step prompt, `verify-change`, `docs/workflow.md` and `checked-elsewhere.md` (in its own `test/` PR) name the script. A bare `pnpm dev` stays forbidden in a step.
- **Learn**: process groups and what Ctrl+C really does; how to know which processes are yours; why a cleanup must not turn a failure into a pass.
- **Done when**: tests with small fake apps cover success, an app that never gets ready, an app that ignores SIGINT and a taken port; one real run passes in a chat, and one in a real driver step if that works without a full ticket. The PR changes owned paths, so the human merges it.

## Course findings
None: beyond the course.

## Plan
### Goal
A verify step can prove by itself that `pnpm dev` starts and stops all apps, so a ticket that changes the `dev` scripts no longer needs the human.

### Out of scope
- Other rules of the driver, A2.2, a CI job for A2.3, the worker itself (T-B.4).
- Starting or migrating the database: the scenario says that it is running.

### Design
`scripts/check-dev.mjs`, only Node built-ins, Linux only like the ticket driver.

**1. The list.** `APPS` has one entry per process of `pnpm dev`: a name, the line that says "ready", and, when it has them, a port and a page with the text that must be on it. The worker of T-B.4 has no port, so both are optional.

**2. The environment.** The shell's variables, without the optional ones that would change the run (`ANIMATION_*`, `FAL_KEY`, `PORT`, `API_URL`, `BETTER_AUTH_URL`, `UPLOAD_DIR`), then the values of `.env.example`. The backend also reads the root env file for every name that the shell does not have, so there a real provider could come back unseen. The script does not open that file: when it exists, it refuses.

**3. Ctrl+C.** A terminal sends SIGINT to its foreground process group, not to one process. So `pnpm dev` gets a group of its own and the script signals that group. It is not a real terminal: `pnpm dev` sees no TTY.

**4. Which processes are ours.** Killing by name or port could hit the human's servers. The driver finds the processes of a step by a variable of its own, but Turbo hides unknown variables from the apps. It always passes `PATH`, so the script adds a folder with a unique name, which does not exist, to its end. Every process inherits it, and `/proc/<pid>/environ` shows it.

The first version followed parents and process groups in `ps` instead. Its first real run reported "no process left" while one was: at Ctrl+C Next.js starts a detached process for its telemetry, whose parent ends at once, so it was never seen with a parent. It ends by itself after about a second, and the script now waits for it.

A listener on our port without the mark is reported and left alone.

**5. Time.** Start and pages together 4 minutes, stopping after SIGINT 15 seconds, cleanup 4 seconds after SIGTERM and then SIGKILL. A signal to the script skips to the cleanup, which fits into the 10 seconds that the driver gives a step.

**6. No code owner** for the script: T-B.4 has to add its worker, and the driver stops a ticket that changes an owned path. The PR is reviewed by the human anyway.

### Tasks
- [x] 1. The script and its tests with fake apps
- [x] 2. A real run in this chat
- [x] 3. Step prompt, `verify-change`, `docs/workflow.md`
- [x] 4. A run inside a real headless step of the driver
- [x] 5. `checked-elsewhere.md` on the branch `test/T-F.12-a2.3-script` (own PR), learning note

### Test plan
Real processes on free ports, with a small fake of `pnpm dev`:
- all apps ready, stopped by SIGINT: passed, nothing left; an entry without port and page works;
- an app that never gets ready: failed after the limit, nothing left;
- an app that ignores SIGINT: failed, named in the output, then cleaned up;
- a process that detaches itself while its parent ends: found and cleaned up;
- a taken port: refused before anything starts, and its owner still answers;
- `pnpm dev` ends early; a page with the wrong answer;
- SIGTERM to the script: failed, nothing left;
- the environment: no `ANIMATION_*`, no `FAL_KEY`, the example values win; a root env file is refused.

### Acceptance criteria
1. The script runs A2.3 point by point in the foreground and always ends within its limits.
2. A taken port or a root env file stops it before anything starts.
3. The apps get the example values and no `ANIMATION_*` or `FAL_KEY`.
4. After success, failure, timeout and signal nothing that it started is left, and nothing else was signalled.
5. Anything left after SIGINT gives a failure, also when the cleanup removes it.
6. Exit code 0 only when every point passed.
7. A new app is one entry, also without a port.
8. The driver's prompt, the skill and the workflow name the script and still forbid a bare `pnpm dev`.
9. A real run passes here and inside a headless step, or the ticket says why not.

### Risks
- A process that starts with a clean `PATH` loses the mark. If it listens on a port, the check of the ports still fails the run.
- SIGKILL to the script itself leaves the servers. The driver sends SIGTERM first.

### Deviations from course
None: beyond the course.

## Verification (round 1)
Run on 2026-12-30 at `9473adc`, in a chat session.

| Command | Result |
|---|---|
| `pnpm turbo run lint check-types test build` | ✅ 19 of 19 tasks; scripts 1013 tests, backend 817, web 496, trpc 185 |
| `pnpm format:check`, `node scripts/ci/guards.mjs` | ✅ no violation, no warning |
| `check-dev.test.mjs`, six more runs, three at a time | ✅ 15 of 15 each |
| `pnpm test:e2e` | not run here: no file of an app changed, and `e2e-stack.mjs` only exports a function that it had. CI runs it |

**Real run**, `node scripts/check-dev.mjs`, exit code 0:

```
ok      the ports are free
ok      ready: web, backend
ok      http://localhost:3000/login answers 200 with Sign in to your account
ok      http://localhost:4000/api/health answers 200 with "status":"ok"
ok      Ctrl+C: no process and no listener left after 0.8 s (exit code 0)
A2.3 PASSED in 7 s
```

**In a real headless step**: `runClaude` of the driver with its tools, settings, deny rules, step environment and the rules of the step prompt; only the task was cut down to "check A2.3". Claude chose the script from the skill, ran it once, and it passed. The driver judged the step `ok`: no background work and no process left. A whole `run.mjs` was not started, because that needs a ticket.

**Found while testing**
- The first version said "no process left" while the detached telemetry process of Next.js was running. Found with a separate `ps`. Now the mark in `PATH` finds it, and there is a test.
- When nobody read the output any more, the script crashed before its cleanup was complete. The new test fails without the fix.
- One test failed once: a process loses its environment just before its sockets close (7 of 60 tries in a separate measurement), so the cleanup could end while the port was still open. The script now waits for the ports, too.

| # | Result | Evidence |
|---|---|---|
| 1 | ✅ | The real run; "fails when an app never gets ready, and leaves nothing" |
| 2 | ✅ | "refuses a taken port, starts nothing and leaves its owner alone"; "refuses a root env file, …" |
| 3 | ✅ | "leaves out the provider, the key and other ports, and the example wins"; "gives the apps the example values and no provider or key" |
| 4 | ✅ | Every failing test looks for leftovers by a mark of its own; "stops everything and exits with 1 when it gets SIGTERM / SIGINT itself"; "also cleans up when nobody reads its output any more" |
| 5 | ✅ | "fails when an app is deaf / stubborn to Ctrl+C, then stops it"; "finds a process that detached itself while its parent ended" |
| 6 | ✅ | The exit codes of the real run and of the signal tests |
| 7 | ✅ | "passes when every app starts, answers and stops, also one without a port" |
| 8 | ✅ | `steps.mjs`, `verify-change`, `docs/workflow.md` |
| 9 | ✅ | See above |

Acceptance scenarios: A2.3 ✅ (the real run). `e2e/acceptance/` is unchanged on this branch.

Verdict: **PASS**

## Review (round 1)

Reviewed `git diff main...HEAD` at `ee58758`. I ran `checkDev` only with inline fake commands, never `pnpm dev`. I did not rerun the test suite.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | major | `scripts/check-dev.mjs:258-259` | **Exit code 0 although something was left after Ctrl+C.** `passed` becomes `true` at line 251. `cleanUp` then looks again, and if it finds marked processes it stops them and logs the count, but `passed` stays `true`. The loop at 234-241 trusts a single empty look. `processesWith` lists `/proc` first and reads each `environ` afterwards, so a process that forks a detached successor and ends in between is missed, and so is its successor. Next.js does this kind of handover at Ctrl+C. I confirmed the logic with a fake whose marked successor appears late. The output was `ok Ctrl+C: no process and no listener left after 0.1 s`, then `cleanup: stopped 1 processes that this check had started`, and `checkDev` returned `true`. I widened the gap artificially with a blocking `log`. Without that, 68 runs of a fast handover chain gave no wrong pass, so the window is narrow. It still breaks the requirement "anything left after SIGINT is a failure even if it is then cleaned up" and criteria 5 and 6. | Make it an invariant: when `stopped > 0` and `passed` is true, set `passed = failed(...)` with the names of what was found. Asking for two empty looks in a row before the `ok` line also closes most of the window. Add a test in which a process shows up only after the last look; it must return `false`. |
| 2 | minor | `scripts/check-dev.test.mjs:170-178`, `scripts/check-dev.mjs:264-273` | "Never touches a foreign process" is tested only for the refusal before the start. No test has a foreign listener that appears after the port check, so the branch at 269-273 is untested, and a cleanup changed to kill by port would pass every test. The code is right today: in my manual run the script failed and the foreign server still answered. | Add a test: a server in the test process starts to listen on the app's port during the run. Expect `false`, the message "did not start", and that the server still answers. |
| 3 | minor | `scripts/check-dev.mjs:158, 227` | A page that accepts the connection and never answers does end at the start limit (confirmed: 2.0 s with a 2 s limit). The output is only `FAILED  The operation was aborted due to timeout`, without the URL, so the evidence does not say which app hung. This path has no test, although it is what keeps the page checks inside the hard limit. | Catch the error in `openPage` and name the URL, keeping the reason of an interrupt. Add a fake mode that never answers. |
| 4 | minor | `scripts/check-dev.test.mjs:201-229` | `main()` is tested only for exit code 1. If it always exited with 1, or never reached a pass, only the manual real run would show it. "Exit code 0 only when every point passed" is the contract that the driver step reads. | Add a `spawnMain` test with a fake that passes: exit code 0 and `A2.3 PASSED`. `spawnMain` needs its app list as a parameter for that. |
| 5 | minor | `.claude/skills/verify-change/SKILL.md:40` | The skill says the script takes up to 5 minutes, but not to set a timeout for the command. The Bash tool's default is 2 minutes, so a slow first start could be cut off, or moved to the background, before the script's own limit applies. The step prompt has a general rule for long commands; a chat session has only this line. | Add "with a timeout of at least 360000 ms". |
| 6 | nit | `scripts/check-dev.mjs:259` | The log says "stopped 1 processes". | "stopped 1 process(es)", or list the names. |
| 7 | nit | `docs/progress.md:94` | The board says `in-progress`, the ticket file says `in-review`. | Align them when the ticket is handed over. |

**Checked, no finding**
- **Foreign processes**: signals go only to the script's own process group, while `state.ended` is still empty, and to pids whose `PATH` carries the random mark. Each cleanup signal follows a fresh look.
- **Time limit**: start and pages share one deadline, and stop, cleanup and the wait for the ports are all bounded. The total stays below 5 minutes.
- **Servers left behind**: failure, timeout, SIGINT, SIGTERM, SIGHUP and a closed output all reach the cleanup. SIGKILL to the script, and a process that drops the mark and has no port, are documented as risks.
- **Environment**: `LEFT_OUT` together with `.env.example` covers every variable in `dev.passThroughEnv`. A root env file is refused without being read.
- **Port taken between the check and the start**: a foreign server could answer the page check, but its port is still open after SIGINT, so the run fails.
- **Extension for T-B.4**: an entry without port and page works and is tested.
- **Scope**: `e2e/acceptance/**` is unchanged. The step prompt still forbids a bare `pnpm dev`, and no other driver rule changed. `answers` in `e2e-stack.mjs` is only exported.

Verdict: **CHANGES REQUESTED**. Finding 1 is a small fix, but it is the one way I found to get exit code 0 wrongly. Findings 2 to 5 are cheap to fix in the same round.

## Verification (round 2)
Run on 2026-12-30 at `d009d6d`, after the fixes for review round 1.

- `pnpm turbo run lint check-types test build`: ✅ 19 of 19 tasks, scripts 1017 tests. `check-dev.test.mjs`: 19 of 19, three runs at a time.
- `pnpm format:check`, `guards.mjs`: ✅.
- Findings 1 to 7 are fixed. 1: whatever the cleanup finds is a failure, and "nothing left" needs two empty looks in a row; the new test fails without it. 2, 3 and 4 have a test each. 5: the skill names the timeout. 6 and 7: done.
- The real run, exit code 0:

```
ok      the ports are free
ok      ready: web, backend
ok      http://localhost:3000/login answers 200 with Sign in to your account
ok      http://localhost:4000/api/health answers 200 with "status":"ok"
ok      Ctrl+C: no process and no listener left after 0.9 s (exit code 0)
A2.3 PASSED in 7 s
```

Criteria 1 to 9: ✅, with the evidence of round 1 and the new tests. A2.3 ✅.

Verdict: **PASS**

## Review (round 2)

Reviewed `git diff main...HEAD` at `047fd31`, mainly the fixes in `d009d6d`. I ran `checkDev` only with the fake `scripts/testing/fake-dev.mjs`, never `pnpm dev`. I did not rerun the test suite.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | minor | `scripts/check-dev.mjs:300-312, 269-274` | **The fix for finding 1 of round 1 has a small gap.** `cleanUp` returns only its first look (`found`). If that look is empty but a later one in the same function finds a marked process, the process is killed with SIGKILL. `stopped` is still empty, so `passed` stays `true` and no cleanup line is logged. The process also gets no SIGTERM first.<br><br>I confirmed the logic by hiding a late process from the first cleanup look only: it ended by SIGKILL and `checkDev` returned `true`. With nothing hidden, the same run correctly returned `false`. In a real run, two looks 100 ms apart and then the first cleanup look must all miss the process, and the next look must see it. That is far less likely than in round 1, hence minor. The comment "what the cleanup finds was left" and criteria 5 and 6 are still not strictly true. | Collect every process that any look of `cleanUp` sees, for example in a `Map` by pid, and return them all. Send SIGTERM to newly seen ones in the first loop. |
| 2 | nit | `scripts/check-dev.mjs:165-166` | When the connection fails, `error.message` of `fetch` is only `fetch failed`. The reason, such as `ECONNREFUSED`, is in `error.cause`, which is never printed. The URL is named now, so this only costs some evidence. | Add the message or code of `error.cause` when there is one. |
| 3 | nit | `scripts/check-dev.mjs:246` | If the stop limit is reached after only one empty look, the loop ends and the `ok` line is printed, although the comment above says one empty look is not enough. The cleanup look still follows. | Fail when `emptyLooks < 2`, or say in the comment that the limit wins. |

**Findings of round 1**

| # | Result |
|---|---|
| 1 (major) | Fixed for the case that was reported: two empty looks are needed, and what the first cleanup look finds turns the pass into a failure. The new test covers a process that shows up after the `ok` line. The remaining gap is finding 1 above. |
| 2 | Fixed. A foreign server takes the port during the run; the test expects `false`, the message, and that the server still answers. |
| 3 | Fixed. The URL is named, the reason is kept, and the `hang` mode has a test. |
| 4 | Fixed. `main()` is tested for exit code 0 and `A2.3 PASSED`. |
| 5 | Fixed. The skill names a timeout of 360000 ms. |
| 6, 7 | Fixed. The board and the ticket both say `in-review`. |

**Checked again**
- **Exit code 0**: apart from finding 1, I found no way to pass wrongly. Errors, an early end, a wrong page, a timeout and an open port all give `false`.
- **Foreign processes**: SIGINT goes only to the script's own group, and only while `state.ended` is empty. All other signals go to pids that carry the random mark, after a fresh look. Nothing is signalled by port or name.
- **Time limit**: the second look adds about 100 ms and stays inside the stop limit. Page checks share the start deadline, including reading the body. The cleanup and the wait for the ports are bounded, so the total stays below 5 minutes.
- **Servers left behind**: the changed paths all still reach the cleanup. SIGKILL to the script, and a process that drops the mark, remain documented risks.
- **Scope**: the fixes touch only the script, its tests, the fake, the skill line and the docs. The only driver change is still the one line in the step prompt, and a bare `pnpm dev` stays forbidden. `e2e/acceptance/**` is unchanged. `checked-elsewhere.md` is still open in task 5 for its own `test/` PR, as planned.

Verdict: **APPROVE**. Finding 1 is worth fixing before the merge because it is only a few lines and makes the invariant true; otherwise list it as a follow-up.

### Answers to round 2
1. Fixed: the cleanup returns everything that any of its looks has seen. New test: "reports a process that only a later look of the cleanup finds".
2. Fixed: the cause of a failed connection is in the message.
3. Fixed: at the stop limit, fewer than two empty looks are a failure.

No third review: the fixes are a few lines each, and the verification below covers them.

## Verification (round 3)
Run on 2026-12-30 at `36464e7`, after the fixes for review round 2.

- `pnpm turbo run lint check-types test build`: ✅ 19 of 19 tasks, scripts 1018 tests. `check-dev.test.mjs`: 20 of 20, three runs at a time.
- `pnpm format:check`, `guards.mjs`: ✅.
- The real run, exit code 0, and the same again inside a real headless step, which the driver's code judged `ok`:

```
ok      the ports are free
ok      ready: web, backend
ok      http://localhost:3000/login answers 200 with Sign in to your account
ok      http://localhost:4000/api/health answers 200 with "status":"ok"
ok      Ctrl+C: no process and no listener left after 0.9 s (exit code 0)
A2.3 PASSED in 6 s
```

Criteria 1 to 9: ✅. A2.3 ✅.

Verdict: **PASS**

## Metrics
- Model: claude-opus-5-6
- Second review (`/security-review` or `/code-review`, high-risk tickets only): not needed
- Started / shipped: 2026-12-30 / 2026-12-30 (PR open)
- Review rounds: 2
- Findings (blocker / major / minor / nit): 0 / 1 / 5 / 4, all fixed
- Acceptance scenarios run (passed / total): 1 / 1 (A2.3, by the new script)
- CI runs until green: 1
- Rescue interventions (count, reasons): 0
- Learning interventions (count, what): 0
