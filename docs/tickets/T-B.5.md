# T-B.5 — Media pipeline

Status: todo
Lane: full
Branch: feat/T-B.5-media-pipeline
PR: —
Learning note: docs/learning/T-B.5-media-pipeline.md

## Roadmap entry
- ffmpeg: MP4 (H.264, `faststart`, muted) for the feed, GIF with a generated palette (`palettegen` + `paletteuse`, about 12 fps, 480 px wide, infinite loop) for download, JPEG poster. Optional boomerang loop for a seamless seam.
- Size budget: GIF under 8 MB, MP4 under 2 MB; reject or downscale above it. Store through `StorageProvider`.
- Tests run the pipeline on tiny fixtures. The Docker image of the worker with ffmpeg is part of T-B.10 (decided by the human on 2026-12-30).
- Delete `scripts/spike/motion/`, but only after the live check of T-B.3 has passed. Take over `measure.mjs` first if the check of the seam needs it.
- **Follow-up of T-B.1** ([ADR 0011](adr/0011-motion-video-provider.md)), without paid clips (see the decision at the top of this epic):
  - Shape: Omni makes only 9:16 and 16:9. Fill a square or 4:5 photo up to the nearer of the two before the request, and cut the filling off afterwards (AB.24). Test the geometry with ffmpeg: a filled photo becomes a clip, and after the cut the clip has the shape of the photo and nothing of the filling.
  - Seam: the end frame does not guarantee a good loop. Blend the end into the start, and refuse a clip with a hard cut. The measure of the spike finds H3's cut, but not the one in Omni's coffee clip, and it gives high numbers for a good clip (Omni's lake), so set its limit on all saved clips.
  - **Fixtures and the limit** (decided by the human on 2026-12-30):
    - Small copies of three clips go into the repo: coffee H3, coffee Omni and cat Omni, without sound and metadata, with their source and licence next to them (`docs/tickets/T-B.1.md`). Not the lake: nobody has confirmed the licence of its photo. Test its case, a good clip with high numbers, with generated frames.
    - The limit for a hard cut is set on all original saved clips, also the lake. The small copies test only "refused" or "accepted", because shrinking a clip changes its numbers.
  - **A refused clip** (decided by the human on 2026-12-30): the loop fails with a reason of its own, keeps its bill in the global budget and is never sent again by itself. It does not count for the user's 3 loops, like every failed loop (Q2 in `epic-b.md`).
  - Remove the sound track, and encode every clip again: three of four Omni clips were over 2 MB.
- **Follow-up of T-B.3**: the text of `custom_prompt` goes to the model unchanged, so it does not ask for a still camera, which the filling needs. The seam of an ffmpeg loop is clean, but encoding very small clips makes the first frame visibly different from the last: check the seam after encoding again.
- **Follow-up of T-B.4**: the GIF and the still picture that `LoopFiles` stores are only stand-ins, made from the photo. Make them from the clip, before T-B.6 lets users create loops.
- **Follow-up of the live check of T-B.3**: with "Subtle motion" Omni added a bird that is not in the photo. It flies in and leaves before the end, so the seam is fine, but the style must not invent things. Add to the prompts of the preset styles ("Subtle motion", "Water and sky") that nothing new appears. The user's own text in "Custom prompt" stays as it is.
- **Unproven with the real model after this ticket.** Say so in the ticket file and in ADR 0011; the showcase clips (T-B.7) are the check:
  - what Omni does with a filled photo: whether things move in from the filling or out into it, and whether the camera stays still;
  - whether "nothing new appears" keeps birds and other things out;
  - whether the blended seam looks good, and the limit for a hard cut is right, on clips that were not used to set it.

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
