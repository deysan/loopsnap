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

| Package | Purpose |
|---|---|
| `apps/web` | Next.js 16 App Router UI |
| `apps/backend` | NestJS 12 API: Better Auth, tRPC, uploads |
| `packages/trpc` | Shared Zod schemas and the generated `AppRouter` type |
| `packages/typescript-config` | Shared tsconfig |
| `packages/eslint-config` | Shared ESLint config |

## Key flows
<!-- Add sequence diagrams as features land: auth, create post, like (optimistic), stories, Motion job. -->

## Environments
| Env | Web | API | DB | Media |
|---|---|---|---|---|
| local | localhost:3000 | localhost:3001 | Docker Postgres | `./uploads` |

## Decisions
See `docs/adr/`.
