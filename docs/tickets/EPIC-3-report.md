# Epic 3 report — Auth backend

The backend now has Better Auth: email and password sign-up and sign-in, database sessions in an HttpOnly cookie, a global guard that answers 401 on every route except the public ones, and the four auth tables in the first real migration. The full flow (sign up, sign in, session, sign out) is tested end to end against a throwaway PostgreSQL in CI. There is no auth UI yet; Epic 4 connects the web forms. Both PRs are merged.

## What shipped
| Ticket | PR | Summary |
|---|---|---|
| T-3.1 | [#24](https://github.com/deysan/loopsnap/pull/24) | `better-auth` 1.7.30 with `@thallesp/nestjs-better-auth` 2.8.1 and the Drizzle adapter; the module's global `AuthGuard`, `@AllowAnonymous()` on health; `GET /api/me` returns only `{ id, name, email }`; `BETTER_AUTH_SECRET` (32+ chars, no `dev-only`/`test-only` value in production) and `UI_URL` required at startup, `https://` required in production; secure cookies in production, telemetry off; app-wide CORS from `trustedOrigins` documented and tested; the auth tables and migration `0000_auth_tables.sql` (moved here from T-3.2, because Better Auth 1.7 refuses requests without its schema) |
| T-3.2 | [#26](https://github.com/deysan/loopsnap/pull/26) | Integration tests for the whole flow over HTTP (sign up, sign in, `/api/me`, session survives a restart, sign out, old cookie refused); 4xx instead of 500 for bad input, duplicate email and wrong password; the origin (CSRF) check forced on in every environment, including `NODE_ENV=test`, with tests for untrusted origin, missing origin and cookie without origin |

Factory change: [#25](https://github.com/deysan/loopsnap/pull/25) lets the CI `guards` job accept appends to `drizzle/meta/_journal.json`, so new migrations no longer fail the merged-migration rule.

Roadmap change: [#23](https://github.com/deysan/loopsnap/pull/23) kept a small private route, `GET /api/me`, so the guard is testable before Epic 6.

## Demo
- Locally: `docker compose up -d --wait`, `pnpm --filter backend db:migrate`, `pnpm dev`, then:
  - `curl localhost:4000/api/me` → 401.
  - `curl -i -H 'Origin: http://localhost:3000' -H 'Content-Type: application/json' -d '{"name":"Ann","email":"ann@example.com","password":"correct-horse-1"}' localhost:4000/api/auth/sign-up/email` → 200 with a `better-auth.session_token` cookie (HttpOnly, SameSite=Lax).
  - With that cookie, `/api/me` → 200 `{ id, name, email }`. The same request with `Origin: http://evil.example` → 403 `INVALID_ORIGIN`.
- CI on `main`: after #24 [run 50494367015](https://github.com/deysan/loopsnap/actions/runs/50494367015), success; after #26 [run 50497854305](https://github.com/deysan/loopsnap/actions/runs/50497854305), success.

## Deviations from the course
- **Versions and API names**: current `better-auth` and the maintained adapter (no fork); the module registers the global guard itself, so we do not add an `APP_GUARD`; `@AllowAnonymous()` instead of `@Public()`. The module re-adds the JSON body parser for non-auth routes, so the course's "body parser off" step needs no manual work.
- **Settings**: secret and `UI_URL` validated at startup (the course reads them loosely and Better Auth falls back to a default secret in development).
- **Schema**: hand-written Drizzle schema in T-3.1 instead of the Better Auth CLI and a standalone `auth.ts`; the adapter checks it at runtime and the integration tests prove it.
- **Origin check**: forced on in every environment; the library turns it off under `NODE_ENV=test` (or a truthy `TEST` variable), which would have made our tests prove nothing.
- **Route**: `GET /api/me` stays (roadmap #23) instead of the course's throwaway test route.
- **Tests**: automated auth tests against PostgreSQL in Testcontainers, instead of checking tables by hand in pgAdmin.

No ADR: the auth library was already decided in `docs/stack.md`.

## Quality
- Tests added (backend): from 33 test cases after Epic 2 to 85 now. New unit tests for the env rules (secret, `UI_URL`, production rules) and the `/api/me` mapping; new integration files `auth.http.test.ts` (guard, CORS preflight, cookie flags) and `auth-flow.http.test.ts` (21 tests, the whole flow and the origin cases). e2e: no Playwright suite yet (T-4.3).
- Acceptance: 15 scenarios in `e2e/acceptance/epic-3.md`, all pass (A3.1–A3.14 checked locally with evidence in the ticket files, A3.15 is the CI run of the integration test).
- CI status on main: green after #26.
- Open follow-ups:
  - T-6.2: Better Auth's origin check covers only `/api/auth/*`. Decide how tRPC mutations are protected from cross-site requests (`SameSite=Lax` plus CORS, or an `Origin` check against `UI_URL`), with a test. Already in the roadmap.
  - T-13.x / T-14.2: cross-site cookies and proxy IP headers once the web runs on Vercel and the backend on AWS; rate limiting in T-15.2.
  - `GET /api/me` has an interface, not a Zod output schema; output schemas come with tRPC in Epic 6.
  - T-15.2: sign-up needs no email verification, and the sign-up response shows whether an email is already registered (account enumeration). Course behaviour, so a product choice for now; decide it in the security pass (added to T-15.2 in the roadmap). Found by the second review below.

### Second review (high risk)
Both tickets are auth code, so each needed a second review besides the `code-reviewer` subagent. It did not run before the merges. It ran after them, on 2026-12-19, on the human's request: `/security-review` on the merged auth changes (`git diff 9d815a2..e6bdef3`, #24 and #26), with the reviewer also reading the library sources (`@thallesp/nestjs-better-auth` 2.8.1, `better-auth` 1.7.30) to confirm defaults.

Result: **no high or medium findings** (bar: more than 80% confidence of a real exploit). Checked and safe: global guard coverage (only `GET /api/health` is anonymous); the `/api/auth` base path match (no lookalike paths); body parser re-enabled for non-auth routes only; CORS limited to the `UI_URL` origin with credentials; origin check on in every environment; cookie flags (HttpOnly, `SameSite=Lax`, `Secure` with `https` URLs in production); the secret (required, 32+ chars, example values rejected in production); session invalidation on sign-out; `/api/me` output and the password hash never in a response; unique email and session token, cascade deletes, indexed foreign keys; no raw SQL.

Notes below the bar: the sign-up enumeration follow-up above (T-15.2), and that future write routes (tRPC from Epic 6) rely on `SameSite=Lax` and CORS and need the tRPC auth middleware, both already in the roadmap (T-6.2, T-7.2).

## Cost
$0. No cloud or AI accounts; no recurring cost.

## Agent process
- Tickets (by lane): 2 (full 2).
- Acceptance scenarios: 15 (approved in #22), 15 pass, none changed after approval.
- Review rounds total: 2 (1 per ticket). Findings blocker / major / minor / nit: 0 / 0 / 5 / 5. All fixed except one nit (Zod output schema for `/api/me`, left until Epic 6). Second reviews: requested in both PRs, not run before merge; one `/security-review` over both after merge, no high or medium findings (see "Second review (high risk)").
- Rescue interventions: 1 (T-3.1: the CI migration guard rejected the journal append that every migration needs; the human approved the guard fix, #25).
- Learning interventions: 0.
- CI runs until green: T-3.1 2 (first failed on the guard above), T-3.2 1 (two earlier runs were cancelled by newer pushes, not failed).

## Retro
| Rescue intervention or repeated finding | Root cause | Fix (guard, CI check, skill edit, roadmap change) | PR |
|---|---|---|---|
| The CI `guards` job failed T-3.1 because `db:generate` appended to `drizzle/meta/_journal.json`, a file already on `main` (rescue) | The merged-migration rule from T-0.4 treated any change under `apps/backend/drizzle/` as an edit. T-2.3 committed an empty journal, so the first real migration hit it. No ticket had generated a migration before, so nothing caught it earlier | The guard now accepts a journal whose existing entries are an unchanged prefix, with tests in `scripts/ci/guards.test.mjs`; the hook still blocks hand edits | #25 |
| Roadmap scope did not fit the library: T-3.2 owned the tables, but Better Auth 1.7 refuses requests without them, so T-3.1 could not be tested | The roadmap was written from the course order, not from the current library | Moved the tables to T-3.1 in the roadmap during planning. Habit for `plan-ticket`: check whether the current library forces work across ticket lines, and move the scope in the plan instead of stubbing | #24 |
| Both reviews asked for a test of a path the plan had pushed to a later ticket (T-3.1: the positive guard path; T-3.2: cookie without origin) | Plans deferred tests together with the feature, even when the feature had moved earlier | Fixed in both PRs. No skill change yet; watch it in Epic 4 | #24, #26 |
| A library default that weakens a security check in tests (`isTest()` turns off the origin check) | Library behaviour, not ours | Forced the check on and added a mutation check during verify (remove the line, see the tests fail) | #26 |
| The high-risk second review was requested in both PRs but did not run before merge; it ran after the epic, at report time | `ship-ticket` asks for it in the PR body; nothing records whether it ran before merge | Proposal (needs your OK, `chore(factory)`): `ship-ticket` asks the second-review question in its final message and writes the answer (ran / skipped by choice) into the ticket metrics before setting `waiting-for-human-merge` | — |
| Ticket metrics say "PR open" after the merge (both tickets) | Same as Epic 2: metrics are written before the merge | No change: the PR link holds the real state, and this report records the merges | — |

- Autonomy: keep **MEDIUM**. `CLAUDE.md` keeps it until the Epic 3–4 gate, and e2e tests arrive only in T-4.3. Across Epics 1–3: 0 blockers or majors in 8 tickets, CI green on the first run in 7 of them, 2 rescues in total (a deliberate holdout check in Epic 2 and the journal guard gap here, now closed). Propose HIGH at the end of Epic 4 if T-4.3 adds Playwright to CI.

## Learning notes
- [T-3.1 Better Auth in NestJS](../learning/T-3.1-better-auth.md)
- [T-3.2 Auth flow end to end](../learning/T-3.2-auth-flow.md)

## Decision needed
- **Optional factory change**: should `ship-ticket` record the second-review result in the ticket (retro row 5)? Yes/no.
- Epic 4 acceptance scenarios are already merged (#22), so T-4.1 is ready. No secrets or accounts needed.
- Then: merge this PR and reply "continue".
