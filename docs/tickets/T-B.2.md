# T-B.2 — Data model and contracts

Status: shipped
Lane: full
Branch: feat/T-B.2-data-model-and-contracts
PR: [#143](https://github.com/deysan/loopsnap/pull/143)
Learning note: docs/learning/T-B.2-data-model-and-contracts.md

## Roadmap entry
- `animation` table: id, user, source image key, preset, prompt, provider, provider job id, status (`queued`, `processing`, `succeeded`, `failed`, `canceled`), error, MP4 key, GIF key, poster key, cost, timings. `post.media_type` (`image` | `animation`) and a link to the animation.
- Zod schemas and types in `@repo/trpc/schemas`. Migrations with indexes on `(user_id, created_at)` and `status`.
- **Follow-up of T-B.1**: store the model as well as the provider (Omni and H3 are both fal), and two costs: the reserved highest price and the bill, which is empty while it is unknown. Store for each user the date of the consent to the fal styles. Store the version of the consent text together with the date.
- **Follow-up of the Epic B scenarios** (`e2e/acceptance/epic-b.md`): the status does not say everything, so also store when the provider started (a canceled loop counts only after that, AB.4), when the loop was ready (the 24 hours start there, AB.31), and when and why it stopped waiting: shared, discarded or expired. A partial unique index allows each user one loop that is being made or waits (AB.15); it cannot look at the clock, so a new loop first closes an expired one. The row and its cost stay when the files are deleted, so the file keys can be empty again. One loop backs at most one post (unique link, AB.11). Index the source image key, because the file cleanup asks for it. Not here: T-B.8 adds the result of the safety check, what it needs to count attempts, and the table of reports (one per user and post), with its own migration.

## Course findings
None: beyond the course.

## Plan
### Goal
The database can hold everything Motion has to remember about a loop (its state, times, files and price), and refuses states that make no sense. The API and the web app get one shared description of a loop. The user sees no change yet.

### Scope / Out of scope
- In: tables `animation` and `motion_consent`; `post.media_type` and `post.animation_id`; one migration; schemas in `@repo/trpc/schemas`; the photo of an open loop is safe from `StoriesCleanup`.
- Out, with the ticket that does it:
  - providers, names of models, and what "Parallax" runs on: T-B.3;
  - the queue, the worker and every change of status: T-B.4;
  - storage keys and addresses for MP4 files: T-B.5;
  - procedures, limits, sharing, discarding, the cleanup of loops, and `postSchema` with its reader: T-B.6. No post can have a loop before that, so a field in today's answer would be dead;
  - the safety check, attempts, reports, and taking a consent back: T-B.8, with its own migration.

### Design

#### Table `animation` (`apps/backend/src/animations/animations.schema.ts`)

| Column | Type | Meaning |
|---|---|---|
| `id` | `primaryId()` | |
| `user_id` | text, not null, FK to `user`, cascade | |
| `source_image` | text, not null | Storage key of the uploaded photo. No foreign key: the row outlives the photo |
| `preset` | text, not null | `subtle_motion`, `slow_zoom`, `parallax`, `water_and_sky`, `custom_prompt` |
| `prompt` | text | Only with `custom_prompt`. Private to the author |
| `provider` | text, not null | No check on the value: T-B.3 owns the list |
| `model` | text | Empty when the provider has no models (ffmpeg) |
| `provider_job_id` | text | Empty until the provider has taken the job |
| `status` | text, not null, default `queued` | `queued`, `processing`, `succeeded`, `failed`, `canceled` |
| `error` | text | Why it failed, for the developer. Never sent to a client |
| `mp4_key`, `gif_key`, `poster_key` | text | Storage keys. Empty before the loop is ready and after its files are deleted |
| `reserved_cost_usd` | `numeric(10, 6)`, not null, no default | Highest price, set aside at the start; 0 for a free style. Goes back to 0 when it is certain that nothing was sent to the provider |
| `billed_cost_usd` | `numeric(10, 6)` | The bill. Empty while it is unknown, for good when the result was lost |
| `created_at` | `createdAt()` | Also decides which day the loop and its price count for |
| `started_at` | timestamptz | When the job was handed to the provider. Written together with `processing` |
| `finished_at` | timestamptz | When the final status was reached. For a `succeeded` loop this is when it was ready, so the 24 hours start here |
| `closed_at`, `closed_reason` | timestamptz, text | When and why a ready loop stopped waiting: `shared`, `discarded`, `expired` |

- `numeric` with `mode: 'number'`: sums are made in SQL and stay exact; a single price fits a JavaScript number.
- What a loop costs is always `coalesce(billed_cost_usd, reserved_cost_usd)`.
- No `updated_at`: every change that matters has its own time.

**Open** means `queued`, `processing`, or `succeeded` with an empty `closed_at`. The condition is written once, as an exported function `isOpenAnimation(table)` in the schema file, and used by the unique index and by `StoriesCleanup`.

Indexes:

| Name | Columns | For |
|---|---|---|
| `animation_user_id_open_unique` | unique `(user_id)` where open | One open loop per user (AB.15) |
| `animation_user_id_created_at_idx` | `(user_id, created_at)` | A user's list and daily limit; the cascade |
| `animation_created_at_idx` | `(created_at)` | The global budget of a day |
| `animation_status_idx` | `(status)` | The worker's search for unfinished jobs |
| `animation_source_image_idx` | `(source_image)` | File cleanup |

Checks:

| Name | Rule |
|---|---|
| `animation_preset_known`, `animation_status_known`, `animation_closed_reason_known` | The value is in the list |
| `animation_prompt_matches_preset` | There is a prompt exactly when the preset is `custom_prompt`, and it is not blank (same character class as `post_caption_not_blank`) |
| `animation_error_matches_status` | There is an error exactly when the status is `failed` |
| `animation_started` | `processing` and `succeeded` need `started_at` |
| `animation_finished_matches_status` | There is a `finished_at` exactly when the status is `succeeded`, `failed` or `canceled` |
| `animation_closed_complete` | `closed_at` and `closed_reason` are both set or both empty, and set only when `succeeded` |
| `animation_files_together` | All three keys or none |
| `animation_files_match_status` | Not `succeeded`: no files. Waiting or shared: files. Discarded or expired: either |
| `animation_costs_not_negative` | Both prices are 0 or more, and not `NaN`, which PostgreSQL stores in `numeric` and takes for the greatest number: one would spoil the sum of a day |

A check passes when its result is `NULL`. So write the rules with `is null` and `case`, not with comparisons that an empty column turns into `NULL`. For example, `closed_reason in ('discarded', 'expired')` alone lets a waiting loop without files through.

Lists are `text` plus a check, not `pgEnum`: a value can be added and removed in an ordinary migration.

#### Table `motion_consent` (same file)
`user_id` (FK to `user`, cascade), `version` (integer, above 0), `agreed_at` (timestamptz, default now). Primary key `(user_id, version)`, named `motion_consent_pk`. One row per version keeps the first date when a consent is sent twice, and gives a new version its own date (AB.34). A table and not columns of `user`: that table belongs to Better Auth, and the old consent would be overwritten.

#### Table `post`
- `media_type`: text, not null, default `image`; `image` or `animation` (`post_media_type_known`).
- `animation_id`: uuid, FK to `animation` without a cascade, unique (`post_animation_id_unique`), so one loop backs at most one post (AB.11).
- `post_animation_matches_media_type`: there is an `animation_id` exactly when the type is `animation`.
- `post.image` keeps its meaning for an animated post: the key of the photo that the author uploaded. The still picture of the loop is `animation.poster_key`. So the upload rules and `isUsed` stay right for every post.
- A loop that a post uses cannot be deleted. Deleting the user deletes both; tried on PostgreSQL 18.7, it works in this order of cascades.
- Drizzle relations: `post.animation`, `animation.user`, `animation.post`, `user.animations`. All in `posts.schema.ts`: Drizzle's types want one declaration per table, and that file can import the other schema without a cycle.

#### Migration
`0010_animations`, made with `pnpm --filter backend db:generate --name animations`. It only adds. Existing posts become `image` through the default.

**Trap**: CI runs `db:generate` before it builds `@repo/trpc`, so a schema file must not import a *value* from that package. Use `import type` only. The lists stand in both places: in the backend `as const satisfies readonly AnimationStatus[]` refuses a wrong value, and a unit test compares them with the shared lists, which also finds a missing one.

#### Contracts (`packages/trpc/src/schemas/animation.schema.ts`, exported from `index.ts`)
- `ANIMATION_PRESETS`, `ANIMATION_STATUSES`, `ANIMATION_CLOSED_REASONS`, `POST_MEDIA_TYPES` (the last one in `post.schema.ts`), each with a schema and a type.
- `ANIMATION_PROMPT_MAX_LENGTH = 200`; `animationPromptSchema` uses `requiredText`.
- `createAnimationInput`: a union by `preset`. `custom_prompt` needs `{ image, prompt }`; the other four take `{ image }` and refuse a prompt, so that a text is never ignored in silence. Unknown keys, such as a foreign `userId`, are dropped, as elsewhere.
- `animationIdInput` `{ id }` for `get` and `cancel`; `listAnimationsInput` `{ cursor? }`, optional, as `savedPostsInput`.
- `animationSchema`, what the author sees: `id`, `status`, `preset`, `prompt` (or null), `image` (address of the photo), `files` (`{ video, gif, poster }` addresses, or null), `closedReason` (or null), `createdAt`, `expiresAt` (only while the loop waits, otherwise null). `animationPageSchema` for the list.
- Never in the contract: error text, provider, model, job id, costs, user id.
- `MOTION_CONSENT = { version: 1, companies: ['fal', 'Google'] }`: the version and the companies stand together, because a change of the companies needs a new version. `motionConsentInput` is `{ version, isAdult: true }`; without the confirmation it is invalid. Whether the version is the current one is checked by the service in T-B.6.

#### The photo of an open loop
`isUsed` in `stories/stories.cleanup.ts` also counts open animations with this `source_image`. A closed, failed or canceled loop does not keep the photo (AB.31).

#### API, UI, config
No procedures, no UI, no env variables. `server.ts` does not change.

#### Rules for the next tickets (they go to `docs/architecture.md`)
- T-B.4: write `processing` and `started_at` in one update, before the request is sent. From then on a canceled loop counts for the user.
- T-B.6, create: in one transaction call `requireOwnUpload`, close an expired loop (`succeeded`, not closed, `finished_at` 24 hours ago or more) as `expired`, then insert with `on conflict (user_id) where <open> do nothing`. No row back means: there is an open loop.
- T-B.6, share: in one transaction call `requireOwnUpload` for the photo of the loop, close the loop as `shared`, only if it belongs to the user, waits and is younger than 24 hours, and insert the post. The database does not check that post and loop have the same user.
- Times come from the app's clock, not from the SQL default, so that a fake clock can test midnight and the 24 hours.

No ADR: all of this stays in one feature, and a later migration can change it.

### Tasks
- [x] 1. `animation.schema.ts` and `POST_MEDIA_TYPES` in `@repo/trpc/schemas`, exported from `index.ts`, with unit tests.
- [x] 2. `animations.schema.ts` with both tables, relations, indexes and checks; the two columns of `post`; the export in `database/schema.ts`; the fixture in `post.mapper.test.ts`; the unit test that compares the lists.
- [x] 3. Generate `0010_animations` and read the SQL. Integration tests of `animation` and `motion_consent` in `test/animations.schema.int.test.ts`, those of the new `post` columns in `test/posts.schema.int.test.ts`.
- [x] 4. `StoriesCleanup` keeps the photo of an open loop, with integration tests.
- [x] 5. `docs/architecture.md`: a section "Motion (Epic B)" with a state diagram, the meaning of the times and costs, and the rules for the next tickets; add loops to the paragraph about `isUsed`.

### Test plan
Unit (`packages/trpc`):
- `createAnimationInput`: every preset; custom prompt missing, blank, 200 and 201 characters, trimmed, with NUL; a prompt with another preset; an unknown preset; an address or a path as the photo; a foreign `userId` is dropped.
- `animationSchema`: a waiting, a failed and a closed loop; provider, model, costs, error and user id are dropped.
- `motionConsentInput`: without `isAdult`, with `false`, version 0 and 1.5.

Unit (`apps/backend`): the three lists of `animation` and the media types are the same as the shared ones.

Integration (database):
- Every check: one row that it refuses, by the name of the constraint, and the valid rows of each status. For the files: waiting without files, shared without files, and discarded with and without files.
- One open loop: a second insert is refused for `queued`, `processing` and waiting; allowed after `failed`, `canceled` and each reason of closing; another user is not affected. Ten inserts at once with `on conflict do nothing` leave one row.
- Costs: `0.1 + 0.2` is `0.3` in a SQL sum; an empty bill falls back to the reserved price; a price comes back as a number.
- `post`: the default is `image`; type and link must fit; the same loop twice is refused; a loop with a post cannot be deleted; deleting the user removes post, loop and consent and leaves other users alone.
- `motion_consent`: the same version twice keeps the first date; a new version has its own row and date.
- Indexes: the planner uses each index for its query, and the user's list needs no sort (the `plan` helper pattern).

Integration (cleanup): an expired story whose photo a `queued`, `processing` or waiting loop uses keeps file and `upload` row; with a failed, canceled or closed loop they go.

E2e: none new; there is no user flow. The existing scenarios show that ordinary posts work as before. There is no change to a client cache, so no tests for slow or lost answers.

### Acceptance criteria
1. The migration applies to an empty database and to one at `0009` with posts in it. Those posts stay as they were and have the type `image`. `db:generate` afterwards writes nothing, also when `packages/trpc/dist` does not exist.
2. `animation` has every column of the roadmap entry and its follow-ups: model next to provider, reserved price and bill, start, ready time, and when and why the loop stopped waiting.
3. The planner uses indexes on `(user_id, created_at)`, `status`, `created_at` and `source_image`.
4. A user has at most one open loop, also with ten inserts at once (AB.15).
5. A loop backs at most one post (AB.11), and a post has a loop exactly when its type is `animation`.
6. The files of a discarded or expired loop can be emptied while the row and its cost stay (AB.31); those of a waiting or shared loop cannot.
7. The database can tell a loop canceled before the provider started from one canceled after (AB.4), and a known bill from a reserved price (AB.28).
8. The consent is stored per user and version with its date. The same version again does not change the date; a new version has its own (AB.34).
9. The database refuses contradictory states: each check in the table has a test.
10. The shared schemas accept and refuse what the test plan lists: a style that does not exist, no prompt or a prompt over 200 characters (AB.2, AB.13), a consent without "18 or older" (AB.34).
11. The contract of a loop has no error text, provider, model, job id, cost or user id (AB.7).
12. `StoriesCleanup` does not delete a photo that an open loop needs (AB.31).
13. The answers of `posts.*` are the same as before.

No scenario in `epic-b.md` is tagged with T-B.2, and there is no `epic-b.spec.ts` yet. The ids above name the scenarios that need this data; every "Then" line itself is shown by T-B.6 (AB.9, AB.13, AB.15, AB.16, AB.18, AB.34, AB.36), T-B.8 (AB.26 to AB.29), T-B.9 (AB.30) and T-B.7 (all others).

### Risks
- **Migration on existing data**: it changes `post`. A column with a constant default does not rewrite the table; the new constraints read it once under a short lock, which is fine at this size. This makes the ticket high-risk: it needs the second review.
- **Checks that are too strict** would stop a later ticket. They are few and named, and a new migration can drop one.
- **Prompt in an error**: PostgreSQL puts the refused row, prompt included, into the detail of a check error. T-B.4 and T-B.6 must not log that detail.
- **Deleting an account** would also delete the cost of its loops from the budget of that day. The app cannot delete accounts yet; whoever builds it has to decide this.
- **Rollback**: revert the code. The new tables and columns can stay, because the old code does not read them and the default fills `media_type`.

### Deviations from course
None: the course has no Motion.

## For the human
<!-- only for `· you build` tickets: the parts the human writes, their files and tests, and pointers -->

## Verification (round 1)
Run on 2026-12-29 on `e9fa861`; `origin/main` had nothing newer.

### Commands
| Check | Result |
|---|---|
| `pnpm lint` | ✅ 8 of 8 tasks, no warnings |
| `pnpm check-types` | ✅ 6 of 6 tasks |
| `pnpm test` | ✅ `@repo/trpc` 185, backend 568 (unit and integration on PostgreSQL), web 496, scripts 998 |
| `pnpm build` | ✅ 4 of 4 tasks |
| `db:migrate` on an empty database (throwaway project `loopsnap-verify`, port 5434) | ✅ 11 migrations applied; `\d animation` shows all columns, indexes and checks of the plan |
| `0010` on a database at `0009` with three posts | ✅ applied with `psql` in one transaction; the three posts have the same values as before, `media_type` `image` and no loop |
| `db:generate` in a fresh worktree without `packages/trpc/dist` | ✅ "No schema changes, nothing to migrate", no changed file, still no `dist`. The first try stopped because `DATABASE_URL` was not set; with the value that CI sets it passed |
| `ACCEPTANCE_TICKETS=T-B.2 pnpm test:e2e` | ✅ 246 of 246, none skipped. Run as two halves (`--shard=1/2`: 129, `--shard=2/2`: 117) at the same time in two extra worktrees, each with its own servers and empty database |
| `node scripts/ci/guards.mjs` | ✅ 22 changed files, no violations |
| Scan of the diff | ✅ no secrets, env files, transcripts, disabled checks or new `any` |

### Acceptance criteria
| # | Result | Evidence |
|---|---|---|
| 1 | ✅ | The three migration rows above |
| 2 | ✅ | `\d animation` on the migrated database: `provider` and `model`, `reserved_cost_usd` and `billed_cost_usd`, `started_at`, `finished_at`, `closed_at`, `closed_reason`, and all columns of the roadmap entry |
| 3 | ✅ | `animations.schema.int.test.ts` → "animation indexes" (2 tests). The helper turns sequential scans off, so this proves that the indexes fit the queries, not what the planner picks on a small table |
| 4 | ✅ | Same file → "one open loop per user": refused for each open state, allowed after each other state, one of ten inserts at once gets through |
| 5 | ✅ | `posts.schema.int.test.ts` → "has a loop exactly when its type is `animation`", "is the only post with that loop, …" |
| 6 | ✅ | `animations.schema.int.test.ts` → stores "discarded, files deleted" and "expired, files deleted"; `animation_files_match_status` refuses "waiting without files" and "shared without files" |
| 7 | ✅ | Same file → stores `canceled` without and with `started_at`; "are exact in a sum, and use the reserved price while there is no bill" (a bill of 0 counts as 0, an empty one as the reserved price) |
| 8 | ✅ | Same file → "keeps the first date of a version, and gives a new version its own" |
| 9 | ✅ | Same file → every one of the 11 checks of `animation` and the one of `motion_consent` is refused by name; the two of `post` in `posts.schema.int.test.ts` |
| 10 | ✅ | `animation.schema.test.ts` → "createAnimationInput" and "motionConsentInput" |
| 11 | ✅ | Same file → "drops what only developers may see" |
| 12 | ✅ | `stories.cleanup.int.test.ts` → "with a loop made from the photo": kept for 3 open states, deleted for 5 others |
| 13 | ✅ | In `apps/backend/src/posts` only the table definition and a test fixture changed; `postSchema`, readers and routers did not. The existing posts tests and the scenarios of epics 5 to 9 pass |

### Acceptance scenarios
- No scenario in `epic-b.md` names T-B.2 (they name T-B.6 to T-B.9), and there is no `epic-b.spec.ts` yet, so none of this ticket can appear in the output.
- Shipped tickets: ✅ all 221 tests of epics 1 to 12 passed (by epic: 17, 4, 13, 18, 15, 20, 16, 14, 17, 19, 34, 34), and our own 25 e2e tests.
- Without a Playwright test: A2.8, A2.9 and A3.4 are covered by the migration rows above; A2.1 and A3.15 by CI. A2.2 and A2.3 are not due, because `docker-compose.yml` and the `dev` scripts did not change.
- `git diff origin/main...HEAD -- e2e/acceptance` is empty.

### UI smoke test
Not needed: the ticket changes no UI (no file in `apps/web`). No screenshots.

### Clean-up
The throwaway database, both worktrees and their containers are removed; no server is left. The development database was not touched, so it does not have `0010` yet: run `pnpm --filter backend db:migrate` before the next `pnpm dev`.

Verdict: **PASS**

## Review (round 1)

Headless reviewer with Read, Grep and Glob only.

Summary: I read the whole diff, the plan, the verification results and the Epic B scenarios, and looked at the cleanup, the post mapper, the post schema and the shared text schema in full. Checked: - The migration SQL matches the Drizzle schema and the plan, and only adds. Existing posts satisfy both new checks through the default. - I went through each check of `animation` for NULL results. None lets a contradictory state through that the plan wants refused; the costs also refuse NaN. - The condition of the partial unique index is the same function that the `on conflict` test and the cleanup use. - Cleanup: the open-loop count runs after the lock on the `upload` row, so it is safe together with `requireOwnUpload`, which the documented rule for T-B.6 requires. All 3 open and 5 closed states have a test. - `toPost` lists its fields, so the new columns of `post` do not reach the API. - The contracts leave out error, provider, model, job id, costs and user id. A prompt with another style is refused. - `posts.schema.ts` holds the only relations declaration for each of `user`, `post` and `animation`, and nothing under `apps` still uses the old name `userPostsRelations`. - The list of changed files has nothing under `e2e/acceptance`. There is no scope creep, and I saw no copied course material in the diff (I did not compare it with the course files). The section "Де це в нашому коді" of the learning note is still empty. The note is marked as a draft and ship-ticket finishes it, so this is not a finding. Could not check without running a command: that the tests, types, lint and build pass, that `db:generate` writes nothing, that the migration applies to an empty and to a filled database, the order of the cascades when a user with an animated post is deleted, and the query plans. For these I rely on the recorded verification (round 1, PASS) and on reading the tests. I also could not compare the diff file with the real git state of the branch.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | nit | apps/backend/src/animations/animations.schema.ts:112 | The comment says that every rule below that reads a column which may be empty asks `is null` first. `animation_closed_reason_known`, four lines further down, does not: it reads the nullable `closed_reason` with a plain `in (...)` and relies on the NULL result letting the row through. The behaviour is right (`animation_closed_complete` and `oneOf` cover it), but the next developer who trusts the comment could copy the pattern to a rule where NULL must be refused. | Name the exception in the comment, for example: "... asks `is null` first. `oneOf` is the exception: an empty value is meant to pass there." |
| 2 | nit | apps/backend/src/posts/posts.schema.ts:14 | The edited doc comment of `post` was not wrapped again: this line is about 115 characters long, while the other comments in the file wrap at about 100. Prettier does not wrap comments, so no check reports it. | Wrap the comment again at the usual width. |

High risk: yes — Migration 0010 changes the existing `post` table, which has data: two new columns, a foreign key, a unique constraint and two checks. It only adds, and existing rows get `image` through a constant default, but it is a migration on existing data, so the second review has to be recorded. The change also lays the data basis for Motion cost control (reserved price and bill) and changes when the cleanup deletes uploaded photos.

Verdict: **APPROVE**. Findings (blocker / major / minor / nit): 0 / 0 / 0 / 2.

## Verification (round 2)
Run on 2026-12-29 on `1b67b7e`; `origin/main` had nothing newer. Since round 1 (`e9fa861`) the only change in behaviour is the order of the counts in `StoriesCleanup`, with a new test. The rest is comments and docs. So this round runs all fast checks again, and of the e2e tests those that the fix can affect.

### Commands
| Check | Result |
|---|---|
| `pnpm lint` | ✅ 8 of 8 tasks, no warnings |
| `pnpm check-types` | ✅ 6 of 6 tasks |
| `pnpm test` | ✅ `@repo/trpc` 185, backend 569 (one more than in round 1), web 496, scripts 998. Turbo took 3 of its 5 tasks from the cache |
| `pnpm build` | ✅ 4 of 4 tasks |
| `pnpm format:check` | ✅ |
| `db:migrate` on an empty database (throwaway project `loopsnap-verify`, port 5434) | ✅ 11 migrations applied |
| `db:generate` | ✅ "No schema changes, nothing to migrate" |
| `ACCEPTANCE_TICKETS=T-B.2 pnpm test:e2e epic-5 epic-7 epic-10 epic-12 --project acceptance` | ✅ 84 of 84, none skipped. Run as two parts at the same time (epics 5 and 10: 34, epics 7 and 12: 50) in two extra worktrees. These are the epics whose scenarios use stories. The other e2e tests were not repeated: they passed in round 1, and CI runs all of them on the PR |
| `node scripts/ci/guards.mjs` | ✅ 23 changed files, no violations |
| Scan of the diff | ✅ no secrets, env files, transcripts, disabled checks or new `any` |

### The fix
`stories.cleanup.int.test.ts` → "keeps the photo of a loop that is shared while the uses are counted" proves it. With posts counted before loops, as in round 1, this test fails, because the photo is deleted (1 failed, 13 passed). With the code of the branch all 14 pass. The old order was tried in the working tree only and taken back.

### Acceptance criteria
| # | Result | Evidence |
|---|---|---|
| 1 | ✅ | The empty database and `db:generate` above. The upgrade from `0009` with posts, and `db:generate` without `dist`, were shown in round 1; no file in `apps/backend/drizzle` changed since, and the schema files changed only in comments |
| 2 to 11 | ✅ | The tests named in round 1 passed again in `pnpm test`; for 2, the columns are the same as in round 1 |
| 12 | ✅ | `stories.cleanup.int.test.ts` → "with a loop made from the photo", and the new test above |
| 13 | ✅ | `postSchema`, readers and routers of posts did not change; the posts tests pass |

### Acceptance scenarios
- No scenario in `epic-b.md` names T-B.2, and there is no `epic-b.spec.ts` yet.
- Shipped tickets: ✅ epics 5, 7, 10 and 12, see above.
- A2.2 and A2.3 are not due: `docker-compose.yml` and the `dev` scripts did not change.
- `git diff origin/main...HEAD -- e2e/acceptance` is empty.

### UI smoke test
Not needed: the ticket changes no UI. No screenshots.

### Clean-up
The throwaway database, both worktrees and their containers are removed; no server is left. The development database was not touched and still needs `0010`: run `pnpm --filter backend db:migrate` before the next `pnpm dev`.

Verdict: **PASS**

## Review (round 2)

Headless reviewer with Read, Grep and Glob only.

Summary: I read the whole diff, the ticket with its earlier rounds, the verification of round 2, and in full the story cleanup, its integration tests and `requireOwnUpload`. I looked at the Epic B scenarios AB.4, AB.11, AB.15, AB.31 and AB.34. Changes since round 1: - Both nits of round 1 are fixed: the comment names `oneOf` as the exception, and the doc comment of `post` is wrapped. No finding was rejected. - Counting loops before posts in `isUsed` is right. Each count sees what is committed by then, so a share that commits between the two is seen as a post, and one that commits later was still counted as an open loop. The new test stops the cleanup at the count of the loops with a table lock, in a database of its own, and by reading it would fail with the old order; the verification records that it did. - The new rules about locking the photo and about not logging failed queries are in `docs/architecture.md`, and the logging work is a follow-up in the roadmap for T-B.4 and T-B.6. Leaving `TrpcErrorLogger` for T-B.6 is acceptable, because no procedure writes a prompt yet. Checked again for the whole ticket: - The migration SQL agrees with the Drizzle schema and only adds; existing posts satisfy both new checks. - The checks of `animation` handle empty columns; the only one that passes on NULL does so on purpose. - The unique index, the `on conflict` test and the cleanup use the same condition. - The contracts leave out error, provider, model, job id, costs and user id, and refuse a prompt with another style. - No code uses the old name `userPostsRelations`. The list of changed files has nothing under `e2e/acceptance`, and I saw no work outside the ticket. - The learning note is still a draft with an empty code section; ship-ticket finishes it, so this is not a finding. Not checked, because it needs a command: that tests, types, lint, format and build pass, that `db:generate` writes nothing, that the migration applies to an empty and a filled database, the cascade when a user with an animated post is deleted, the query plans, and that the diff file matches the branch in git. For these I rely on the recorded verifications. Round 2 repeated only the e2e scenarios of epics 5, 7, 10 and 12; the full e2e run is from round 1, and CI has to repeat it on the PR.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | nit | apps/backend/test/stories.cleanup.int.test.ts:214 | When this test fails before its `commit` (for example because somebody removes the count of the loops, so `vi.waitFor` runs out), `finally` gives the connection back to the pool with the transaction still open and the exclusive lock on `animation` still held. The `db.delete(user)` in `afterEach` cascades to `animation` and then waits for that lock, so later hooks and tests fail with timeouts that hide the real cause. A green run is not affected. The older test at line 291 also releases without a rollback, but it holds no table lock. | Close the connection instead of reusing it: `other.release(true)` in the `finally` block. PostgreSQL then rolls back and drops the lock. |
| 2 | nit | docs/tickets/T-B.2.md:123 | The plan's rule for sharing in T-B.6 does not have the `requireOwnUpload` step that commit 929cd5a added to the same rule in `docs/architecture.md:206`. Somebody who builds T-B.6 from this ticket file gets the older rule, without the lock on the photo. The order of the counts in `isUsed` covers a share that commits between the counts, but not one that commits after the posts were counted... in that case the loop was still open at its own count, so the photo is kept. So the lock is a second protection, and the harm is two documents that disagree. | Add `requireOwnUpload` to the share rule in the ticket, or say there that `docs/architecture.md` has the current rules. |

High risk: yes — Migration 0010 changes the existing `post` table, which has data: two columns, a foreign key, a unique constraint and two checks. It only adds, and existing rows get `image` from a constant default. The ticket also stores the reserved price and the bill that Motion cost control will use, and changes when the cleanup deletes uploaded photos. The ticket's Metrics record that the second review ran (/code-review high, 1 important and 1 minor, both fixed).

Verdict: **APPROVE**. Findings (blocker / major / minor / nit): 0 / 0 / 0 / 2.

## CI fix (run 1)
`checks` failed in [run 52602583717](https://github.com/deysan/loopsnap/actions/runs/52602583717): 9 tests of the ticket driver (`scripts/factory/run*.test.mjs`) hit their limit of 60 s. Every other task passed.

- **Cause**: not the code of this ticket, but its size. It changes `packages/trpc`, so Turbo had no cached result for the apps, and their tests, lint and builds ran next to the driver tests. Vitest started 5 driver tests at once in each of 3 files. Each one starts many processes, so all of them waited for the CPU while their clocks ran. In earlier runs most app tasks came from the cache.
- **Fix**: `scripts/package.json` runs `vitest run --max-concurrency=2`. No limit was raised and no test was changed or skipped.
- **Measured** (the 3 files on 2 cores, both variants side by side): the slowest test takes 9.6 s instead of 23.4 s, and the whole run takes 57 s with both.
- **Checked**: the command that failed, `pnpm turbo run lint check-types test build`, with `--force` (no cache) on 4 cores, like the CI runner: 19 of 19 tasks pass, and the slowest driver test takes 23 s.

## Verification (round 3)
Run on 2026-12-29 on `067da91`; `origin/main` had nothing newer. Since round 2 (`1b67b7e`) only docs and the `test` script of `scripts/package.json` changed (`vitest run --max-concurrency=2`, see "CI fix"). `git diff 1b67b7e HEAD -- apps packages e2e pnpm-lock.yaml` is empty. So this round repeats what failed in CI, without the cache, and the checks that the fix and the docs can affect.

### Commands
| Check | Result |
|---|---|
| `pnpm turbo run lint check-types test build --force` on 4 of 6 cores (the CI command that failed, with nothing from the cache) | ✅ 19 of 19 tasks, 0 cached, 1 min 32 s |
| Tests in that run | ✅ `@repo/trpc` 185, backend 569, web 496, scripts 998: the same numbers as in round 2, so the fix dropped no test |
| `pnpm format:check` | ✅ |
| `node scripts/ci/guards.mjs` | ✅ 25 changed files, no violations. One warning, `runs-code`: `scripts/package.json` changed and has no code owner. The PR body already says what changed and why |
| Scan of the diff | ✅ no secrets, env files, transcripts, disabled checks or new `any` |
| Migrations, `db:generate`, `pnpm test:e2e` | Not repeated: no file that they use changed since they passed in rounds 1 and 2. CI runs them on the PR; its run for this commit was still pending when this round started |

### The fix
The slowest test of the ticket driver took 22.5 s, and its limit is 60 s. In the CI run that failed, 9 of them reached the limit. The runner of CI may be slower than 4 cores here, so its own run has the last word.

### Acceptance criteria
| # | Result | Evidence |
|---|---|---|
| 1 | ✅ | Shown in rounds 1 and 2; the schema and the migration did not change since |
| 2 | ✅ | The columns seen in round 1; the schema did not change since round 2 |
| 3 to 12 | ✅ | The tests named in rounds 1 and 2 passed again, without the cache |
| 13 | ✅ | No code of posts changed since round 2; the posts tests passed again |

### Acceptance scenarios
- No scenario in `epic-b.md` names T-B.2, and there is no `epic-b.spec.ts` yet.
- Shipped tickets: the results of round 1 (all 221) and round 2 (84 of 84, epics 5, 7, 10 and 12) stand, because the apps and the scenarios are the same.
- A2.2 and A2.3 are not due: `docker-compose.yml` and the `dev` scripts did not change.
- `git diff origin/main...HEAD -- e2e/acceptance` is empty.

### UI smoke test
Not needed: the ticket changes no UI. No screenshots.

### Clean-up
No server or container was started by hand, and none is left. The development database still needs `0010`: run `pnpm --filter backend db:migrate` before the next `pnpm dev`.

Verdict: **PASS**

## Review (round 3)

Headless reviewer with Read, Grep and Glob only.

Summary: I read the whole diff (including the Drizzle snapshot), the ticket with its earlier rounds, the verification of round 3, the story cleanup in full and `scripts/package.json`. Changes since round 2: - According to the verification, only docs and the `test` script of `scripts/package.json` changed. The script now runs `vitest run --max-concurrency=2`. That limits how many `describe.concurrent` tests run at once in a file, and the four driver test files with a 60 s limit do use `.concurrent`. No limit was raised and no test was skipped; the recorded number of script tests is still 998. It is outside the ticket's feature, but it was needed to get this PR's CI green, and the ticket explains it. - Round 2, nit 1 (the test gives its connection back with the table lock held when it fails) was deferred, not rejected. It is a follow-up under T-B.6 in the roadmap. That is acceptable, because a green run is not affected. - Round 2, nit 2 is fixed: the share rule in the ticket now has the `requireOwnUpload` step, as in `docs/architecture.md`. Checked again for the whole ticket: - The migration SQL, the snapshot and the Drizzle schema agree. The migration only adds, and existing posts satisfy both new checks. - The checks of `animation` handle empty columns; the only one that passes on NULL does so on purpose, and its comment says so. - The unique index, the `on conflict` test and the cleanup use the same condition. Counting loops before posts is right. - The contracts leave out error, provider, model, job id, costs and user id, and refuse a prompt with another style. - The list of changed files has nothing under `e2e/acceptance`, and I saw no secrets. No new findings. Not checked, because it needs a command: - that tests, types, lint, format and build pass, and that `db:generate` writes nothing; - that the migration applies to an empty and to a filled database, the cascade when a user is deleted, and the query plans; - that the diff file matches the branch in git, and that nothing in the apps changed since round 2; - that the CI fix is enough on the real runner. The local run on 4 cores had its slowest driver test at 22.5 s of 60 s, but the CI run for this commit was still pending, so CI must be green before the merge. For the other points I rely on the recorded verifications. The full e2e run is from round 1.

No findings.

High risk: yes — Migration 0010 changes the existing `post` table, which has data: two columns, a foreign key, a unique constraint and two checks. It only adds, and existing rows get `image` from a constant default. The ticket also stores the reserved price and the bill that Motion cost control will use, and changes when the cleanup deletes uploaded photos. The ticket's Metrics record that the second review ran (/code-review high, 1 important and 1 minor, both fixed).

Verdict: **APPROVE**. Findings (blocker / major / minor / nit): 0 / 0 / 0 / 0.

## Metrics
- Model: claude-opus-5-6
- Second review (`/security-review` or `/code-review`, high-risk tickets only): ran (/code-review high, 2026-12-29, 1 important and 1 minor, both confirmed and fixed; the change of TrpcErrorLogger is a follow-up of T-B.6)
- Started / shipped: 2026-12-29 / 2026-12-29 (PR open)
- Review rounds: 3 (the third one after the CI fix)
- Findings (blocker / major / minor / nit): 0 / 0 / 0 / 4 (two each in rounds 1 and 2, none in round 3). Three are fixed, the last one (the share rule in this file) in the ship step; one is open: follow-up in T-B.6
- Acceptance scenarios run (passed / total): 221 / 221 tests in round 1 and 84 / 84 in round 2 (epics 5, 7, 10 and 12), all of shipped tickets; none is tagged with this one
- CI runs until green: 2 (run 1: tests of the ticket driver timed out, see "CI fix")
- Rescue interventions (count, reasons): 0
- Learning interventions (count, what): 0

### Steps run by the driver
| Step | Result | Code | Model | Turns | Minutes | Output tokens | Cached tokens | Estimate, $ |
|---|---|---|---|---|---|---|---|---|
| plan | done | e3b0c44298fc | claude-opus-5-6 | 21 | 3.4 | 23620 | 933346 | 1.67 |
| implement | done | 3434faf2effd | claude-opus-5-6 | 26 | 5.5 | 36086 | 1485759 | 2.03 |
| verify | PASS | 3434faf2effd | claude-opus-5-6 | 21 | 11 | 9945 | 812929 | 1.01 |
| review | APPROVE | 3434faf2effd | claude-opus-5-6 | 23 | 0.8 | 5655 | 460071 | 1.24 |
| verify | PASS | 4280ac03e61b | claude-opus-5-6 | 15 | 7 | 6173 | 415733 | 0.59 |
| review | APPROVE | 4280ac03e61b | claude-opus-5-6 | 16 | 0.6 | 4185 | 351242 | 1.12 |
| ship | done | 4280ac03e61b | claude-opus-5-6 | 14 | 1.2 | 7250 | 492478 | 0.82 |
| fix-ci | done | 9b6693a2b462 | claude-opus-5-6 | 19 | 4.7 | 7665 | 718754 | 0.98 |
| verify | PASS | 9b6693a2b462 | claude-opus-5-6 | 13 | 2.3 | 4469 | 328240 | 0.54 |
| review | APPROVE | 9b6693a2b462 | claude-opus-5-6 | 17 | 0.4 | 3102 | 166457 | 0.87 |
| ship | done | 9b6693a2b462 | claude-opus-5-6 | 10 | 0.6 | 3384 | 242605 | 0.55 |
