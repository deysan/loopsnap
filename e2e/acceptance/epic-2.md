# Epic 2 — Database and backend bootstrap: acceptance scenarios

Holdout set for Epic 2 (T-2.1, T-2.2, T-2.3). Written from the course (lessons 011–013) and `docs/roadmap.md`, before any code of the epic. The agent that implements Epic 2 must not change this file; changes go through a `test/*` branch and the human's merge.

Scope: this epic has no new screens. Its "user" is a developer who clones the repo and runs the stack: they act in a terminal and with plain HTTP requests (a browser address bar or `curl`), and see command output, HTTP status codes and response bodies. No scenario here expects accounts, sessions or tRPC (Epics 3, 4 and 6).

Wording: commands are the ones in `CLAUDE.md → Commands`. Response bodies and log messages are described by meaning, not by exact wording or format. "The backend" is the API server on port 3001; "the database" is the local PostgreSQL started with Docker Compose. Where the course and the roadmap differ (local Postgres and pgAdmin vs Docker; a "Hello World" root route vs a health route under `/api`), the roadmap wins.

When Playwright exists (T-4.3), the HTTP scenarios become specs with Playwright's request API; the terminal-only scenarios (A2.1, A2.2, A2.8, A2.9) stay as checks that `verify-change` runs by hand and CI covers where the roadmap says so.

---

### A2.1 One command starts a healthy local database
Tickets: T-2.1

- Given a developer with Docker running, a fresh clone and no database container yet
- When they copy the example env file to a real one without changing any value, and run `docker compose up -d`
- Then the command finishes without an error
- And within a minute `docker compose ps` shows the database service as running and "healthy"
- And a PostgreSQL client can connect on `localhost:5432` with the user, password and database name given in the example env file
- And the developer did not install PostgreSQL or any database GUI on their machine

### A2.2 Data survives a restart; a reset gives an empty database
Tickets: T-2.1

- Given the database from A2.1, where the developer created a table with one row
- When they run `docker compose down` and then `docker compose up -d`
- Then, once the service is healthy again, the table and its row are still there
- When they run `docker compose down -v` and then `docker compose up -d`
- Then, once the service is healthy again, the database exists but the table is gone (a clean, known state)

### A2.3 One command starts the web app and the backend together
Tickets: T-2.2

- Given a developer with dependencies installed and the database running
- When they run `pnpm dev` from the repo root
- Then both the web app and the backend start, and the output shows each of them as ready
- And `http://localhost:3000/login` still shows the sign-in page from Epic 1
- And the backend answers on `http://localhost:3001`
- When they stop `pnpm dev` (Ctrl+C)
- Then both processes stop and nothing keeps listening on ports 3000 or 3001

### A2.4 The backend reports that it is up
Tickets: T-2.2

- Given the backend is running
- When the developer requests `GET http://localhost:3001/api/health`
- Then the response status is 200
- And the body is JSON that says the service is OK
- And the request needs no login, cookie or token

### A2.5 The API lives under /api and unknown routes get a clean 404
Tickets: T-2.2

- Given the backend is running
- When the developer requests `GET http://localhost:3001/api/does-not-exist`
- Then the response status is 404
- And the body is a short JSON error, with no stack trace, file path or framework internals
- When they request `GET http://localhost:3001/health` (without `/api`)
- Then the response status is 404 as well: routes are served only under `/api`
- And the backend keeps running and still answers `GET /api/health` with 200

### A2.6 The backend refuses to start with a missing or broken setting
Tickets: T-2.2

- Given a developer whose env file lacks the database connection setting
- When they start the backend
- Then it stops at startup instead of starting half-configured: it does not listen on port 3001
- And the error output names the missing setting and says what is wrong with it, in one readable message, not a long stack trace only
- When they set it to a value that is not a valid connection string (for example `not-a-url`) and start again
- Then the backend again refuses to start, and the message names the same setting as invalid
- And in neither case does the output print the values of other settings (passwords, secrets)
- When they restore the setting from the example env file and start again
- Then the backend starts and `GET /api/health` returns 200

### A2.7 The health check notices when the database is down
Tickets: T-2.3

- Given the backend and the database are running, and `GET /api/health` returns 200 with the database reported as up
- When the developer stops the database (`docker compose stop`)
- Then within a few seconds `GET /api/health` returns 503, and the body says the database is not reachable (without the connection string or password)
- And the request returns within a few seconds instead of hanging
- And the backend process does not crash
- When they start the database again (`docker compose start`) and it is healthy
- Then `GET /api/health` returns 200 again, without restarting the backend

### A2.8 Migrations run on a fresh database
Tickets: T-2.3

- Given a developer who reset the database with `docker compose down -v` and `docker compose up -d`
- When they run `pnpm --filter backend db:migrate`
- Then the command finishes with success (exit code 0) and reports that migrations were applied or that there was nothing to apply
- When they run it a second time
- Then it succeeds again and changes nothing
- And the same migrate step passes in CI against a fresh PostgreSQL service on every pull request

### A2.9 Generating migrations with no schema change creates nothing
Tickets: T-2.3

- Given a clean working tree with the database running
- When the developer runs `pnpm --filter backend db:generate`
- Then the command succeeds and reports that there are no schema changes
- And `git status` shows no new or changed files
