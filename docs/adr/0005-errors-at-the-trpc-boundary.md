# 0005 — Errors at the tRPC boundary

- Status: accepted
- Date: 2026-12-21
- Ticket: T-6.3

## Context

Client-facing errors must carry the right code (`CLAUDE.md → Conventions`): Nest `HttpException` for HTTP routes, `TRPCError` for tRPC procedures. tRPC only knows its own `TRPCError`. Anything else thrown inside a procedure, including a Nest `NotFoundException`, becomes `INTERNAL_SERVER_ERROR`: the client gets 500 with the generic message (T-6.2's error formatter) instead of 404, and `TrpcErrorLogger` logs a server failure that is not one (T-6.2 review, finding 3).

This will happen. Services are shared between transports: the upload controller (T-6.4) and the posts router both reach storage and posts code, and later features (profiles, follows, Motion) have both REST and tRPC entry points. The course throws bare `Error` or `NotFoundException` from services that tRPC calls.

Every feature router from T-6.3 on is affected, so the rule must be set before the first one.

## Options

### A. A global `nestjs-trpc` middleware maps `HttpException` to `TRPCError`

`TRPCModule.forRoot({ globalMiddlewares })` wraps every procedure. The middleware awaits `next()`; when the result is an error whose cause is a 4xx `HttpException`, it throws a `TRPCError` with the matching code (404 → `NOT_FOUND`, 409 → `CONFLICT`, …) and the exception's message. 5xx and unknown errors pass through and stay a 500 with the generic message.

- Pros: services stay transport-neutral and can be shared with controllers; one place, one test; a mistake (a Nest exception in a tRPC path) gives the right answer instead of a 500.
- Cons: two error vocabularies in the codebase; a small piece of glue we maintain; relies on `globalMiddlewares`, an adapter feature.
- Cost: none.

### B. Rule only: procedures and the services they call throw `TRPCError`

- Pros: no glue; one vocabulary per path.
- Cons: services become tied to tRPC, so a service shared with a controller needs a second translation the other way (`TRPCError` means nothing to Nest's exception filter: it becomes a 500 there); a forgotten Nest exception still silently becomes a 500. Nothing enforces the rule.
- Cost: none.

### C. Domain errors (`PostNotFoundError`, …) mapped at each transport

- Pros: cleanest layering; services know no transport at all.
- Cons: an error class and two mappings (Nest filter, tRPC middleware) per case; more than this app needs now.
- Cost: none.

## Decision

Option A. Services may throw a Nest `HttpException` (the convention `CLAUDE.md` already names) or a `TRPCError`; the global middleware makes the first one correct on tRPC too. Routers that check something themselves (for example "no user") throw `TRPCError` directly.

## Consequences

- `apps/backend/src/trpc/http-exception.middleware.ts`, registered in `TrpcModule`; its status-to-code table has unit tests and an HTTP test with a test router.
- Only 4xx messages reach the client. A 5xx `HttpException` keeps the generic message, so services must not put internals into 4xx messages either: they are written for the user.
- Our code loads the ESM build of `@trpc/server`, `nestjs-trpc` the CommonJS build: two `TRPCError` classes. Never test a tRPC error with `instanceof TRPCError` in code that tRPC errors reach; check `name === 'TRPCError'` (as tRPC does) or the `code`.
- The middleware cannot see errors thrown while the context is built (`AppContext.create`); those throw `TRPCError` themselves, as the origin check already does.
- Revisit if the number of shared error cases grows (Option C), or if the adapter is replaced (ADR 0004 fallback: the same logic becomes a plain tRPC middleware).
