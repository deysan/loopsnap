# Epic 11 report — Followers and profiles

Every user has a profile page with their picture, bio, website, numbers and posts. Users follow each other from the profile or from the lists of followers and followed users, open a post in a dialog with its likes and comments, and edit their own name, bio and website. Every name and picture in the app leads to a profile.

## What shipped
| Ticket | PR | Summary |
|---|---|---|
| Epic 11 acceptance | [#88](https://github.com/deysan/loopsnap/pull/88) | 34 scenarios |
| T-11.1 | [#89](https://github.com/deysan/loopsnap/pull/89) | `follow` table, follow and unfollow, lists of followers and followed users |
| T-11.2 | [#90](https://github.com/deysan/loopsnap/pull/90) | Profile with bio, website, three counts and `isFollowing` |
| T-11.3 | [#91](https://github.com/deysan/loopsnap/pull/91) | Profile page with the follow button |
| T-11.4 | [#92](https://github.com/deysan/loopsnap/pull/92) | Posts grid and tabs |
| T-11.5 | [#93](https://github.com/deysan/loopsnap/pull/93) | Post dialog; likes that stay right while the feed is read again |
| Amended acceptance | [#95](https://github.com/deysan/loopsnap/pull/95) | The locators of A5.10 and A5.15 match the "Comment" button by its exact name |
| T-11.6 | [#94](https://github.com/deysan/loopsnap/pull/94) | Links to profiles, the edit dialog, names of 2–100 characters |
| T-11.7 | [#96](https://github.com/deysan/loopsnap/pull/96) | Lists of followers and followed users in a dialog |

## Demo
- Profile: `docs/tickets/assets/T-11.4-desktop.png`, `T-11.4-mobile-dark.png`.
- Post dialog: `docs/tickets/assets/T-11.5-desktop.png`, `T-11.5-mobile-dark.png`.
- Edit dialog: `docs/tickets/assets/T-11.6-desktop.png`, `T-11.6-mobile-dark.png`.
- Lists: `docs/tickets/assets/T-11.7-desktop.png`, `T-11.7-mobile-dark.png`.
- Locally: `pnpm --filter backend db:migrate` (new migrations `0006_follows`, `0007_profile_fields`), `pnpm dev`, sign in, press a name in the feed.

## Deviations from the course
- The API answers 400, 404 and 409 where the course answers 500. The database itself refuses a second follow and following oneself.
- A failed load is an error with "Try again", not "no posts" or "No followers yet". A failed follow or like is announced.
- The follow button is never disabled, because that drops the keyboard focus. It shows that a change is on its way.
- An unfollowed user stays in the open list, with a "Follow" button, until the list is opened again.
- The post dialog reads the profile's own posts, not the whole feed.
- Names are links, not buttons. "Edit profile" is only on one's own profile, without a settings menu, and its dialog waits for the server.
- The server refuses names outside 2–100 characters, names nobody can see, and websites that are not `http(s)`.

## Quality
- Tests at the end of the epic: backend 416 (unit and integration), web 434, shared contract 130, scripts 312. End to end: 154, all passing on an empty database.
- CI status: green on every merged PR of the epic. #94 failed once, on A5.10 and A5.15 (see Retro).
- Profile query: 0.3 ms for a user with 5 000 followers (T-11.2).
- Known limits:
  - The feed still shows everybody's posts, so following somebody does not change it yet (T-12.1).
  - If the open post drops out of the newest 50 while its dialog is open, a click still likes it on the server, but the dialog does not show that (accepted in the T-11.5 review).
- Open follow-ups, all in T-12.3: load the posts of a profile and both follow lists in parts. A profile shows the newest 50 posts, while its number counts all.

## Cost
$0. No cloud or AI calls; no new recurring cost.

## Agent process
- Tickets (by lane): 7 full.
- Acceptance scenarios: 34 total, 34 passing. None of Epic 11 changed after approval. Two locators of Epic 5 changed in #95; the written scenarios did not.
- Review rounds: 9 in total (T-11.5 and T-11.7 two, the others one); findings 1 blocker / 1 major / 20 minor / 14 nit. Second reviews: `/security-review` on T-11.6, 0 findings, accepted by you. No other ticket was high-risk.
- Rescue interventions: 1 (T-11.6 was BLOCKED by two scenarios that contradicted each other; you allowed the fix and merged it).
- Learning interventions: 0.

## Retro
| Rescue intervention or repeated finding | Root cause | Fix (guard, CI check, skill edit, roadmap change) | PR |
|---|---|---|---|
| A5.10 and A5.15 contradicted A11.25 (T-11.6, the rescue) | Playwright matches a button name as part of the text, so "Comment" also found "View 1 comment" | Both locators are exact. Proposed: `write-acceptance` asks for `exact: true` on short button names, and compares new names with the older scenarios | [#95](https://github.com/deysan/loopsnap/pull/95); the skill edit is open |
| The building session edited the acceptance locators in #95 | The fix blocked two tickets, and you gave permission for these two locators | None: an exception you approved, named in the PR | [#95](https://github.com/deysan/loopsnap/pull/95) |
| Cached data that went wrong when an answer was slow or lost: a list that loaded for ever (T-11.7, blocker), a like that ended the wrong way (T-11.5, major), a stuck follow button (T-11.3) | The code was written and tested for answers that arrive in order | Tests now hold or lose the answers. Proposed: `plan-ticket` asks for a test with a slow and a lost answer for every change to the cache | [#91](https://github.com/deysan/loopsnap/pull/91), [#93](https://github.com/deysan/loopsnap/pull/93), [#96](https://github.com/deysan/loopsnap/pull/96); the skill edit is open |
| Tests that passed by accident (T-11.4, T-11.5) | A mock that answers every read alike, or a second read that hides a missing write | Tightened; in T-11.5 proved by putting the bug back | [#92](https://github.com/deysan/loopsnap/pull/92), [#93](https://github.com/deysan/loopsnap/pull/93) |
| T-11.6 was merged before its closing commit | The PR was open and green while the board still said `in-review` | Closed in the PR of T-11.7. `ship-ticket` already asks for the closing commit before the hand-over | [#96](https://github.com/deysan/loopsnap/pull/96) |
| A5.8 timed out locally (T-11.7) | The development database held the stories of 304 test users | None in the code: an empty database takes 2.3 s. T-12.3 limits the row of stories | — |

- Autonomy: keep HIGH. The one rescue came from a scenario, which the agent may not change alone. The blocker and the major were found by the review and fixed before the merge.

## Learning notes
- `docs/learning/T-11.1-follow-backend.md`
- `docs/learning/T-11.2-profile-backend.md`
- `docs/learning/T-11.3-user-page.md`
- `docs/learning/T-11.4-posts-grid.md`
- `docs/learning/T-11.5-post-dialog.md`
- `docs/learning/T-11.6-edit-profile.md`
- `docs/learning/T-11.7-follow-lists.md`

## Decision needed
1. Epic 12 (feed of followed users, saved posts, pagination) cannot start before its acceptance scenarios are written and merged by you. They must be written in a separate session: run `write-acceptance` for Epic 12 there.
2. The two skill edits proposed in the retro change `.claude/`, so they need your approval. Say yes, and they become one `chore(factory)` PR.

Then reply "continue".
