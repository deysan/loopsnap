# T-B.8 — Safety

Status: todo
Lane: full
Branch: feat/T-B.8-safety
PR: —
Learning note: docs/learning/T-B.8-safety.md

## Roadmap entry
- Moderate the input image and prompt before calling the paid provider and record the result; clear refusal messages; label AI content; rate limit; a report link.
- **Decided by the human on 2026-12-31** ([ADR 0014](adr/0014-motion-safety-check.md); scenarios AB.26 to AB.29 and AB.37 to AB.39):
  - **Check**: the OpenAI Moderation API (`omni-moderation-latest`) checks the photo and the prompt before a loop with a fal style. It is free. Its gaps are in the ADR: in photos it does not look for sexual content with minors, hate, harassment or illicit content, and suspected child abuse material must not be sent to it. "Slow zoom" and "Parallax" are not checked and need no consent. Tests and CI use a fake check; the real key is the human's job.
  - **Consent**: a new version of the text names fal, Google and OpenAI, so everybody is asked again. It has the line "I have the right to use the photos I animate, and the people in them agree." as text that belongs to "Agree", not as a second checkbox. The checkbox "I am 18 or older" stays.
  - **Taking the consent back**: a part "Motion" in the settings of the user's own profile, with a confirmation (`animations.withdrawConsent`). Afterwards the fal styles ask again. Loops that are being made, wait or are shared stay. The page says that photos already sent cannot be called back.
  - **Attempts**: the limit counts requests for every style, also the free ones. An attempt is a request that passed all the earlier reasons for a refusal; it still counts when the check refuses it or is down.
- **Follow-up of T-B.6**: the limit of 10 attempts in 10 minutes goes into `AnimationsService.request` after "no loops left today" and before the budget (`epic-b.md`, "What counts as an attempt"). A refused request rolls its transaction back today, so an attempt that must be counted has to be stored in another way. Until then, many requests of one user at once can hold all connections of the pool for a moment.
- **Follow-up of T-B.1**: expect refusals of photos with children in the EEA, Switzerland and the UK, and of some recognizable people. Say honestly in the consent that we do not know how long Google keeps a photo that comes through fal.
- **Follow-up of T-B.7** (review round 3, three minor findings, read in the code and not reproduced). They are in the UI that this ticket changes anyway:
  - `use-create-post.ts`, `hasOtherDraft`: with two filled drafts and an open loop from another tab, nothing leads to the draft that is not on screen until that loop is over. Hide "Show other photo" only when the open loop belongs to the other draft, and click it in the test "asks before a loop from another tab takes the place of a photo".
  - `use-create-post.ts`: when a loop expires, or is discarded in another tab, while its preview is on screen, the preview turns into the Motion step without a message. Go to the photo with "The loop is no longer kept", as at the next opening. Test it with a loop that expires and a window that gets the focus back.
  - `loop-player.tsx`: on a phone in landscape a loop in the feed is higher than two windows, so half of it is never in view and it does not start by itself ("Play loop" works). Also count a loop that fills half of the height of the window.
- **Follow-up of T-B.7**: scan the question "Drop your other photo?" with axe in both themes; no test opens it for that.
- **Follow-up of T-B.7**, ideas that no scenario asks for, so the human decides first: a message outside the dialog when a loop is ready, and pausing the loops of the feed while a dialog lies on top of it.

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
