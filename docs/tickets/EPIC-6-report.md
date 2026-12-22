# Epic 6 report — tRPC and posts

A signed-in user can now share a photo. "Create post" opens a dialog, the photo is checked, re-encoded without metadata and stored, and the post appears on top of the feed at once. The feed on `/` shows real posts from PostgreSQL, newest first, to every user. The web app calls the backend through tRPC, typed from the backend's own routers. Stories and suggestions are still placeholder data; likes and comments come in Epics 8 and 9.

## What shipped
| Ticket | PR | Summary |
|---|---|---|
| T-6.1 | [#43](https://github.com/deysan/loopsnap/pull/43) | `post` table: UUIDv7 keys, author foreign key, caption check, feed and profile indexes |
| T-6.2 | [#44](https://github.com/deysan/loopsnap/pull/44) | tRPC inside NestJS on `/api/trpc`, generated `AppRouter` type with a drift check in CI, origin check, no internals in errors |
| T-6.3 | [#45](https://github.com/deysan/loopsnap/pull/45) | `posts.create` and `posts.findAll` with Zod schemas shared by backend and web (the human wrote the core) |
| T-6.4 | [#46](https://github.com/deysan/loopsnap/pull/46) | Upload endpoint: format read from the bytes, 5 MB and 40 MP limits, WebP without metadata, uploader recorded |
| T-6.5 | [#47](https://github.com/deysan/loopsnap/pull/47) | "Create new post" dialog: pick or drop, preview, caption, errors, no double submit |
| T-6.6 | [#55](https://github.com/deysan/loopsnap/pull/55) | tRPC client, real feed with loading, error and empty states, create mutation, ended session leads to `/login`, session refresh fixed |

T-7.2 (Epic 7, [#53](https://github.com/deysan/loopsnap/pull/53)) shipped before T-6.6, because a post needs a real author.

## Demo
- Creating a post: `docs/tickets/assets/T-6.5-dialog-desktop.png`, `T-6.5-dialog-mobile-dark.png`.
- The result: `T-6.6-feed-desktop.png`, `T-6.6-feed-mobile-dark.png`; a failed load: `T-6.6-feed-error-dark.png`.
- Locally: `docker compose up -d --wait`, `pnpm --filter backend db:migrate`, `pnpm dev`, sign up at `http://localhost:3000/signup`.

## Deviations from the course
- `nestjs-trpc` 2.x with generated types ([ADR 0004](../adr/0004-trpc-in-nestjs.md)), errors mapped at the tRPC boundary ([ADR 0005](../adr/0005-errors-at-the-trpc-boundary.md)), `@trpc/tanstack-react-query` on the client.
- UUIDv7 ids instead of serial numbers ([ADR 0003](../adr/0003-primary-keys-uuidv7.md)).
- Uploads are re-encoded and belong to their uploader ([ADR 0006](../adr/0006-image-upload-processing.md)); the course stores the file as sent.
- No stub author: the session decides who the author is.
- Authors have the default picture until T-7.1 validates `user.image`.

## Quality
- Tests: backend 268 (unit and integration), web 265, shared contract 43; full e2e 59 / 59 before T-6.6's review fixes, the affected 34 again after them.
- CI status on main: green ([run 51044883044](https://github.com/deysan/loopsnap/actions/runs/51044883044)).
- Open follow-ups: author pictures (T-7.1), session token in `get-session` and in failed-lookup logs (T-15.2), cleanup of unused uploads and expired sessions, feed prefetch (T-15.3), compiled contracts package (T-9.2).

## Cost
$0. No cloud or AI calls; no new recurring cost.

## Agent process
- Tickets (by lane): 5 full, 1 you build.
- Acceptance scenarios: 21 total. The 20 with a Playwright test pass; A6.1 was checked by hand in T-6.1. Changed after approval: A6.21 moved from T-7.2 to T-6.6 with the new order ([#48](https://github.com/deysan/loopsnap/pull/48)); its expectations did not change.
- Review rounds: 7 in total; findings 0 blocker / 1 major / 9 minor / 12 nit. Second reviews: T-6.2, T-6.4 and T-6.6 (`/security-review`), 0 findings each.
- Rescue interventions: 0.
- Learning interventions: 3 (T-6.3: the human wrote the schemas, service and router, and asked for two checks).

## Retro
| Rescue intervention or repeated finding | Root cause | Fix (guard, CI check, skill edit, roadmap change) | PR |
|---|---|---|---|
| T-6.6 passed verification although criterion 8 was not met for uploads (the review's major finding) | The criterion said "any call", and the evidence covered only the feed and `posts.create` | Proposal: `verify-change` lists every path a criterion with "any", "every" or "all" covers, with evidence for each | — |
| Writing a review into the ticket through a Python heredoc dropped text (T-6.4, T-6.5) | The heredoc is the script itself, so standard input is empty | Recorded in memory; not repeated in T-6.6 | — |
| Guard false positives on commands that only name a protected path (T-6.3, T-6.4) | The hook reads the command text | Recorded in memory; use Edit | — |

- Autonomy: keep HIGH. Six tickets, 0 rescue interventions; the one major finding was caught before merge.

## Learning notes
- `docs/learning/T-6.1-posts-schema.md`
- `docs/learning/T-6.2-trpc-server.md`
- `docs/learning/T-6.3-posts-router.md`
- `docs/learning/T-6.4-upload-pipeline.md`
- `docs/learning/T-6.5-post-dialog.md`
- `docs/learning/T-6.6-trpc-client.md`

## Decision needed
None — reply "continue" to start T-7.1 (profile picture upload), the last ticket of Epic 7; its acceptance scenarios are merged. Optional: whether to take the `verify-change` proposal from the retro (a `chore(factory)` PR, your merge).
