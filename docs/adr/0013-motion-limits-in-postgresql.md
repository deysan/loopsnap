# 0013 — Limits and budget of Motion in PostgreSQL

- Status: accepted
- Date: 2026-12-31
- Ticket: T-B.6

## Context
A user has 3 loops a day and one at a time, and the whole app has a budget of $1 a day. Both must hold when many requests arrive at the same moment, because a loop that slips through costs real money. "Count, then insert" alone does not hold: two requests can both count before either has stored its loop.

Every loop is already a row in `animation` with its status, its reserved price and its bill (T-B.2). The budget allows about 3 paid loops a day, so speed does not matter here; being right does.

## Options
### A. Count the rows, under locks
In one transaction: lock the row of the user, count their loops of today. For a style that costs money, also take one lock for the whole app (`pg_advisory_xact_lock`), add up the prices of today, and store the loop with its highest price.
- Pros: one source of truth. A failed loop, a bill or a cancel changes the sum by itself. A new day needs no job.
- Cons: paid loops start one after the other in the whole app. The locks are a rule that code must follow; the database cannot check it.
- Cost: none.

### B. Counters in their own table
One row per user and day, one per day for the app, raised with `update … where used + price <= limit`.
- Pros: no explicit lock; reads one row instead of a sum.
- Cons: a second truth. Each failure, bill and cancel, in the API and in the worker, must also correct the counter, and one forgotten place makes it wrong for good.
- Cost: none.

### C. Counters in Redis
- Pros: the usual way for rate limits; fast.
- Cons: the problem of B, plus a second store that is not in our transaction, and one more service (we decided against one in [ADR 0012](0012-job-queue.md)).
- Cost: one more running service, every month.

### D. Serializable transactions
- Pros: the same queries as A without locks; PostgreSQL finds the conflict.
- Cons: it finds it by failing requests, so each one needs a retry, also for conflicts that are none.
- Cost: none.

## Decision
A. The rows already hold the truth, and at our load waiting for a lock costs nothing.

- The order of the locks is always: the user, the uploaded photo, the budget. The lock for the budget is taken last, and only for styles that cost money, so "Slow zoom" and "Parallax" never wait for it.
- The sum is read in a statement of its own after the lock. Under `read committed`, only that one sees the loop of the request before.
- The unique index for one open loop per user stays as a second guard.

## Consequences
- Whoever stores a loop must go through `AnimationsService.request`. `create(tx, …)` alone checks no limit.
- The rows of a day must stay: deleting one also deletes its price from the budget. Files can go, rows cannot.
- A transaction that holds a lock must not call another service. The safety check of T-B.8 has to run outside it.
- Look again when paid loops start many times per second, or when an account can be deleted.
