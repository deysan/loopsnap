# Architecture

Living document. Update it in the ticket that changes the architecture. No secrets here.

## System overview

```mermaid
flowchart LR
  U[Browser] --> W[Next.js web<br/>apps/web]
  W -- "/api/* rewrite" --> B[NestJS API<br/>apps/backend]
  B --> DB[(PostgreSQL)]
  B --> S[(Media storage<br/>local / S3)]
```

_Target after Epic B: a worker process and a queue for Motion jobs, an AI video provider behind `AnimationProvider`._

## Monorepo

pnpm workspaces (`apps/*`, `packages/*`) with Turborepo tasks `build`, `lint`, `check-types`, `test` and `dev` (`turbo.json`). Workspace packages use the `@repo/*` scope and depend on each other with `workspace:*`.

| Package | Purpose | Since |
|---|---|---|
| `apps/web` (`web`) | Next.js 16 App Router UI; code in `src/`, `@/*` maps to `src/*`. Styling: Tailwind v4 with the theme in `src/app/globals.css`; shadcn/ui components (Base UI) owned in `src/components/ui/`, `cn()` in `src/lib/utils.ts` (hand-written code imports it from `@/lib/utils`; generated `components/ui` files keep the CLI's `from 'cn'`). `src/proxy.ts` (Next.js proxy) sends signed-out visitors to `/login` before a page renders: it only checks that the Better Auth session cookie exists (optimistic, user experience only; the backend validates the session on every API call). It skips `/api/*`, Next.js build assets and root metadata files; `/login` and `/signup` (`src/lib/auth/routes.ts`) stay open with or without a cookie | T-0.2, T-0.3, T-4.2 |
| `apps/backend` (`backend`) | NestJS 12 API, an ESM app ([ADR 0002](adr/0002-backend-module-system.md)); code in `src/`, one folder per feature module (`health/`, `database/`). `main.ts` only bootstraps; `app.setup.ts` holds the HTTP setup shared with tests (global prefix `/api`, shutdown hooks); `config/env.ts` validates the environment with Zod at startup and serves it through a global, typed `ConfigService`. `database/` is a global `DatabaseModule`: a `pg` pool (bounded connect timeout, `error` listener, closed on shutdown) and a Drizzle instance injected with `@Inject(DATABASE)` as type `Database`; `database/schema.ts` is the one list of tables, read by the app and by `drizzle-kit` (`drizzle.config.ts`, migrations in `drizzle/`). `GET /api/health` pings the database: 200 up, 503 down within 2 s. `auth/` mounts Better Auth on `/api/auth` (email and password, database sessions, `trustedOrigins` from `UI_URL`, which the adapter also turns into app-wide credentialed CORS for GET, POST, PUT and DELETE; the library's origin check is forced on in every environment, so a state-changing request to `/api/auth/*` from another origin gets 403; other routes rely on the `SameSite=Lax` cookie and CORS, see T-6.2) and its global guard: every route needs a session unless marked `@AllowAnonymous()`; `GET /api/me` returns the signed-in user's id, name and email; `auth/auth.schema.ts` holds the `user`, `session`, `account` and `verification` tables. Tests: Vitest `unit` (next to the code) and `integration` (`test/`, PostgreSQL in Testcontainers with the migrations applied; `test/support/auth.ts` signs up test users; `auth-flow.http.test.ts` covers sign-up, sign-in, session, sign-out and origins). Planned: tRPC, uploads | T-2.2, T-2.3, T-3.1, T-3.2 |
| `packages/trpc` (`@repo/trpc`) | Shared Zod schemas and the generated `AppRouter` type | planned, T-6.3 |
| `packages/typescript-config` (`@repo/typescript-config`) | tsconfig presets: `base.json` (strict, NodeNext), `nextjs.json`, `nestjs.json` (base + decorator options) | T-0.2, T-2.2 |
| `scripts` (`@repo/scripts`) | Repository tooling with Vitest tests: CI guards (`ci/guards.mjs`), the `prepare` script, the Claude Code guard hook (`hooks/guard.mjs`) | T-0.4 |
| `packages/eslint-config` (`@repo/eslint-config`) | Flat config factories: `base` (typed `typescript-eslint`, turbo env rule, Prettier), `next` (adds `eslint-config-next`) | T-0.2 |

## Key flows
<!-- Add sequence diagrams as features land: auth, create post, like (optimistic), stories, Motion job. -->

## CI (GitHub Actions)

| Workflow / job | Runs on | What it does |
|---|---|---|
| `ci.yml` → `checks` | PRs, pushes to `main` | Composite `.github/actions/setup` (Node from `.nvmrc`, pnpm from `packageManager` with a store cache, `pnpm install --frozen-lockfile`), `pnpm format:check`, the compose database from `.env.example` with `db:migrate` run twice and a `db:generate` drift check on `apps/backend/drizzle`, then one `turbo run lint check-types test build` (backend integration tests start their own PostgreSQL container) with `.turbo/cache` kept in `actions/cache` |
| `ci.yml` → `guards` | PRs | `node scripts/ci/guards.mjs` (Node built-ins only, no install): acceptance holdout, merged migrations, env files, `minimumReleaseAgeExclude` |
| `pr-title.yml` → `pr-title` | PR opened, edited, synchronized | commitlint on the PR title |

All three are required checks in the `main` ruleset. Actions are pinned to commit SHAs; Dependabot (`.github/dependabot.yml`) updates npm packages and actions weekly with a 3-day cooldown. Workflows get read-only `contents` permission.

## Environments
| Env | Web | API | DB | Media |
|---|---|---|---|---|
| local | localhost:3000 | localhost:4000 | Docker Postgres | `./uploads` |

## Decisions
See `docs/adr/`.
