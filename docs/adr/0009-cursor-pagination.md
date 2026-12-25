# 0009 — Lists are paged by cursor

- Status: accepted
- Date: 2026-12-25
- Ticket: T-12.3

## Context

Every list was read whole or cut at 50 rows. New rows arrive on top while somebody scrolls down, and rows are deleted. Six lists need the same solution: the feed, a profile's posts, saved posts, comments, followers and followed users.

## Options

### A. `limit` and `offset`

- Pros: simple; can jump to page 7.
- Cons: the position is counted from the top, so one new post repeats the last entry of the page before, and a deleted one makes the next page skip an entry. PostgreSQL reads and drops all rows before the page.

### B. A cursor of time and id ("keyset")

- Pros: the page starts after a row, not after a number, so nothing repeats or is skipped. With an index in that order each page costs the same, however deep it is.
- Cons: no jump to a page and no total; the time needs its full precision.

### C. A cursor of the id only

- Pros: shorter, because our post ids are UUIDv7 and sort roughly by time.
- Cons: roughly is not exactly, demo data and follows have other ids, and saved posts are sorted by the time of the save.

## Decision

B. The cursor is `<created_at>_<id>`. PostgreSQL writes its time as text with microseconds: a JavaScript date keeps only milliseconds, and the next page would skip the rows of the same millisecond. The code is in `apps/backend/src/database/keyset.ts`, the schemas in `packages/trpc/src/schemas/page.ts`.

## Consequences

- Every list answers `{ items, nextCursor }`, and a new list should do the same.
- Numbers such as "61 comments" come from the server, never from the length of a loaded list.
- A list needs an index on its filter, the time and the id. The older index of a profile's posts has no id; PostgreSQL then sorts the few rows of the same time, which is as fast.
- The browser reads all loaded pages again after a change. That is a request per page, one after another; see T-15.3.

Measured with 200,000 posts, 150,000 rows down: 14.7 ms with an offset, 0.04 ms with a cursor.
