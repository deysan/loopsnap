# 0002 — The backend is an ESM app

- Status: accepted
- Date: 2026-12-18
- Ticket: T-2.2

## Context

The course builds the NestJS backend as a CommonJS app because NestJS 11 shipped CommonJS, and later (lesson 047) compiles the shared package to CommonJS for the same reason. NestJS 12 (2026-08) ships its packages as ESM and offers a `ts-esm` application template (`"type": "module"`, `module: nodenext`, Vitest). The choice is hard to undo: it decides import syntax in every backend file, how tests are transformed, how the shared `@repo/trpc` package is built (T-9.2) and which libraries load without workarounds.

What the next epics need (versions checked 2026-12-18):

| Library                                               | Package format                                    | Ticket |
| ----------------------------------------------------- | ------------------------------------------------- | ------ |
| `@nestjs/*` 12.7                                      | ESM                                               | T-2.2  |
| `better-auth` 1.7, `@thallesp/nestjs-better-auth` 2.8 | ESM only (`"type": "module"`)                     | T-3.1  |
| `drizzle-orm` 0.45                                    | dual (ESM and CJS exports)                        | T-2.3  |
| `nestjs-trpc` 2.14                                    | CommonJS build, `import` and `require` conditions | T-6.2  |
| `zod` 4.6                                             | ESM with CJS export                               | T-2.2  |

The repo is ESM already: `@repo/typescript-config/base.json` uses `NodeNext` with `verbatimModuleSyntax`, `apps/web`, `@repo/eslint-config` and `scripts` are `"type": "module"`. Node is 26 (`.nvmrc`).

## Options

### A. ESM app (`"type": "module"`)

- Pros: the format Nest 12 itself ships and its CLI template generates, so docs and examples match; imports Better Auth natively; can import CommonJS packages (`nestjs-trpc`) through Node's CJS interop; extends our existing base tsconfig with only the decorator options added; top-level `await` in `main.ts`; one module system across the repo, so the shared package in T-9.2 can be plain ESM.
- Cons: relative imports need a `.js` suffix; `__dirname` becomes `import.meta.dirname`; some older Nest ecosystem packages or answers online still assume CommonJS; decorator metadata in tests depends on the Vite 8 transformer (fallback: `unplugin-swc`).
- Cost: none.

### B. CommonJS app (as in the course)

- Pros: matches the course and most older Nest examples; no `.js` suffixes.
- Cons: Better Auth and its Nest adapter are ESM only, so they load only through Node's `require(esm)` (works on Node 26, but breaks if any of them uses top-level `await`, and the Nest CLI and test transformer must cooperate); needs a separate tsconfig preset that turns `verbatimModuleSyntax` off (T-0.2 follow-up); keeps the CommonJS-only shared package from lesson 047; goes against Nest 12's default.
- Cost: none.

## Decision

Option A: the backend is an ESM app. It is Nest 12's own default, matches the rest of the repo and loads the auth libraries without interop tricks. CommonJS libraries (such as `nestjs-trpc`) are imported from ESM, which Node supports.

## Consequences

- `apps/backend/package.json` has `"type": "module"`; relative imports end in `.js`.
- A new preset `@repo/typescript-config/nestjs.json` extends `base.json` and adds only `experimentalDecorators` and `emitDecoratorMetadata` (`strict` stays fully on; we validate with Zod, not class-based DTOs, so `strictPropertyInitialization` need not be relaxed). `verbatimModuleSyntax` stays on: classes used for dependency injection must be imported as values (TypeScript reports a type-only import in a decorated signature as an error).
- T-9.2 decides how `@repo/trpc` is built with ESM consumers on both sides; the lesson 047 reason for CommonJS no longer applies.
- Watch in T-6.2: `nestjs-trpc` loaded from ESM (and its exact peer `rxjs` 7.8.1). If its CommonJS build fails there, the ADR for T-6.2 already lists a fallback adapter.
- Revisit if a required library turns out to work only from CommonJS.
