# Scenarios of Epics 1–4 without a Playwright test

Epics 1–4 have 62 scenarios. 55 have a test in `epic-1.spec.ts` to `epic-4.spec.ts`. The 7 below have none: they are about commands, containers and CI itself, and running them inside the suite would stop or empty the database and the servers that the other tests use.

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

# Scenarios of Epic B without a Playwright test

Epic B has 36 scenarios. 33 have a test in `epic-b.spec.ts`; the 3 below have none. "Due in" is the ticket that has to write the check: its backend tests do not exist yet.

| Scenario | Why no test here | What checks it |
|---|---|---|
| AB.16 The limits start again the next day | A browser cannot make a day pass on the server | Backend tests with a fake clock. Due in T-B.6 |
| AB.28 Every check and every price is on record | It is about records and logs that no user sees | Backend tests on the stored rows and the log. Due in T-B.8 |
| AB.31 A loop that is not shared is deleted after 24 hours | It needs a clock that moves by 24 hours, and the scheduled cleanup | Backend tests with a fake clock. Due in T-B.6 (cleanup, sharing too late) and T-B.7 (what the open preview says; a component test) |

## Parts of the other Epic B scenarios

| Scenario | Part without a test here | Why | What checks it |
|---|---|---|---|
| AB.18, AB.26, AB.34, AB.36, AB.37, AB.39 | Nothing was handed to the safety check or the provider, and the global budget did not change | No answer of the app says so | Backend tests. Due in T-B.6, for the safety check in T-B.8 |
| AB.27, AB.34, AB.36 | A request that is refused earlier is not an attempt | The count of attempts is not shown anywhere | Backend tests. Due in T-B.8 |
| AB.26 | While the check is down, "Slow zoom" and "Parallax" are still made | The fake check is down only for one word in a prompt, and these styles have no prompt | Backend tests. Due in T-B.8 |
| AB.37 | A user who agreed to the text of T-B.7 is asked again | Once T-B.8 is built, nobody can agree to the old text any more. The test here shows that the API refuses it | Backend tests with a stored consent to the old version. Due in T-B.8 |
| AB.27 | After 10 minutes she can create a loop; the refused request does not make the wait longer | A test cannot wait 10 minutes | Backend tests with a fake clock. Due in T-B.8 |
| AB.34 | The stored date and version; the change of the companies, also with a consent to the old version | The companies and the version are part of the code. The test here only sends a version that never existed | Backend tests. Due in T-B.6 |
| AB.33 | "As long as the companies are the same": the dialog after a change | As above | A component test. Due in T-B.7 |
| AB.23 | The mark "AI" can be read on a light and on a dark photo; the video has no mark | The fake makes the same clip from every photo. The test here checks the mark in every picture of that GIF, and that the still picture has none | `apps/backend/test/loop-media.int.test.ts`: 'has the mark "AI" in every picture of a … GIF, and nowhere else', on a light and a dark clip |
| AB.24 | What is in the picture is not stretched | The fake clip does not show the photo. The test here checks the shape of the video, and that the page does not stretch it | The same file, "the shape" |
| AB.29 | There is still one report after the second one | No answer of the app says so. The test here reads the message | Backend tests. Due in T-B.8 |

## Tests of Epic B that use something in place of the real thing

- **AB.17, AB.18, AB.35 and AB.36** start a second copy of the built app (`helpers/second-app.ts`): backend, worker, web app and a new database, which is deleted afterwards. It needs a fresh `pnpm build`, also on a developer's machine. A small server in front of it sends `/api/*` to the second backend, because that address is fixed when the web app is built.
- **AB.21** changes `play()` in the page to act like a browser that lets no video start by itself: Chromium has no such setting for a video without sound.
- **AB.10, AB.23, AB.29, AB.30, AB.33 and AB.38**: where a scenario says that the server answers with an error or a file cannot be loaded, the browser gets that answer from the test.
