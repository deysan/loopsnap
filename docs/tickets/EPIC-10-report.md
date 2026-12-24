# Epic 10 report — Stories

A signed-in user adds photos to their story from the row above the feed. Everybody can watch them for 24 hours as a slideshow. The slideshow waits while the photo is held, and the viewer closes after the last story. After 24 hours the story disappears, and an hourly job deletes its photo when nothing else uses it.

## What shipped
| Ticket | PR | Summary |
|---|---|---|
| Epic 10 acceptance | [#80](https://github.com/deysan/loopsnap/pull/80) | 20 scenarios |
| T-10.1 | [#81](https://github.com/deysan/loopsnap/pull/81) | `story` table, `stories.create` and `getStories`, hourly cleanup of expired stories and their photos |
| T-10.2 | [#82](https://github.com/deysan/loopsnap/pull/82) | Stories row with real data, upload dialog |
| T-10.3 | [#83](https://github.com/deysan/loopsnap/pull/83) | Viewer: slideshow, progress bars, buttons and arrow keys, pause under a mouse or a finger |
| Amended acceptance | [#85](https://github.com/deysan/loopsnap/pull/85) | A10.16–A10.20 changed after the epic had shipped: your product decision |
| T-10.4 | [#87](https://github.com/deysan/loopsnap/pull/87) | Pause only while the photo is held; the viewer closes after the last story |

## Demo
- `docs/tickets/assets/T-10.2-row-desktop.png`, `T-10.2-dialog-desktop.png`, `T-10.2-dialog-mobile-dark.png`.
- `docs/tickets/assets/T-10.3-viewer-desktop.png`, `T-10.3-viewer-mobile.png`.
- Locally: `pnpm --filter backend db:migrate` (new migration `0005_stories`), `pnpm dev`, sign in, press the plus on "Your story", then press the picture.

## Deviations from the course
- Expired stories and their photos are deleted. The course only hides them.
- A story accepts only a photo that its user uploaded. The course accepts any text.
- "Your story" always opens the user's own stories. In the course it opens whichever group the server sent first.
- The slideshow pauses while the photo is held with the primary mouse button or a finger, answers to the arrow keys, and waits until a photo has loaded.
- The viewer closes after the last story. The course starts again from the first.
- A failed upload is shown and the photo is kept. The course writes it to the console.

## Quality
- Tests at the end of the epic: backend 365 (unit and integration), web 378, shared contract 77, scripts 312. End to end: 120 tests, all passing. In T-10.3 one of them (A7.10) passed only with one worker, as in CI (see Retro); in T-10.4 all passed in two parallel parts with one worker each.
- CI status: green on PRs #81, #82 and #83, each on the first run. T-10.4 merges only when its CI is green (#87).
- Not checked: holding a finger on a real phone. It was checked with real touch input in Chromium.
- Open follow-ups:
  - T-12.1: a way to pause the slideshow for keyboard and screen reader users (WCAG 2.2.2).
  - T-12.3: a limit on the number of groups in the row. The feed now shares a request with the stories and waits for the slower of the two.
  - T-F.5: local Playwright workers, and servers that outlive an agent's session.

## Cost
$0. No cloud or AI calls; no new recurring cost.

## Agent process
- Tickets (by lane): 3 full, 1 light (T-10.4).
- Acceptance scenarios: 20 total, 20 passing (A10.6 by hand). After approval 7 changed, in #85, which you merged: A10.16–A10.20 expect the new behaviour; A10.14 and A10.15 expect the same, but their tests hold the photo.
- Review rounds: 5 in total (T-10.1 two, the others one); findings 0 blocker / 1 major / 8 minor / 3 nit. Second reviews: `/security-review` on T-10.1 and T-10.2, 0 findings.
- Rescue interventions: 1 (T-10.3: backend processes left by earlier agent sessions held port 4000, and the human had to allow stopping them).
- Learning interventions: 0.

## Retro
| Rescue intervention or repeated finding | Root cause | Fix (guard, CI check, skill edit, roadmap change) | PR |
|---|---|---|---|
| Leftover backends held port 4000 (T-10.1 worked around them, T-10.3 needed the human) | Agent sessions started servers and did not stop them | Proposed: the skills that start servers stop them at the end, by process id. In T-F.5, because it changes `.claude/` | [#83](https://github.com/deysan/loopsnap/pull/83) (roadmap) |
| A connection lost during a transaction would have crashed the backend (T-10.1, review, major) | `pg-pool` stops listening for errors while a client is in use | A listener on every client, with a test against a real server | [#81](https://github.com/deysan/loopsnap/pull/81) |
| Tests that could not fail, or failed by chance, around the focus (T-10.2 review, T-10.3) | jsdom and the dialog move the focus differently, or later, than the test assumed | The tests wait for the focus, and were checked by breaking the code they guard | [#82](https://github.com/deysan/loopsnap/pull/82), [#83](https://github.com/deysan/loopsnap/pull/83) |
| A7.10 failed once locally (T-10.3) | Three local workers share one feed, and other tests' posts pushed its post off the screen; CI uses one worker | Follow-up in T-F.5 | [#83](https://github.com/deysan/loopsnap/pull/83) (roadmap) |
| Guard false positives, once per ticket | Commands that named something protected next to something harmless | None: known and accepted (Epic 8 decision) | — |

- Autonomy: keep HIGH. The one rescue was about leftover processes, not about the product; the one major was found by the review and fixed before the merge.

## Learning notes
- `docs/learning/T-10.1-stories-backend.md`
- `docs/learning/T-10.2-stories-ui.md`
- `docs/learning/T-10.3-story-viewer.md`
- `docs/learning/T-10.4-viewer-hold-and-close.md`

## Decision needed
Epic 11 (followers and profiles) cannot start before its acceptance scenarios are written and merged by you. They must be written in a separate session: run `write-acceptance` for Epic 11 there. Then reply "continue".
