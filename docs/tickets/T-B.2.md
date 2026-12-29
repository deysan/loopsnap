# T-B.2 — Data model and contracts

Status: todo
Lane: full
Branch: feat/T-B.2-data-model-and-contracts
PR: —
Learning note: docs/learning/T-B.2-data-model-and-contracts.md

## Roadmap entry
- `animation` table: id, user, source image key, preset, prompt, provider, provider job id, status (`queued`, `processing`, `succeeded`, `failed`, `canceled`), error, MP4 key, GIF key, poster key, cost, timings. `post.media_type` (`image` | `animation`) and a link to the animation.
- Zod schemas and types in `@repo/trpc/schemas`. Migrations with indexes on `(user_id, created_at)` and `status`.
- **Follow-up of T-B.1**: store the model as well as the provider (Omni and H3 are both fal), and two costs: the reserved highest price and the bill, which is empty while it is unknown. Store for each user the date of the consent to the fal styles. Store the version of the consent text together with the date.
- **Follow-up of the Epic B scenarios** (`e2e/acceptance/epic-b.md`): the status does not say everything, so also store when the provider started (a canceled loop counts only after that, AB.4), when the loop was ready (the 24 hours start there, AB.31), and when and why it stopped waiting: shared, discarded or expired. A partial unique index allows each user one loop that is being made or waits (AB.15); it cannot look at the clock, so a new loop first closes an expired one. The row and its cost stay when the files are deleted, so the file keys can be empty again. One loop backs at most one post (unique link, AB.11). Index the source image key, because the file cleanup asks for it. Not here: T-B.8 adds the result of the safety check, what it needs to count attempts, and the table of reports (one per user and post), with its own migration.

## Course findings
<!-- analyze-lesson -->

## Plan
<!-- plan-ticket: Goal · Scope / Out of scope · Design · Tasks · Test plan · Acceptance criteria · Risks · Deviations from course -->

## For the human
<!-- only for `· you build` tickets: the parts the human writes, their files and tests, and pointers -->

## Verification (round 1)
<!-- verify-change: commands and results · acceptance criteria table · screenshots · verdict -->

## Review (round 1)
<!-- review-change: findings table · verdict -->

## Metrics
- Model:
- Second review (`/security-review` or `/code-review`, high-risk tickets only):
- Started / shipped:
- Review rounds:
- Findings (blocker / major / minor / nit):
- Acceptance scenarios run (passed / total):
- CI runs until green:
- Rescue interventions (count, reasons):
- Learning interventions (count, what):
