# Epic 9 report — Comments

A signed-in user opens the comments of a post in the feed, reads them, adds one, and deletes their own after a confirmation. The count under the post follows without a page load. A comment that cannot be sent stays in the field. This also closes the Epic 7–9 gate: users have a profile picture, like posts and comment on them.

## What shipped
| Ticket | PR | Summary |
|---|---|---|
| Epic 9 acceptance | [#73](https://github.com/deysan/loopsnap/pull/73) | 17 scenarios |
| Convention | [#74](https://github.com/deysan/loopsnap/pull/74) | Permanent deletes ask for a confirmation in a dialog (decided by the human) |
| T-9.1 | [#75](https://github.com/deysan/loopsnap/pull/75) | `comment` table, `comments.create`, `findByPostId` and `delete`, comment count in SQL |
| T-9.2 | [#76](https://github.com/deysan/loopsnap/pull/76) | `@repo/trpc` compiled to ESM, live reload in development ([ADR 0008](../adr/0008-shared-package-build.md)) |
| T-9.3 | [#77](https://github.com/deysan/loopsnap/pull/77) | Comments section, form and delete dialog; captions PostgreSQL refuses answer 400 |

## Demo
- `docs/tickets/assets/T-9.3-comments-desktop.png`, `T-9.3-comments-mobile-dark.png`, `T-9.3-delete-dialog.png`.
- Locally: `pnpm --filter backend db:migrate` (new migration `0004_comments`), `pnpm dev`, sign in, press the speech bubble on a post.

## Deviations from the course
- Deleting asks first, and only the author sees the button. The course deletes at once and shows the button on every comment.
- Comments are trimmed and have at most 2,200 characters. The course refuses only an empty text.
- Deleting someone else's comment, or commenting on an unknown post, answers 404. The course answers 200 and 500.
- Failures are shown and announced, and the text is kept. The course empties the field and says nothing.
- The shared package is compiled to ESM, not CommonJS, without the course's fork of `nestjs-trpc`.

## Quality
- Tests at the end of the epic: backend 340 (unit and integration), web 331, shared contract 69, scripts 312; full e2e 101 / 101.
- CI status: green on PR #77; the run on `main` after it failed on an older test with a race (see Retro).
- Open follow-ups:
  - T-12.3: load comments in pages. The count then has to come from the server, not from the length of the list.
  - T-12.3: "Try again" in the feed drops the keyboard focus.
  - T-F.5: two gaps in the development setup, found in T-9.2.

## Cost
$0. No cloud or AI calls; no new recurring cost.

## Agent process
- Tickets (by lane): 3 full.
- Acceptance scenarios: 17 total, 17 passing, 0 changed after approval.
- Review rounds: 3 in total (one per ticket); findings 0 blocker / 0 major / 5 minor / 4 nit. Second reviews: `/security-review` on T-9.1, 0 findings.
- Rescue interventions: 0.
- Learning interventions: 0.

## Retro
| Rescue intervention or repeated finding | Root cause | Fix (guard, CI check, skill edit, roadmap change) | PR |
|---|---|---|---|
| JavaScript and PostgreSQL disagree on what a blank text is (T-9.1, review) | Each side has its own rule | One shared `requiredText` for captions and comments, with tests | [#77](https://github.com/deysan/loopsnap/pull/77) |
| A9.17 failed on the contrast of the red button (T-9.3) | The UI kit's `destructive` variant puts red text on pale red | The dialog has a solid button. If a second delete button appears, change the variant itself | [#77](https://github.com/deysan/loopsnap/pull/77) |
| Five web tests timed out once (T-9.3) | The agent ran two dev servers next to the full test suite | None needed: stop the servers before the full run | — |
| CI failed on `main` after the merge of T-9.3, green on its PR: a focus test of T-4.3 looked before the focus was back | The test waited only for the alert, and the focus comes back in an effect just after that render | The test waits for the focus. The app was right | [#79](https://github.com/deysan/loopsnap/pull/79) |
| Guard false positives, 4 times | Commands that read or ran something protected and wrote other files in the same line | None: known and accepted (Epic 8 decision); the commands were split | — |

- Autonomy: keep HIGH. 0 rescue interventions, no blocker or major findings; the agent merged all three tickets.

## Learning notes
- `docs/learning/T-9.1-comments-backend.md`
- `docs/learning/T-9.2-compiled-package.md`
- `docs/learning/T-9.3-comments-ui.md`

## Decision needed
Epic 10 (stories) cannot start before its acceptance scenarios are written and merged by you. They must be written in a separate session: run `write-acceptance` for Epic 10 there. Then reply "continue".
