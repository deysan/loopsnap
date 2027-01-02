# 0012 — Job queue for Motion

- Status: accepted (the human chose on 2026-12-30)
- Date: 2026-12-30
- Ticket: T-B.4

## Context
A loop takes from a few seconds to a minute, so it cannot be made inside a request. A separate worker process makes it, and something has to hand it the work, notice when it dies and try again.

What matters here is money. A request to fal is paid, and a queue delivers a job **at least once**: after a crash it hands the same job out again. No queue can know whether the request had already been sent. Our load is small: the budget of $1 a day pays for about 3 loops of the default model, and the ffmpeg styles are limited per user.

## Options
### A. pg-boss on our PostgreSQL
- Pros: the loop and its job are saved in one transaction, so neither exists without the other; nothing new to run, secure, back up or monitor; retries with backoff, heartbeats and dead letters are built in.
- Cons: its load is on the main database; it brings tables of its own; we have to carry its schema upgrades.
- Cost: none.

### B. BullMQ with Redis
- Pros: the best-known queue for Node.js; made for many jobs per second; dashboards exist.
- Cons: one more service. The loop and its job live in two stores, so a crash between the two writes loses a job, unless we add an outbox table, which is half a queue in PostgreSQL.
- Cost: one more running service, every month.

### C. Amazon SQS
- Pros: nothing to operate; dead letters are built in.
- Cons: the same gap between two stores as B; needs an AWS account or an emulator for development and tests, and there is no AWS in this project before Epic 13.
- Cost: next to nothing at our load.

## Decision
A, pg-boss (12.43.0), because of the shared transaction and because there is no second service.

**The queue only wakes the worker up. The row in `animation` decides what may happen.** The worker marks the row as `processing` in one conditional update before it sends the request. After that, a row without a job id of the provider means that nobody knows whether the request was taken, and a paid one is never sent again.

**Its tables** are in the schema `pgboss`, and they are created and upgraded by our own Drizzle migrations:

- The first one is a custom migration (`drizzle-kit generate --custom`) with the SQL of `getConstructionPlans('pgboss')`. An upgrade that changes the schema is one more custom migration, with the SQL of `getMigrationPlans('pgboss', <old version>)`.
- Two things are taken out of that SQL, because Drizzle runs all migrations in one transaction: the outer `BEGIN;` and `COMMIT;`, and the word `CONCURRENTLY`. So the indexes are built under a lock, which is short, because these tables stay small.
- The app never changes the schema itself: `migrate: false`, `createSchema: false`.
- A test compares the migrated schema with the installed package (`schemaVersion()`, `detectSchemaDrift()`). A new version of pg-boss without its migration fails there, not in production.
- `src/database/schema.ts` does not mention these tables, so `db:generate` does not see them.

Tried on PostgreSQL 18.7 for this ADR: a fresh install, and an upgrade from schema 40 (12.30.0) to 49, each in one Drizzle transaction. No drift afterwards. With `CONCURRENTLY` the upgrade fails.

We did not take these ways:

- **pg-boss migrates when the app starts** (its default). Then the app's database user needs the right to change the schema, two processes start at the same time, and the change is in no PR.
- **Its command line tool as a second step of `db:migrate`**. Every place that migrates (CI, the integration tests, the e2e stack, later the deploy) would need both steps.

## Consequences
- The queues are created by the migration, so that the API can add a job before a worker has ever run. Each job carries its own options (retries, heartbeat, expiry), and the worker writes the same ones to the queues when it starts. A new queue needs a migration.
- Adding a job uses only the connection of the caller's transaction. pg-boss looks up the queue on its own connection, so each call gets a pg-boss of its own on that transaction. With a shared one, many new loops right after a start would hold all connections of the pool and wait for one more.
- The queue is also what repeats the cleaning up. A run for a loop that has failed or was canceled cancels its job at the provider and deletes its files, and when that does not work, the run fails and the queue calls again. A second cancel does no harm. This does not work when another worker has already completed the job of the queue. So a job whose loop ended during the request is canceled with up to 5 tries in the same run (T-B.6).
- A worker that stops waits up to 110 seconds: 60 for a request on its way, 40 to cancel its job when the loop has ended meanwhile, and 10 in reserve. The host must give it 120, the most that Fargate allows (T-B.10). Until T-B.12 it was 75, without the time that fal needs to answer a cancel: in the measured worst case the worker was killed after 120 seconds with one of 5 cancels sent. Now it takes 99 and sends all of them.
- One command, `db:migrate`, still prepares the whole database, also in the tests.
- An update of pg-boss can need a migration by hand. The test says so.
- pg-boss stores what a failed job threw, with every property of the error. A failed Drizzle query carries its parameters, and with them the user's prompt. So only errors without private data may leave a job handler.
- Every process with a queue asks the database again and again. At our size this does not matter; watch it in T-B.10.
- Look again with many more jobs per second, or when something else needs Redis, too.
