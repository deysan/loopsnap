# T-F.12 — Scenario A2.3 as a script that a driver step can run

Status: in-review
Lane: full
Branch: chore/T-F.12-dev-scenario
PR: —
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
- [ ] 5. `checked-elsewhere.md` on a `test/` branch, learning note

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

## Metrics
- Model: claude-opus-5-6
- Second review (`/security-review` or `/code-review`, high-risk tickets only): not needed
- Started / shipped: 2026-12-30 /
- Review rounds:
- Findings (blocker / major / minor / nit):
- Acceptance scenarios run (passed / total):
- CI runs until green:
- Rescue interventions (count, reasons): 0
- Learning interventions (count, what): 0
