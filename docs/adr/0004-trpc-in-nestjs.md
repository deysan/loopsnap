# 0004 — tRPC in NestJS through `nestjs-trpc` 2.x

- Status: accepted
- Date: 2026-12-21
- Ticket: T-6.2

## Context

From Epic 6 on, the web app talks to the backend through tRPC: procedures with Zod input and output schemas, and a client that imports only the router's **type**. The backend is NestJS 12, an ESM app ([ADR 0002](0002-backend-module-system.md)), and its features are Nest modules with dependency injection. tRPC itself has no Nest integration, so something must (1) mount tRPC's HTTP handler under `/api/trpc`, (2) let procedures use Nest providers, and (3) produce the `AppRouter` type the web app imports.

The course uses `nestjs-trpc-v2` (errata 027) because the original package was broken at recording time. Today (checked 2026-12-21) the situation is reversed: `nestjs-trpc` 2.14.1 (2026-11-12, MIT, one main maintainer) supports Nest 9–12 and tRPC 11, while `nestjs-trpc-v2` stops at Nest 11 with no release since 2026-01.

`nestjs-trpc` 2.x no longer generates types while the server starts (the course's `autoSchemaFile`). A prebuilt Rust CLI in the package (`nestjs-trpc generate` / `watch`) reads the TypeScript source statically and writes a `server.ts` router with the same Zod schemas and placeholder resolvers; the client takes `AppRouter` from it. A spike on this branch confirmed: install works on Node 26 / pnpm 12, the CommonJS build loads from our ESM app, generation runs without a server or database.

The choice is hard to undo: every feature router (posts, users, comments, stories, Motion) will use the adapter's decorators.

## Options

### A. `nestjs-trpc` 2.x (decorators `@Router`, `@Query`, `@Mutation`, generated `AppRouter`)

- Pros: the roadmap's and `docs/stack.md`'s choice; routers are Nest providers, so services are injected like anywhere else; middlewares and context are injectable classes; generation is a separate, explicit step we can check in CI; Express driver mounts the official tRPC Express adapter, so wire format and client are plain tRPC 11.
- Cons: a small community package with one main maintainer (bus factor); the type file is generated, so it can drift (mitigated by a CI drift check); the generator parses source statically, so schemas must be written in forms it understands (inline or imported Zod values); peer `rxjs` pinned to exactly 7.8.1 (we run 7.8.2, warning only); ships native binaries per platform (macOS, Linux glibc, Windows x64; not Alpine/musl).
- Cost: none.

### B. tRPC mounted directly on the Nest HTTP adapter (no adapter library)

- Pros: no third-party layer; `AppRouter` is the real router type, so nothing is generated and nothing can drift; full tRPC docs apply as written.
- Cons: routers are plain tRPC objects outside Nest's DI, so services must be passed in by hand (a factory that receives providers from the Nest container) and Nest-style middlewares, guards and lifecycle do not apply; we write and maintain the mounting and context glue ourselves.
- Cost: none.

### C. oRPC (`@orpc/nest`)

- Pros: maintained, first-class Nest integration, contract-first, OpenAPI output for free (useful if a public API or mobile client appears).
- Cons: not tRPC, so the course's client code and concepts (lessons 035–036, TanStack integration) translate less directly; a different client library to learn; switching later touches every procedure and call site.
- Cost: none.

## Decision

Option A, `nestjs-trpc` 2.14.1. It keeps the course's architecture (routers as Nest providers), is maintained and supports Nest 12, and its generated type is made safe by committing it and failing CI when regenerating changes it.

## Consequences

- `apps/backend/src/trpc/` owns `TRPCModule.forRoot()` (base path `/api/trpc`) and the typed `AppContext`; feature routers live in their feature folders as `*.router.ts` (the generator's default pattern).
- `pnpm --filter backend trpc:generate` writes `packages/trpc/src/server/server.ts`; `pnpm dev` regenerates it on change (`trpc:watch`); CI regenerates and fails on a diff. The generated file is never edited by hand and is excluded from ESLint and Prettier.
- The global Better Auth `AuthGuard` does not cover `/api/trpc` (the adapter mounts tRPC as Express middleware, not as a Nest controller). Procedures get authentication from a tRPC middleware (T-7.2).
- **Fallback** if `nestjs-trpc` stops being maintained or blocks an upgrade: Option B. Routers become plain tRPC routers built in a Nest provider from injected services; `AppRouter` is then exported directly and the generator goes away. The wire format and the web client stay the same, so only backend router files change. Option C if we also need OpenAPI.
- Revisit when Nest 13 or tRPC 12 ships, or if the package has no release for six months.
