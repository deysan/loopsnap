# Scenarios of Epics 1–4 without a Playwright test

Epics 1–4 have 59 scenarios. 52 have a test in `epic-1.spec.ts` to `epic-4.spec.ts`. The 7 below have none: they are about commands, containers and CI itself, and running them inside the suite would stop or empty the database and the servers that the other tests use.

CI does not cover A2.2 and A2.3. `verify-change` repeats them when a ticket changes `docker-compose.yml` or how `pnpm dev` starts the apps. "By hand only" means that there is no script for it.

The introduction of `epic-2.md` already leaves A2.1, A2.2, A2.8 and A2.9 outside Playwright. A2.3 is a new addition to that list.

| Scenario | Why no test here | What checks it |
|---|---|---|
| A2.1 One command starts a healthy local database | The suite needs this database before its first test | CI, job `checks`: "Start the compose database" (`docker compose up -d --wait` with the unchanged example values) and "Query the compose database" (`psql` on `localhost:5432` with the example login) |
| A2.2 Data survives a restart; a reset gives an empty database | It stops the database and deletes its data | **By hand only.** Last run 2026-12-27, in a throwaway compose project: the row was there after `down` and `up`, no table after `down -v` and `up` |
| A2.3 One command starts the web app and the backend together | `pnpm dev` needs the fixed ports 3000 and 4000, which the suite uses | `node scripts/check-dev.mjs` runs the whole scenario; only exit code 0 is a pass. It sends SIGINT to the process group, as Ctrl+C does, but without a real terminal. Last run 2026-12-30: passed. CI does not run it: it starts the built apps |
| A2.8 Migrations run on a fresh database | It needs an empty database | CI, job `checks`: "Apply migrations twice", on the new database of each run. It fails when either run fails. That the second run changes nothing was seen by hand on 2026-12-27 (10 applied migrations before and after) |
| A2.9 Generating migrations with no schema change creates nothing | It is about a command and the files of the repo | CI, job `checks`: "Check migrations match the schema" (`db:generate`, then `git status` on `apps/backend/drizzle`) |
| A3.4 Migrations create the auth tables on a fresh database | It needs an empty database | CI, job `checks`: the two steps of A2.8 and A2.9. The tables for users, sessions and accounts are also read and written in `apps/backend/test/auth-flow.http.test.ts`, on a new migrated PostgreSQL. No test names the verifications table; all four were seen by hand on 2026-12-27 |
| A3.15 Auth works end to end in CI | It is about CI | `apps/backend/test/auth-flow.http.test.ts` (sign-up, sign-in, session and sign-out on PostgreSQL in Testcontainers), run by `pnpm turbo run lint check-types test build` in the job `checks`, which the rules of `main` require |

## Tests that stand in for a part of a scenario

- **A2.7** closes a connection in front of the database instead of stopping the container, because the other tests need it. The backend sees the same: its connections break and new ones are refused.
- **A2.6, A2.7, A3.3 and A3.10** use a second copy of the built backend on a free port, not the one on port 4000. It gets its settings as variables, not from an env file.
- **A4.14** gives the browser the answer of a web app that cannot reach its backend (500, plain text) instead of stopping the backend.
- **A4.18**, last line: the test runs in the required job `checks`, like every test here.
