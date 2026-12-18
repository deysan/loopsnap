# Epic 2 report — Backend foundation

A local PostgreSQL in Docker, a NestJS 12 backend in the monorepo with validated settings, and Drizzle ORM with a migration pipeline and a health check that sees the database. There are no product features yet: this epic is the base that Better Auth (Epic 3) builds on. All three PRs are merged.

## What shipped
| Ticket | PR | Summary |
|---|---|---|
| T-2.1 | [#17](https://github.com/deysan/loopsnap/pull/17) | PostgreSQL 18 in `docker-compose.yml`: a dedicated `loopsnap` role and database from `.env` values, a health check (`docker compose up -d --wait`), a named volume, the port bound to localhost only; compose smoke steps in CI |
| T-2.2 | [#19](https://github.com/deysan/loopsnap/pull/19) | ESM NestJS 12 app in `apps/backend` (ADR 0002), port 4000, routes under `/api`, `GET /api/health`, Zod validation of the root `.env` at startup with a readable exit; `pnpm dev` starts web and backend; Vitest + supertest |
| T-2.3 | [#20](https://github.com/deysan/loopsnap/pull/20) | Drizzle ORM: a `DatabaseModule` with factory providers (`pg` pool + Drizzle), pool hardening (error listener, timeouts, close on shutdown), one schema barrel, `db:generate` / `db:migrate` / `db:studio`, an empty committed journal; health returns 503 with `database: 'down'` when the database is unreachable; Testcontainers integration tests; migrate and drift checks in CI |

Acceptance change: [#18](https://github.com/deysan/loopsnap/pull/18) moved the backend port in the scenarios from 3001 to 4000 after the human's product decision in T-2.2.

## Demo
- Locally: `docker compose up -d --wait`, `pnpm --filter backend db:migrate`, `pnpm dev`, then `curl localhost:4000/api/health` → `{"status":"ok","database":"up"}`. Stop the database (`docker compose stop db`) and the same call returns 503 `{"status":"error","database":"down"}` within about 2 s.
- CI on `main`: after #19 [run 50302522520](https://github.com/deysan/loopsnap/actions/runs/50302522520), success; after #20 [run 50309890293](https://github.com/deysan/loopsnap/actions/runs/50309890293), success.

## Deviations from the course
- **Module system**: ESM NestJS 12 instead of the course's CommonJS NestJS 11 ([ADR 0002](../adr/0002-backend-module-system.md)). The lesson 047 claim that Nest supports only CommonJS no longer holds; T-9.2 re-decides the shared package with this in mind.
- **Database setup**: Docker Compose instead of a host install and pgAdmin; a dedicated role instead of the `postgres` superuser; localhost-only port.
- **Settings**: one repo-root `.env` for Compose, the backend and `drizzle.config.ts`, validated with Zod at startup. The course reads `process.env` without validation from `apps/backend/.env`.
- **Health**: only `GET /api/health`, which checks the database and returns 503 when it is down. The course has a "Hello World" route and no health check.
- **Tests**: Vitest + supertest, plus integration tests against a real PostgreSQL in Testcontainers, instead of Jest and no database tests.
- **Migrations**: `generate` + `migrate` with a committed journal, run on a fresh database in CI with a drift check.

## Quality
- Tests added (backend): 33 test cases in CI. Unit: 5 files next to the code (env schema, `withTimeout`, the pool, health service and controller). Integration: 2 files in `apps/backend/test/` (HTTP with supertest; the database module against Testcontainers, including a dropped connection and shutdown). e2e: no suite yet (T-4.3). All 9 acceptance scenarios (A2.1–A2.9) were walked by hand and pass.
- CI status on main: green after #20 (Testcontainers, migrate ×2 and the drift check included).
- `pnpm test` now needs Docker running. `pnpm --filter backend test --project unit` skips the integration tests.
- Open follow-ups:
  - T-15.3: a server-side `statement_timeout` for the pool. The health timeout bounds the wait but does not free a connection when the database stalls after connecting (T-2.3 review, finding 4).
  - T-13.3: split database settings and RDS TLS, as in the reference code's final version.
  - T-3.1: mark `GET /api/health` `@Public()` once the global `AuthGuard` exists.

## Cost
$0. No cloud or AI accounts; no recurring cost.

## Agent process
- Tickets (by lane): 3 (full 1, light 0, you build 2).
- Acceptance scenarios: 9 in `e2e/acceptance/epic-2.md` (approved in #16). All 9 pass. Changed once after approval, in #18: the backend port 3001 → 4000, the human's product decision, on a `test/*` branch as the guard requires.
- Review rounds total: 3 (1 per ticket). Findings blocker / major / minor / nit: 0 / 0 / 7 / 4. All fixed except one minor, which became the T-15.3 follow-up. Second reviews: none needed (local tooling, no auth, uploads, infra or migrations on existing data).
- Rescue interventions: 1 (T-2.2, see the retro).
- Learning interventions: 3. The human wrote the health module (T-2.2) and `DatabaseModule` with `HealthService.check()` (T-2.3), and chose port 4000 for the backend (T-2.2).
- CI runs until green: 1 for each ticket.

## Retro
| Rescue intervention or repeated finding | Root cause | Fix (guard, CI check, skill edit, roadmap change) | PR |
|---|---|---|---|
| The auto-mode check blocked the agent from editing the acceptance scenarios on a `test/*` branch after the port change; the human re-confirmed and #18 went through (T-2.2, rescue) | Acceptance edits are a holdout by design. The human's "change the port" decision did not say "and the scenarios", so the check treated the edit as unapproved | No change: asking the human before a scenario changes is the intended behaviour, and the guard allowed the `test/*` branch. When a product decision touches scenarios, the agent should ask for both in the same question | — |
| A host-installed PostgreSQL holds port 5432 on the dev Mac (T-2.1) | The human's machine, not the repo | `POSTGRES_PORT` is configurable (default 5432; the human uses 5433 locally); CI proves the default | #17 |
| Guard blocks shell commands whose text mentions env files (T-2.1, T-2.2, T-2.3) | The env rule matches command text on purpose, to fail safe | No change, as in the Epic 0 and 1 retros: Write/Edit or `--env-file .env.example` work, and a false negative would leak secrets | — |
| Scripts were added twice to `apps/backend/package.json` after a guard block interrupted a shell edit (T-2.3, review finding 3) | The agent lost track of an edit that had already landed | Caught by review and fixed. Habit: after a blocked command, re-read the file before redoing the edit | #20 |
| Ticket metrics say "PR open" after the merge (all three tickets) | `ship-ticket` writes metrics before the merge, and nothing updates them afterwards | No change: the PR link holds the real state, and this report records the merges | — |

- Autonomy: keep **MEDIUM**. `CLAUDE.md` keeps it until the Epic 3–4 gate, when e2e tests run in CI. The numbers support HIGH later: across Epics 1–2, 0 blockers or majors, CI green on the first run in all six tickets, and 1 rescue that was a deliberate holdout check, not a factory failure.

## Learning notes
- [T-2.1 PostgreSQL in Docker](../learning/T-2.1-postgres-docker.md)
- [T-2.2 NestJS app](../learning/T-2.2-nestjs-app.md)
- [T-2.3 Drizzle ORM](../learning/T-2.3-drizzle-orm.md)

## Decision needed
- Epic 3 (Better Auth in NestJS, auth schema and migrations) needs its acceptance scenarios (`e2e/acceptance/epic-3.md`) merged before T-3.1 (Definition of Ready). They must be written by `write-acceptance` in a **separate session** from the one that implements Epic 3, then approved and merged by you.
- Epic 3 is auth code, so both tickets count as high-risk: each also gets a human-run `/security-review` or `/code-review` before merge.
- T-3.1 needs `BETTER_AUTH_SECRET` in your root `.env` (you add it; the agent will only add a placeholder to `.env.example`).
- Then: merge this PR, run `write-acceptance` for Epic 3 in a new session, merge its PR and reply "continue".
