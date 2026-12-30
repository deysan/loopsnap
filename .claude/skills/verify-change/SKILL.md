---
name: verify-change
description: Prove a ticket branch works - run lint, types, tests, build, migrations and e2e, check each acceptance criterion with evidence, and smoke-test the UI. Use as step 4 of a ticket or when asked to "verify", "check" or "test" a change.
---

# Verify a change

Goal: evidence, not belief. Every acceptance criterion gets a concrete proof.

## Automated checks (from the repo root)

Run each check once. In round 2 and later, run what failed and what the fix can affect; CI runs everything again on the PR. Repeat a passing test only to pin down a flaky one.

1. `pnpm lint`
2. `pnpm check-types`
3. `pnpm test`
4. `pnpm build`
5. When the branch changes the schema or a migration, apply the migrations to an empty database. Use a throwaway compose project: `docker compose down -v` on the normal one wipes the human's development data.
   ```sh
   POSTGRES_PORT=5434 docker compose -p loopsnap-verify --env-file .env.example up -d --wait
   DATABASE_URL=postgresql://loopsnap:loopsnap@localhost:5434/loopsnap pnpm --filter backend db:migrate
   docker compose -p loopsnap-verify --env-file .env.example down -v
   ```
   Then check that `db:generate` produces no new migration (schema and migrations agree).
6. `ACCEPTANCE_TICKETS=<id> pnpm test:e2e` when the ticket touches UI, auth, uploads or any user flow. One run covers our own e2e tests and the acceptance scenarios below.
7. Security quick scan of the diff (`git diff main...HEAD`): no secrets or tokens, no `.env` files, no course transcripts, no disabled checks, no new `any`.

Record each command with pass or fail and the important output lines (failing test names, error messages). Do not paste huge logs.

## Acceptance criteria

Go through the numbered criteria in `## Plan`. For each one write: `✅ / ❌ — evidence`, where evidence is a test name, a command result, an HTTP response or a screenshot path.

## Acceptance scenarios (holdout)

Check `e2e/acceptance/epic-<n>.md` for scenarios whose `Tickets:` line names this ticket or an earlier one.
- If the epic has a `.spec.ts`, take the results from check 6: it runs the scenarios tagged with this ticket and every shipped ticket (add `--project acceptance` to run only those). If no scenario of this ticket appears in the output although it has some, that is a FAIL, not a pass.
- A scenario without a test is listed in `e2e/acceptance/checked-elsewhere.md` with the reason and what checks it (today 7 of epics 1–4). Most are covered by CI. CI does not cover two, so repeat both when the branch changes `docker-compose.yml` or how `pnpm dev` starts the apps (a `dev` script in any `package.json`, the `dev` task in `turbo.json`):
  - **A2.2** (data survives a restart, a reset empties the database): only in the throwaway compose project of check 5, because the scenario runs `down -v`.
  - **A2.3** (`pnpm dev` starts and stops all apps): `node scripts/check-dev.mjs`, in the foreground, also in a step of the ticket driver. It needs the local database up and migrated, and takes 5 minutes at most, so give the command a timeout of 360000 ms. Its output is the evidence; only exit code 0 is a pass. If it refuses because a port is taken by a server that is not yours, leave that server and record A2.3 as not run: that is not a pass. When `pnpm dev` gets a new process, add it to `APPS` in the script.
- Write one row per scenario: `id — ✅ / ❌ — evidence`. A failing scenario is a FAIL even if every acceptance criterion in the plan passes: the plan may be wrong, the scenario was approved by the human.
- Confirm that `git diff main...HEAD -- e2e/acceptance` is empty. If not, FAIL.

## UI smoke test

When the ticket changes UI, start the app (`pnpm dev`, see Servers below) and walk the main flow in a real browser (Playwright, or a browser MCP if available). Check desktop and mobile widths and dark mode. Save 1–3 screenshots to `docs/tickets/assets/<id>-*.png` and list them. Check the browser console for errors.

## Servers

`pnpm test:e2e` stops the servers it started. Only `pnpm dev`, or a run that was killed, can leave some behind.

1. **Before you start one**, look at the ports: `ss -ltnp | grep -E ':(3000|4000) '`. Something already listens there: it is the human's, or another session's, so leave it running at the end. Reuse it if `/api/health` answers; if not, tell the human. `pnpm test:e2e` never reuses it and stops with "Port … is taken": then run the tests in an extra worktree.
2. **Start it** as a background task of its own (`run_in_background`), not with `&` inside another command: `echo "sid $$"; pnpm dev`. The task owns every process that belongs to it, and the printed session id proves later which ones are yours.
3. **Stop it** with `TaskStop` as soon as you no longer need it, at the latest before you end the session, also when you stop at `BLOCKED` or hand over to the human. After that, a server on the port is not yours: the human may have started one in the meantime.
4. **Only when a run of yours was killed, or you used `&`**, servers can be left. `pnpm dev` starts more than 20 processes, and killing only the listener leaves the rest, so stop their whole session. Look first, once per port:
   ```sh
   ss -ltnp | grep ':4000 '                 # shows pid=<pid>
   ps -o sid= -p <pid>
   ps -s <sid> -o pid,lstart,args           # everything that the kill would stop
   readlink /proc/<pid>/cwd                 # must be in your checkout
   ```
   It is yours if `<sid>` is the one you printed. Playwright gives each server a session of its own; those are yours if the port was free before the run, the oldest process in the list started between the start and the end of that run (watchers restart their children later), and the list holds only the server, no terminal shell and no `pnpm dev`. Then `pkill -TERM -s <sid>`. In any doubt leave it, and tell the human the port, the process id and the folder. Never use `pkill node`, `pkill -f next` or `killall`: they also hit the human's servers.

The database of the main checkout (`loopsnap-db-1`) stays up: it is the human's.

## Extra worktree

In a folder made by `git worktree add`:

- Run `pnpm install` in one new worktree at a time: they share the git hooks, and two installs at once can fail.
- `pnpm test:e2e` works as it is. It computes its own ports and compose project from the path (`scripts/e2e-stack.mjs`), and every run starts with an empty, migrated database. Do not start or migrate one yourself.
- "Port … is taken" means that a server is left from an earlier run (see Servers), or, rarely, that another worktree got the same ports. The message names the port and the folder; use that port in Servers, step 4. A run that got as far as starting its servers proves that the ports were free before it. Never change the ports to get past the message.
- Do not run `pnpm dev`, `db:migrate`, `db:seed` or plain `docker compose` there: they use the ports and the database of the main checkout. The migration check above (item 5) is fine, because it names its own database, but run it in one worktree at a time: its project name and port are fixed. For the UI smoke test, write a temporary test in `e2e/tests/` that takes the screenshots, run it, and delete it.
- Two worktrees can run the whole suite at the same time (tried once: at most 4.3 of the sandbox's 6 GB in use). Three are not tried. If tests time out, check the memory first.
- To run only some files, put their names before `--project`, which takes everything after it as project names: `pnpm test:e2e epic-11 epic-12 --project acceptance`.
- Before you remove the worktree: stop its servers, then `pnpm test:e2e:clean`, then `git worktree remove`. The other way round, the container and its data stay behind.

## Output

Append `## Verification (round N)` to the ticket file with: commands and results, acceptance criteria table, screenshots, and a verdict:
- **PASS**: set `Status: in-review` and hand over to `review-change`.
- **FAIL**: list what to fix, set `Status: in-progress` and hand back to `implement-ticket`.

## Rules

- Never mark a criterion as passed without evidence.
- Never change tests or thresholds just to get a pass. If a test is wrong, say why in the verification section and fix it as a separate commit.
- A flaky test is a failure: find the cause or mark `BLOCKED`.
