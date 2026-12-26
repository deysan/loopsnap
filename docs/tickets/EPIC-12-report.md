# Epic 12 report — Home page, saved posts and long lists

The home page now belongs to its reader: the feed and the stories come from the users they follow. Posts can be saved and found again in a private tab. Every long list loads in parts. The story viewer goes on from one user to the next. One command fills a local database with demo data.

## What shipped
| Ticket | PR | Summary |
|---|---|---|
| Epic 12 acceptance | [#99](https://github.com/deysan/loopsnap/pull/99) | 28 scenarios |
| T-12.1 | [#100](https://github.com/deysan/loopsnap/pull/100) | Feed and stories of followed users, suggestions, `pnpm db:seed` with a guard against production |
| T-12.2 | [#101](https://github.com/deysan/loopsnap/pull/101) | Saved posts, private to their user |
| T-12.3 | [#102](https://github.com/deysan/loopsnap/pull/102) | Six lists in pages, by a cursor of time and id |
| T-12.4 acceptance | [#108](https://github.com/deysan/loopsnap/pull/108) | 7 more scenarios, A12.29–A12.35 |
| T-12.4 | [#109](https://github.com/deysan/loopsnap/pull/109) | The story viewer goes on to the next user of the row. Added after the first version of this report, by a product decision of the human |

## Demo
The screenshots show the seeded data unless noted.
- Home page: `docs/tickets/assets/T-12.1-desktop.png`, `T-12.1-mobile-dark.png`; a paused story: `T-12.1-paused.png`.
- Saved posts: `docs/tickets/assets/T-12.2-tab.png`, `T-12.2-dialog.png`.
- Long lists: `docs/tickets/assets/T-12.3-comments.png`; a failed page with "Try again": `T-12.3-error.png`.
- Story viewer on the second user of the row (test accounts, not the seeded data): `docs/tickets/assets/T-12.4-desktop.png`; while a finger holds the photo: `T-12.4-mobile-dark.png`.

To see it locally:
1. `pnpm --filter backend db:migrate` (new migrations `0008_saved_posts`, `0009_follow_list_indexes`).
2. `pnpm db:seed`, then `pnpm dev`.
3. Sign in as `leo@demo.example.com` with the password `loopsnap-demo`.
4. Scroll the feed to its end, save a post, and find it in the "Saved" tab of Leo's profile. The demo data has no saved posts of its own.

**The seed script and production.** It refuses to run with `NODE_ENV=production`, with a database on another machine, with a public address in `UI_URL` or `BETTER_AUTH_URL`, and on a server with the roles of a known managed database. `seed()` runs these checks itself, so no caller can skip them. One gap is left: a tunnel to a provider that is not on the list, or to a PostgreSQL server of our own, looks like a local database. Amazon RDS, the plan of T-13.3, is on the list.

## Deviations from the course
- The feed, the stories and the suggestions follow a follow without a reload.
- The database refuses a second save of the same post. A failed save goes back with a message.
- Lists come in parts; the course loads them whole. Comments start with the newest, with "View earlier comments" above them ([ADR 0009](../adr/0009-cursor-pagination.md)).
- The story viewer goes on to the next user and closes after the last one; in the course it shows one user.
- Demo data comes from a script that gives the same result at every run.

## Quality
- Tests at the end of the epic: backend 494 (unit and integration), web 495, shared contract 143, scripts 312. End to end: 188, all passing in the last full run.
- CI status: green on every PR of the epic before its merge, but **red on `main` after [#100](https://github.com/deysan/loopsnap/pull/100) and [#101](https://github.com/deysan/loopsnap/pull/101)**, and green after #102, #103 and #109 (T-12.4). Both times the test "lets every demo user sign in…" in `seed.int.test.ts` ran into its limit of 5 s; in CI it took 4.1–4.9 s even when it passed. The agent had looked only at the runs of the PRs; the human found it. It is now one test for each user.
- Speed with 200,000 posts: first page of the feed 19 ms, a profile's posts 1.4 ms, comments and follow lists about 1 ms. To reach row 150,000, a cursor takes 0.04 ms and an offset 14.7 ms.
- Known limits:
  - After a like, save or comment the browser reads all loaded pages of the open list again.
  - On a phone the round "Create post" button can cover the "Post" button of a comment, depending on the scroll position.
- Fixed after the first version of this report: A9.17 and A7.15 failed now and then, because they scanned a dialog while it still faded in. They now wait for the end of the animation ([#105](https://github.com/deysan/loopsnap/pull/105)). Six more scenarios scan a dialog without this wait; none has failed so far (T-15.1).
- Open follow-ups: T-13.3 (role of the production database, if it is not RDS), T-14.1 (demo data and the production bucket), T-15.1 (the six scenarios, the button on a phone), T-15.3 (suggestions with many users, reading many pages again).

## Cost
$0. No cloud or AI calls; no new recurring cost.

## Agent process
- Tickets (by lane): 3 full, 1 light.
- Acceptance scenarios: 35 total, 35 passing: 34 automated and A12.10 by hand. None changed after approval, and none was BLOCKED.
- Review rounds: 7 in total, two for each full ticket and one for T-12.4; findings 0 blocker / 3 major / 10 minor / 8 nit. No ticket was high-risk, so there were no second reviews.
- Rescue interventions: 1, after this report: the human found that CI on `main` was red (see Quality).
- Learning interventions: 0.

## Retro
| Rescue intervention or repeated finding | Root cause | Fix (guard, CI check, skill edit, roadmap change) | PR |
|---|---|---|---|
| Lists that miss a change (T-12.2 and T-12.3, both major) | The code relied on React Query's "stale" mark, which something else cleared: a second save, or a further page | Both have tests that fail on the old code. `plan-ticket` now asks, for every list that is only marked stale, what else can clear the mark before it is read | [#101](https://github.com/deysan/loopsnap/pull/101), [#102](https://github.com/deysan/loopsnap/pull/102), [#104](https://github.com/deysan/loopsnap/pull/104) (skill) |
| The production guard worked, but no test noticed when the call was missing (T-12.1, major) | The guard was tested alone, not where it is used | `seed()` runs the guard itself; three tests fail without the call | [#100](https://github.com/deysan/loopsnap/pull/100) |
| A9.17 and A7.15 failed once each in local runs | They scan a dialog during its 100 ms fade-in. Probes: 20 of 25 and 10 of 25 scans at once fail, none after 400 ms | Both scenarios wait until the animations are over, and `write-acceptance` asks for that in new scenarios | [#105](https://github.com/deysan/loopsnap/pull/105), [#104](https://github.com/deysan/loopsnap/pull/104) (skill) |
| CI on `main` was red after #100 and #101, and the agent did not notice (found by the human after this report) | Ten slow sign-ins in one test, close to the 5 s limit in CI; and nobody looked at the run on `main` after a merge | One test for each user. `ship-ticket` gets a step that checks the run on `main` after every merge, before the next ticket | [#104](https://github.com/deysan/loopsnap/pull/104) (skill) |
| Prettier reformatted eight ADRs and a generated file (T-12.3) | It ran from `apps/web`, where the root ignore list does not apply; the author noticed the number of files after the commit | Undone before the PR. CI would have refused the generated file | [#102](https://github.com/deysan/loopsnap/pull/102) |

- Autonomy: keep HIGH. The one rescue became a step of `ship-ticket` with [#104](https://github.com/deysan/loopsnap/pull/104), and all three major findings were fixed before the merge.

## Learning notes
- `docs/learning/T-12.1-followed-feed.md`
- `docs/learning/T-12.2-saved-posts.md`
- `docs/learning/T-12.3-pagination.md`
- `docs/learning/T-12.4-story-viewer-next-user.md`

## Decisions
- **Epic 12 is accepted** (human, 2026-12-26).
- **The factory tickets come before Epic 13** (human, 2026-12-26). T-F.5 is first, in parts, starting with the CI race.
- The edits to `plan-ticket` and `write-acceptance` from the retro: approved and merged with [#104](https://github.com/deysan/loopsnap/pull/104).
- A9.17 and A7.15: fixed at once with [#105](https://github.com/deysan/loopsnap/pull/105), not left for T-15.1.

## Decision needed
None for this epic. When Epic 13 starts: it is the first with cloud accounts and running costs, and it needs no acceptance scenarios. It begins with T-13.0, where the agent writes the steps, a cost estimate and the ADR for the API hosting, and the human does the console work and chooses the hosting.
