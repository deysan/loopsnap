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
| `apps/web` (`web`) | Next.js 16 App Router UI; code in `src/`, `@/*` maps to `src/*`. Styling: Tailwind v4 with the theme in `src/app/globals.css`; shadcn/ui components (Base UI) owned in `src/components/ui/`, `cn()` in `src/lib/utils.ts` (hand-written code imports it from `@/lib/utils`; generated `components/ui` files keep the CLI's `from 'cn'`) | T-0.2, T-0.3 |
| `apps/backend` (`backend`) | NestJS 12 API, an ESM app ([ADR 0002](adr/0002-backend-module-system.md)); code in `src/`, one folder per feature module (`health/`). `main.ts` only bootstraps; `app.setup.ts` holds the HTTP setup shared with tests (global prefix `/api`, shutdown hooks); `config/env.ts` validates the environment with Zod at startup and serves it through a global, typed `ConfigService`. Planned: Better Auth, tRPC, uploads | T-2.2 |
| `packages/trpc` (`@repo/trpc`) | Shared Zod schemas and the generated `AppRouter` type | planned, T-6.3 |
| `packages/typescript-config` (`@repo/typescript-config`) | tsconfig presets: `base.json` (strict, NodeNext), `nextjs.json`, `nestjs.json` (base + decorator options) | T-0.2, T-2.2 |
| `scripts` (`@repo/scripts`) | Repository tooling with Vitest tests: CI guards (`ci/guards.mjs`), the `prepare` script, the Claude Code guard hook (`hooks/guard.mjs`) | T-0.4 |
| `packages/eslint-config` (`@repo/eslint-config`) | Flat config factories: `base` (typed `typescript-eslint`, turbo env rule, Prettier), `next` (adds `eslint-config-next`) | T-0.2 |

## Key flows
<!-- Add sequence diagrams as features land: auth, create post, like (optimistic), stories, Motion job. -->

## CI (GitHub Actions)

| Workflow / job | Runs on | What it does |
|---|---|---|
| `ci.yml` → `checks` | PRs, pushes to `main` | Composite `.github/actions/setup` (Node from `.nvmrc`, pnpm from `packageManager` with a store cache, `pnpm install --frozen-lockfile`), `pnpm format:check`, then one `turbo run lint check-types test build` with `.turbo/cache` kept in `actions/cache` |
| `ci.yml` → `guards` | PRs | `node scripts/ci/guards.mjs` (Node built-ins only, no install): acceptance holdout, merged migrations, env files, `minimumReleaseAgeExclude` |
| `pr-title.yml` → `pr-title` | PR opened, edited, synchronized | commitlint on the PR title |

All three are required checks in the `main` ruleset. Actions are pinned to commit SHAs; Dependabot (`.github/dependabot.yml`) updates npm packages and actions weekly with a 3-day cooldown. Workflows get read-only `contents` permission.

## Environments
| Env | Web | API | DB | Media |
|---|---|---|---|---|
| local | localhost:3000 | localhost:4000 | Docker Postgres | `./uploads` |

## Decisions
See `docs/adr/`.
