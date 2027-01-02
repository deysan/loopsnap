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

Epic B has 39 scenarios. 36 have a test in `epic-b.spec.ts`; the 3 below have none. The tests named here check them instead.

Where no folder is given, the test file is in `apps/backend/test/`. `%s` in a name stands for the values of a test that runs several times.

| Scenario | Why no test here | What checks it |
|---|---|---|
| AB.16 The limits start again the next day | A browser cannot make a day pass on the server | `motion-limits.int.test.ts`, with a fake clock: 'gives everybody new loops and the app a new budget'. It asks for "Slow zoom" and for "Parallax" when the user has no loops left |
| AB.28 Every check and every price is on record | It is about records and logs that no user sees | `motion-safety.int.test.ts`: 'have the status, the times, the check and the price of every loop, and nothing private is in the log'. It makes the five loops of the scenario with the fakes, without HTTP. The key of OpenAI: `apps/backend/src/animations/safety/openai-safety-check.test.ts` looks for it in the log after each of its tests. The key of fal: `loop-runner.int.test.ts` looks for it in the log after each of its tests, and in 'is in no log line when fal repeats it in every answer' a fake fal sends it back. The cookie of a real session: `loops.http.test.ts`, over HTTP: 'has the loop and the error of a user, but never the cookie of the session' |
| AB.31 A loop that is not shared is deleted after 24 hours | It needs a clock that moves by 24 hours, and the scheduled cleanup | See "The parts of AB.31" |

## The parts of AB.31

| Part | What checks it |
|---|---|
| The files go after 24 hours and not before; the row with its cost and the photo stay; a second run changes nothing and logs no error | `animations.cleanup.int.test.ts`, with a fake clock: 'deletes the files of a loop that waited for 24 hours, and keeps its row and photo' |
| The limits and the budget of the day do not change | The same file: 'leaves the budget and the limits of the day as they were', on a discarded loop. It compares columns from which they are counted |
| A discarded loop loses its files at once; a shared one keeps them | The same file: 'deletes the files of a discarded loop at once' and 'never touches a shared loop, or one that is not ready' |
| The cleanup runs by itself | `apps/backend/src/animations/animations.schedule.test.ts`: 'runs every hour, and stops with the app' |
| After 24 hours the loop is not offered any more, also before the cleanup | `apps/backend/src/animations/animation.mapper.test.ts`: 'ends the waiting after exactly 24 hours, without a cleanup' |
| It cannot be shared any more | `share-loop.int.test.ts`, with a fake clock: 'is possible for 24 hours, also without a cleanup' |
| The user can start a new loop | `motion-limits.int.test.ts`, with a fake clock: 'stops the next one for 24 hours, and not longer' |
| What the open preview says after "Share"; the caption stays and there is no post | `apps/web/src/components/posts/create-loop.test.tsx`, a component test: 'keeps photo and caption when the loop is no longer kept' |
| The photo stays while a loop, a post, a story or a profile picture needs it | `stories.cleanup.int.test.ts`: 'keeps the photo while the loop is %s' and 'deletes expired stories, and only the files that nothing else uses' |
| The addresses of the deleted files answer 404 | `loops.http.test.ts`, for the video, the GIF and the still picture, with the local folder and with S3: 'answer 404 once a loop has waited for 24 hours, and not before' and 'answer 404 after the loop was discarded'. Those of a shared loop: 'still load for a loop that was shared' |

## Parts of the other Epic B scenarios

| Scenario | Part without a test here | Why | What checks it |
|---|---|---|---|
| AB.18, AB.34, AB.36, AB.37, AB.39 | Nothing was handed to the safety check or the provider, and the global budget did not change | No answer of the app says so | A refused request stores no loop and no job, and the worker gets its work only from there. `motion-limits.int.test.ts`: '%s comes before everything after it, and nothing is stored', 'the switch, the consent and the budget stop %s' (each fal style), 'only a budget of 0 stops %s, and it changes no sum' (the free styles) and, for AB.39, 'stops the styles of fal, for this user only, and not the free ones'. For AB.37 `motion-safety.int.test.ts`: 'is asked for again after version 1, and nothing is handed over before (AB.37)' |
| AB.26 | The provider is not asked and the global budget does not change when the check refuses or is down | As above | `motion-safety.int.test.ts`: 'is not sent and costs nothing when the check blames %s' and 'is not sent and costs nothing when the check %s' |
| AB.27, AB.34, AB.36 | A request that is refused earlier is not an attempt | The count of attempts is not shown anywhere | Attempts are counted from the stored loops, and a refused request stores none. `motion-limits.int.test.ts`: 'ends exactly 10 minutes after the first one, whatever was refused meanwhile' (AB.27) and '%s comes before everything after it, and nothing is stored' (AB.34, AB.36) |
| AB.26 | While the check is down, "Slow zoom" and "Parallax" are still made | The fake check is down only for one word in a prompt, and these styles have no prompt | `motion-safety.int.test.ts`: 'is made without the check, also while that is down: %s' |
| AB.37 | A user who agreed to the text of T-B.7 is asked again | Since T-B.8 nobody can agree to the old text any more. The test here shows that the API refuses it | With a stored consent to version 1: `motion-consent.int.test.ts`, 'asks a user again who agreed before OpenAI was named (AB.37)', and `motion-safety.int.test.ts`, 'is asked for again after version 1, and nothing is handed over before (AB.37)' |
| AB.27 | After 10 minutes she can create a loop; the refused request does not make the wait longer | A test cannot wait 10 minutes | `motion-limits.int.test.ts`, with a fake clock: 'ends exactly 10 minutes after the first one, whatever was refused meanwhile' |
| AB.34 | The stored date and version; the change of the companies, also with a consent to the old version | The companies and the version are part of the code. The test here only sends a version that never existed | `motion-consent.int.test.ts`: 'keeps the first date when the user agrees twice' and 'asks again when the companies change'. The refusal after the change: `motion-limits.int.test.ts`, 'the switch, the consent and the budget stop %s'. In the same file, later loops: 'keeps its date and its version when the user makes loops later'; the consent to a changed text: 'is needed again after the text has changed, and only for the styles of fal'. These two show that the request for a loop is accepted, without a worker. That the worker then makes it: `motion-safety.int.test.ts`, 'is checked with its photo and prompt, and then sent: %s' |
| AB.33 | "As long as the companies are the same": the dialog after a change | As above | `apps/web/src/components/posts/create-loop.test.tsx`, a component test: 'names the new companies after a change, and agrees to that version' |
| AB.23 | The mark "AI" can be read on a light and on a dark photo; the video has no mark | The fake makes the same clip from every photo. The test here checks the mark in every picture of that GIF, and that the still picture has none | `apps/backend/test/loop-media.int.test.ts`: 'has the mark "AI" in every picture of a … GIF, and nowhere else', on a light and a dark clip |
| AB.24 | What is in the picture is not stretched | The fake clip does not show the photo. The test here checks the shape of the video, and that the page does not stretch it | The same file, "the shape" |
| AB.29 | There is still one report after the second one | No answer of the app says so. The test here reads the message | `posts.router.int.test.ts`: 'stores one report per user, with the first reason, and hides nothing' and 'stores one report for many requests at the same moment' |

## Tests of Epic B that use something in place of the real thing

- **AB.17, AB.18, AB.35 and AB.36** start a second copy of the built app (`helpers/second-app.ts`): backend, worker, web app and a new database, which is deleted afterwards. It needs a fresh `pnpm build`, also on a developer's machine. A small server in front of it sends `/api/*` to the second backend, because that address is fixed when the web app is built.
- **AB.21** changes `play()` in the page to act like a browser that lets no video start by itself: Chromium has no such setting for a video without sound.
- **AB.10, AB.23, AB.29, AB.30, AB.33 and AB.38**: where a scenario says that the server answers with an error or a file cannot be loaded, the browser gets that answer from the test.
