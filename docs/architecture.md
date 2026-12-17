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
| `apps/backend` | NestJS 12 API: Better Auth, tRPC, uploads | planned, T-2.2 |
| `packages/trpc` (`@repo/trpc`) | Shared Zod schemas and the generated `AppRouter` type | planned, T-6.3 |
| `packages/typescript-config` (`@repo/typescript-config`) | tsconfig presets: `base.json` (strict, NodeNext), `nextjs.json` | T-0.2 |
| `packages/eslint-config` (`@repo/eslint-config`) | Flat config factories: `base` (typed `typescript-eslint`, turbo env rule, Prettier), `next` (adds `eslint-config-next`) | T-0.2 |

## Key flows
<!-- Add sequence diagrams as features land: auth, create post, like (optimistic), stories, Motion job. -->

## Environments
| Env | Web | API | DB | Media |
|---|---|---|---|---|
| local | localhost:3000 | localhost:3001 | Docker Postgres | `./uploads` |

## Decisions
See `docs/adr/`.
