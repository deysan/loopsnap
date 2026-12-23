# Epic 8 report — Likes

A signed-in user likes a post with the heart button and takes the like back with the same button. The heart and the count change at once and go back if the request fails. Every post shows how many users like it and whether the reader is one of them. The database allows one like per user and post, so a double click cannot count twice.

## What shipped
| Ticket | PR | Summary |
|---|---|---|
| Epic 8 acceptance | [#67](https://github.com/deysan/loopsnap/pull/67) | 14 scenarios, and the `picturePath` helper fix proposed in the Epic 7 report |
| T-8.1 | [#68](https://github.com/deysan/loopsnap/pull/68) | `like` table with a unique `(user_id, post_id)`, `posts.likePost`, `likes` and `isLiked` counted in SQL within the one feed query |
| T-8.2 | [#69](https://github.com/deysan/loopsnap/pull/69) | Like button with optimistic update, undo on failure, ordered clicks and a feed refresh after the last like (the human wrote `useLikePost`) |

## Demo
- `docs/tickets/assets/T-8.2-liked-desktop.png`, `T-8.2-liked-mobile-dark.png`.
- Locally: `pnpm --filter backend db:migrate` (new migration `0003_likes`), `pnpm dev`, sign in, press the heart on a post.

## Deviations from the course
- One like per user is a database constraint. The course checks first and then writes, so two requests at once can store two likes.
- Likes are counted in SQL. The course loads every like row and counts in memory.
- A like for an unknown post answers 404, not 500. Likes are deleted with their post or user.
- A failed like goes back, and the feed is read again after each like. The course does neither.
- Lesson 044 (shared types) needed no work: the post types have come from the shared schemas since T-6.3.

## Quality
- Tests at the end of the epic: backend 305 (unit and integration), web 310, shared contract 49, scripts 312; full e2e 84 / 84.
- CI status on main: green ([run 51339373350](https://github.com/deysan/loopsnap/actions/runs/51339373350)).
- Open follow-ups, both in T-11.5:
  - If the feed is read again while a like is pending, and then both the like and the next feed read fail, the heart stays wrong until the next successful read.
  - A failed like shows no message; the heart only goes back.

## Cost
$0. No cloud or AI calls; no new recurring cost.

## Agent process
- Tickets (by lane): 1 full, 1 you build.
- Acceptance scenarios: 14 total, 14 passing, 0 changed after approval.
- Review rounds: 2 in total (one per ticket); findings 0 blocker / 0 major / 2 minor / 3 nit. Second reviews: none, neither ticket is high-risk.
- Rescue interventions: 0.
- Learning interventions: 1 (T-8.2: the human wrote `useLikePost`).

## Retro
| Rescue intervention or repeated finding | Root cause | Fix (guard, CI check, skill edit, roadmap change) | PR |
|---|---|---|---|
| A8.8 failed in about half of the runs before the hand-over of T-8.2 | Chromium repainted the heart's edge pixels slightly differently, and the scenario compares screenshots byte by byte | Icon on its own layer. Found because the agent ran the scenarios with a throwaway solution before handing over; keep doing this for `· you build` tickets | [#69](https://github.com/deysan/loopsnap/pull/69) |
| Undo of a failed like can act on newer data (T-8.2, review) | The undo flips the cached post and assumes nothing replaced it since the click | Roadmap change: T-11.5 computes the heart when rendering, with a test for this case | [#69](https://github.com/deysan/loopsnap/pull/69) |
| Guard false positives, 3 times: commands that only read, ran or diffed the acceptance scenarios and wrote their output elsewhere (also seen in Epic 7) | The logs went to a path in a variable (`> $S/test.log`). The hook cannot follow variables, so it counts every word of the command | Decided by the human on 2026-12-23: the hook stays as it is, and `CLAUDE.md → Guards` says to write log paths in full (see Decisions) | this PR; [#71](https://github.com/deysan/loopsnap/pull/71) closed |

- Autonomy: keep HIGH. 0 rescue interventions, no blocker or major findings. T-8.1 was merged by the agent, T-8.2 by the human.

## Learning notes
- `docs/learning/T-8.1-likes-backend.md`
- `docs/learning/T-8.2-likes-ui.md`

## Decisions
- **The guard hook does not follow shell variables** (human, 2026-12-23). [#71](https://github.com/deysan/loopsnap/pull/71) tried it and was closed without a merge: the false alarms cost little, and the parser grew too much for that. Do not propose it again. Write log paths in full, and split a harmless command that is still blocked.

## Decision needed
Epic 9 (comments) cannot start before its acceptance scenarios are written and merged by you. They must be written in a separate session: run `write-acceptance` for Epic 9 there.

Optional:
- Still open from Epic 6: the `verify-change` proposal (a criterion with "any", "every" or "all" lists every path with evidence), also as a `chore(factory)` PR.
