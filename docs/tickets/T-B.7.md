# T-B.7 — UI

Status: todo
Lane: full
Branch: feat/T-B.7-ui
PR: —
Learning note: docs/learning/T-B.7-ui.md

## Roadmap entry
- "Animate" step in the create-post dialog: style presets (subtle motion, slow zoom, parallax, water and sky, custom prompt), progress, preview, publish or discard.
- Feed and post modal play `<video autoPlay muted loop playsInline>` with a poster; "Download GIF"; an "AI-generated" badge.
- **Follow-up of T-B.1**: build the consent dialog before the first loop with a fal style (the decision is in the follow-up under T-B.1; none for "Slow zoom" and "Parallax"), be ready for a wait of about a minute with Omni, and show which styles are not available while the fal styles are switched off (T-B.6).
- **Follow-up of T-B.6**, how to use the API:
  - Poll `animations.get` until a final status. To find the open loop after a reload, read the first entry of `animations.list`.
  - After any refusal of `animations.create`, show its message and read `animations.limits` again. 428 opens the consent dialog. 409 from `animations.consent` means that the text on the page is out of date.
  - When the answer to a share is lost, the next try gets 409. Then read the loop: `closedReason: 'shared'` means that the post exists.
- **Follow-up of T-B.5**: `gif_key` is `<id>.gif`, so the file name with "ai-generated" (AB.23) has to come from the download.
- e2e with the `mock` provider: upload → animate → publish → video visible in the feed.
- **Showcase clips, after this ticket** (decided by the human on 2026-12-30; the human makes them, no agent and no driver step): a few clips for the portfolio, made in the app with the real provider, for about $4 in total, some from square and 4:5 photos. They are also the real check of the points that T-B.5 leaves unproven; write the result into ADR 0011. If square photos look bad, H3 for them is the fallback.
  - **Follow-up of T-B.5** (second review, finding 2): look for quick flashes in these clips, too. Two of them within a few frames hide each other from the check for a hard cut (ADR 0011).
  - $4 is about 14 Omni clips at $0.27. The global budget of $1 a day and the 3 loops per user stop that on the first day, so raise both settings for this run, or spread it over some days.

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
