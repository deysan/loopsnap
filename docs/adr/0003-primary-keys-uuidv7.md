# 0003 — UUIDv7 primary keys for our own tables

- Status: accepted
- Date: 2026-12-21
- Ticket: T-6.1

## Context

`post` is the first table we design ourselves (the auth tables use the text ids Better Auth generates). Every later table (`like`, `comment`, `saved_post`, `story`, `follow`, Motion jobs) references posts or follows the same pattern, so the id type is hard to change once Epic 6 ships. Post ids will appear in URLs (post modal, profile pages, share links). The course uses `serial`. We run PostgreSQL 18 locally and in tests (`docker-compose.yml`, `test/setup/postgres.ts`); production hosting is decided in T-13.0.

## Options

### A. `serial` (course) or `integer generated always as identity`

- Pros: 4 bytes, fastest joins and index, readable ids, rows ordered by id.
- Cons: ids in URLs are guessable and enumerable (`/posts/1`, `/posts/2` …), which makes scraping trivial and reveals how many posts exist; ids are known only after the insert.
- Cost: none.

### B. UUID v4 (`gen_random_uuid()` or `crypto.randomUUID()`)

- Pros: not guessable; works on any PostgreSQL 13+; can be generated in the app.
- Cons: 16 bytes; random values land all over the B-tree, so inserts touch random index pages (more page splits and cache misses as the table grows); no natural order.
- Cost: none.

### C. UUID v7 (`uuidv7()`, built into PostgreSQL 18)

- Pros: not guessable or enumerable (74 random bits); the first 48 bits are a millisecond timestamp, so new ids append to the end of the index like a counter; ids sort roughly by creation time, a usable tiebreaker for keyset pagination.
- Cons: 16 bytes; the id reveals the creation time to the millisecond (posts show their time anyway); needs PostgreSQL 18 everywhere, or generating ids in the app (Node has no built-in v7 generator yet).
- Cost: none, but it pins the production database to PostgreSQL 18+ (Amazon RDS supports 18).

## Decision

C. UUIDv7 as the database default (`uuid('id').primaryKey().default(sql\`uuidv7()\`)`) for every table we own. It keeps ids out of reach of enumeration with almost the index behaviour of a counter, and it costs nothing on the PostgreSQL version we already run.

## Consequences

- The production database (T-13.0, T-13.x) must be PostgreSQL 18 or newer. If that ever fails, switch the default to `gen_random_uuid()` in a new migration: the column type stays `uuid`, existing ids stay valid.
- API ids are strings. The web app's placeholder `Post.id: number` (`apps/web/src/lib/dashboard/types.ts`) becomes a string when T-6.3 brings the shared schemas; Zod validates them with `z.uuid()`.
- Ordering still uses `created_at` (the real business time), with `id` as tiebreaker.
- Better Auth tables keep their own text ids.
