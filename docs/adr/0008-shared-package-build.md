# 0008 — The shared package is compiled to ESM with `tsc`

- Status: accepted
- Date: 2026-12-23
- Ticket: T-9.2

## Context

`@repo/trpc` holds the Zod schemas both apps run and the generated `AppRouter` type. Until now it exported TypeScript source. That works in the repo only because pnpm links the package by its real path and Node 26 strips types there. Node refuses to strip types under `node_modules`, which is where a deployed copy of the package lives, so the backend could not be packaged for Epic 13. Source exports also forced files inside the package to import each other by package name.

The course compiles the package to CommonJS because NestJS 11 needed it. Our backend and web app are both ESM ([ADR 0002](0002-backend-module-system.md)).

## Options

### A. Compiled ESM (`tsc`)

- Pros: one output that Node, Next.js and Vitest all load natively; no new tool; ordinary relative imports; Turbo caches the build; a deployed copy needs only `dist`.
- Cons: `dist` must exist before a consumer is type-checked, tested or started; development needs a watcher.
- Cost: none.

### B. Compiled CommonJS (the course)

- Pros: matches the lesson; also serves CommonJS consumers.
- Cons: we have none; needs its own compiler settings, because `verbatimModuleSyntax` forbids ESM syntax in CommonJS output; Zod could be loaded twice, once per format; worse tree shaking in the web app.
- Cost: none.

### C. Source exports, bundled into the backend (Rspack or similar)

- Pros: no `dist` for the package; one backend file to ship.
- Cons: a second build tool, with exceptions for native packages (sharp); tests and development would still run the source while production runs a bundle.
- Cost: none.

## Decision

Option A. It is the smallest change that makes the backend deployable, and every consumer already speaks ESM.

## Consequences

- `exports` point at `dist`: `types` for the compiler, `default` for the runtime. The root entry has `types` only, so importing the placeholder router as a value fails instead of running.
- Turbo builds the package before `dev`, `build`, `lint`, `check-types` and `test` of the apps (`^build`). Playwright builds it when it starts the backend itself, and leaves a running one alone, because a build restarts it.
- A command that bypasses Turbo (`pnpm --filter backend test`) uses the last build. After changing a schema, run it through Turbo (`pnpm turbo run test --filter=backend`) or keep `pnpm dev` running.
- `pnpm dev` runs `tsc --watch` for the package. Nest's watcher reacts only to changed types, so the backend process also watches the package's `dist` (`node --watch-path`).
- `trpc:generate` reads source and needs no build, so CI can keep running it first.
- `dist` is not cleaned between builds: a deleted schema file can stay importable locally until `dist` is removed. CI starts without it.
- `injectWorkspacePackages` and a hoisted `node_modules`, which the course sets here, are not needed. How to package the backend is decided with the deploy (Epic 13).
- Revisit if a CommonJS consumer appears.
