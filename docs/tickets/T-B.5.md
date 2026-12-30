# T-B.5 — Media pipeline

Status: shipped
Lane: full
Branch: feat/T-B.5-media-pipeline
PR: [#155](https://github.com/deysan/loopsnap/pull/155)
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

None: beyond the course.

## Plan

### Goal

Every loop that the worker finishes has three real files made from its clip: a small, silent MP4 in the shape of the photo that closes without a jump, a GIF to download, and a still picture. A clip with a hard cut is refused. The user sees nothing yet (T-B.6, T-B.7).

### Tried for this plan (2026-12-30, ffmpeg 7.1.6, nothing sent)

On the 14 paid clips of T-B.1, the 2 of the live check, and 12 clips of ffmpeg. The numbers are for the grey picture of 180 × 320, as in `measure.mjs`, comparing each step inside the clip with the three steps before and after it.

**The limit for a hard cut.** Over the 28 clips:

| Clip | Most sudden step inside | Times the steps around it |
|---|---|---|
| coffee H3 (the hard cut) | 2.51 % | **14.6** |
| lake Omni (good) | 0.30 % | 5.7 |
| Omni of the live check (good) | 0.31 % | 4.7 |
| coffee Omni (the small cut, which the blend hides) | 0.92 % | 1.9 |
| all other clips | up to 2.62 % (the zoom) | 3.1 at most |

So a clip is refused when one step is **at least 9 times** the steps around it **and at least 1 %**. Each number alone lies between the good and the bad clips; both together keep a tiny flicker in a still clip from being refused. Only one clip has a hard cut, so the limit is a careful guess and stays **unproven** for new clips.

**The blend.** The last 12 frames (0.5 s) fade out over the first 12, and the clip gets that much shorter: 72 or 73 frames become 60 (2.5 s). In the coffee clip of Omni the steam now fades instead of vanishing. Without the loss of encoding, the seam of the 4 clips tried is 1.0 to 2.0 times the steps around it. Before the blend, the lake had 7.9.

**Encoding.** `crf 18`. At 23 the first frame differs visibly more from the last one (person H3: 10.4 times the steps around it, against 4.7 at `crf 17`; in both cases under 0.35 % of the brightness). Sizes at `crf 17` to 20 are 0.5 to 1.4 MB. The GIFs (480 px, 12 fps) have 1.8 to 4.2 MB. Pure noise, the worst case, is over both limits, so the smaller steps below are needed.

**Shape.** Eleven shapes from 1:50 to 50:1, each put into a frame with a magenta filling, encoded, cropped and scaled: no magenta left. This needs the shape of the *photo* and a border of 2 pixels cut off on each side; with the rounded size of the clip, magenta stayed at the edge of 1333 × 777.

**Colours.** H3 writes no colour tags. Read as BT.601, which is what ffmpeg assumes, the first frame of the coffee clip is nearer to the photo (5.3 against 8.1 for BT.709). Omni tags its clips as BT.601. So the input needs no option, and the output is converted to BT.709 with tags, like the recipes of T-B.3.

**Time.** About 1.2 s for the MP4 and under 1 s for the GIF, on 6 cores.

### Scope / Out of scope

In: the pipeline, the check for a hard cut, the filling for Omni, the refused clip in the worker, the prompts, the fixtures, and deleting `scripts/spike/motion/`.

Out:
- Creating loops, limits, budget: T-B.6. Playing and downloading: T-B.7. The worker image with ffmpeg: T-B.10.
- The optional boomerang: steam and water would run backwards (ADR 0011), and the blend closes the loop.
- Filling photos for H3: it answered in about the shape of our photo. ADR 0011 keeps H3 as the fallback for photos that look bad with Omni.
- Any paid request.

### Design

No change of data, API or settings. All paths are in `apps/backend/src/animations/`.

| File | What it does |
|---|---|
| `media/loop-media.ts` | `LoopMedia.make(clip, photo, { isLoop }, signal)` → `{ mp4, gif, poster }`. Runs ffmpeg through `RunFfmpeg` in a folder of its own, which it always deletes. One clip at a time in each worker, because encoding takes all cores and 5 loops of fal can finish together. Each ffmpeg call may take 60 s |
| `media/media-recipes.ts` | The arguments of the ffmpeg calls. Pure functions |
| `media/measure-loop.ts` | From `measure.mjs`, only what is needed: `difference`, `findHardCut(frames)`, with the two limits as constants |
| `media/ai-mark.ts` | The mark "AI" as a small picture: drawn as lines in SVG and rendered by sharp, so it needs no font on the server |
| `providers/fill-frame.ts` | `fillFrame(photo, isWide)`: the photo in the middle of 720 × 1280 or 1280 × 720 |
| `worker/loop-files.ts` | Calls `LoopMedia` and stores the three files under the same keys as today |

`ClipRefusedError` (in `loop-media.ts`) has a `reason`: `hard_cut`, `too_short` or `too_large`.

#### What happens with a clip

```mermaid
flowchart TD
  C[clip of the provider] --> L{closes and has the shape already?}
  L -- "yes: ffmpeg" --> E
  L -- "no: fal, mock" --> S["cut to the shape of the photo, 24 fps"]
  S --> M{hard cut or too short?}
  M -- yes --> X[refused]
  M -- no --> B[blend the end into the start]
  B --> E["MP4: H.264, crf 18, faststart, no sound, no metadata"]
  E --> G["GIF: 12 fps, own palette, mark AI"]
  E --> P["still picture: first frame, JPEG"]
```

1. **Which clips.** `AnimationProvider` gets `readonly makesLoops: boolean`: the clip has the shape of the photo and closes. `ffmpeg` says yes: a blend would only make a double image, and a crop would make it softer. `fal` and `mock` say no, so tests with the mock take the whole way.
2. **Size.** Always `clipSize(photo)`, as for the clips of ffmpeg: at most 720 × 1280, even sides, small photos are scaled up. A clip of fal or the mock is cropped in the middle to the shape of the photo, 2 pixels inside its edge (at least 32 pixels, as in `clipSize`), then scaled. That one rule serves a filled clip of Omni, a clip of H3 and the mock, so nobody has to remember whether the photo was filled.
3. **Check.** ffmpeg writes the grey frames of the cropped clip to a file. The check comes before the blend, because the limit was set on clips without it, and the blend can hide a cut. The seam itself is not checked: the blend replaces it. The frames also give the length.
4. **Length.** 2 to 4 seconds (AB.24) after the blend: under 48 frames is `too_short`, and at most 96 are used. The number of frames is even, so that the GIF with every second frame closes, too.
5. **MP4 under 2 MB.** `crf 18`; when it is too big `crf 26`; then `crf 32` at half the width and height. Still too big: `too_large`. `-map_metadata -1 -map_chapters -1 -an`.
6. **GIF under 8 MB.** From the finished MP4: at most 480 pixels wide, never scaled up, `palettegen` + `paletteuse`, repeats for ever. Too big: at most 360, then 240 wide. Then `too_large`.
7. **The mark "AI"** is in the lower right corner of every picture of the GIF, white on a dark, rounded plate, so it can be read on light and dark photos. 44 × 28 pixels at a width of 480, and smaller with it, at most a third of the shorter side. The MP4 and the still picture have none (Q5).
8. **The still picture** is the first frame of the finished MP4, so the feed does not jump when the video starts.

"Under 2 MB" and "under 8 MB" are 2,000,000 and 8,000,000 bytes, the stricter reading.

#### The filling

Only for a model with a fixed frame: `FalModel` gets `hasFixedFrame` (Omni yes, H3 no). `inputOf` in the fal adapter then sends the filled picture as first and last frame. The nearer shape is 9:16 for a square or tall photo and 16:9 for a wide one, as `isWide` decides today.

The filling is the photo, mirrored outwards at its edges and blurred: it goes on without a hard line and has no second copy of the subject. The photo itself stays sharp and gets exactly the rectangle `clipSize(photo, frame)`. A photo that already has the shape of the frame is sent as today.

#### A refused clip

`LoopRunner.finish` gets a `ClipRefusedError` from `files.save` and ends the loop with `end(loop, reason, { billedCostUsd })`:
- `failed` with the reason of its own, and the bill stored. Without a bill the reserved price stays. So it counts in the global budget, and not for the user's 3 loops.
- The run ends well, so the queue does not repeat it, and nothing is sent again.
- It counts in the warning "3 of the last 5 loops of a model failed", which is what the human should learn.

Any other error (ffmpeg is missing or fails, the disk is full) is not the fault of the clip as far as we know: the run fails with a short code, and the queue repeats it. The next run fetches the same clip again, which is free. When the retries run out, the loop ends as `gave_up`, as today. The output of ffmpeg goes only to the log, never to the queue.

**Stopping**: the signal of the run also ends ffmpeg. The next worker fetches the clip again.

#### Prompts

"Subtle motion" and "Water and sky" also say: "Nothing new appears in the picture: no new people, animals or objects." It comes before "The camera does not move." A user's own text is not changed. So it does not ask for a still camera either, although the filling needs one (see Risks).

### Tasks

- [x] Prompts of the two preset styles, with the unit test of the texts (and that the user's own text stays as it is).
- [x] `measure-loop.ts` with unit tests: the cases of `measure.test.mjs` that still apply, both limits at their edges, a generated good clip with high numbers like the lake (6 times, but 0.3 %), a cut in the first and in the last frames, a clip without movement.
- [x] Fixtures: `apps/backend/test/fixtures/motion/` with coffee H3, coffee Omni and cat Omni at 180 pixels wide (14 to 40 KB each), without sound and metadata, and a `README.md` with the source, the licence (CC0 photos, commercial use of the clips; `docs/tickets/T-B.1.md`) and the command that made them.
- [x] `fillFrame` and `hasFixedFrame`, used by the fal adapter. Unit tests: size and place of the photo for square, 4:5, 3:2 and extreme shapes, no change for 9:16; the fake fal server gets a filled picture as first and last frame for Omni and an unfilled one for H3.
- [x] `media-recipes.ts` and `LoopMedia` for the MP4 and the still picture: crop, check, blend, encoding, size steps, time limit, one at a time, deleted folder. `makesLoops` in the interface, the adapters and the contract tests. Unit tests with a fake `RunFfmpeg`.
- [x] The GIF with its palette, its size steps and the mark "AI", with tests.
- [x] `test/loop-media.int.test.ts` with ffmpeg in its container: the integration tests of the test plan.
- [x] `LoopFiles` stores the three real files, and `worker.module.ts` creates `LoopMedia`. The stand-ins are gone. The existing worker tests get a fake `LoopMedia`, so they do not become slower; one test in `loop-runner.int.test.ts` uses the real one.
- [x] The refused clip in `LoopRunner`, and the errors that the queue repeats, with integration tests that count the requests at the fake fal server.
- [x] Delete `scripts/spike/motion/`, and correct the places that point to it (`live-check/ledger.ts`, ADR 0011, the learning note of T-B.1).
- [x] Docs: `architecture.md` (Motion: the files, the refused clip, the filling, `makesLoops`), ADR 0011 (what was built, the limits, the three unproven points), `stack.md` and the README (the worker now needs ffmpeg for every loop, also with `mock`), and the follow-ups below in the roadmap.

**Changed while coding** (small, and why):
- The mark "AI" is at most a third of the width *and* of the height, not of the shorter side, and at least 22 × 14 pixels where that leaves room. Otherwise it had 3 × 2 pixels on a very narrow GIF, and nobody could read it.
- The GIF uses ordered dithering (`bayer`). The default noise changes with every frame and made the files up to twice as big (4.3 against 2.2 MB for the lake).
- The steps next to a possible cut are only those inside the clip, without the seam, because the seam says nothing about the movement. The decision is the same for all saved clips.
- `makesLoops` is checked in `animation-providers.test.ts`, not in the contract: the contract cannot look into a clip without ffmpeg. That a clip of ffmpeg closes and has the shape of the photo is in `ffmpeg-animation.int.test.ts`.
- The smallest fixture has 12 KB, not 14.

### Test plan

No test sends anything to a provider. ffmpeg runs in the container of T-B.3, because the CI runners have none.

Unit: `measure-loop`, `fillFrame`, the recipes, the prompts, `ai-mark`; `LoopMedia` with a fake ffmpeg:
- an MP4 or a GIF that is too big gets the next step, and `too_large` after the last one;
- two clips at once run one after the other, also when the first one fails;
- the folder is gone after a success, a refusal, a failure and an abort;
- an ffmpeg that hangs is ended after the time limit.

Integration, `loop-media.int.test.ts`:
- **Fixtures**: coffee H3 is refused as `hard_cut`; coffee Omni and cat Omni are accepted.
- **Good clip with high numbers**: generated frames like the lake are accepted.
- **Seam**: after the blend and the encoding, the step from the last frame to the first is like the ones around it, for a generated clip that does not close. Small clips are encoded without loss for this, as in `ffmpeg-animation.int.test.ts`; one clip in full size has the real quality.
- **Clips of ffmpeg**: "Slow zoom" still closes after the second encoding, keeps its 72 frames and is not blended.
- **Shape**: square, 4:5, 3:2, 16:9, 1333 × 777 and extremely wide. The filled photo becomes a clip; after the pipeline it has the shape of the photo and nothing of the filling. The filling is magenta here, so that every trace of it shows. The same with the real `fillFrame`: the corners of the photo are in the corners of the clip.
- **Files**: one H.264 stream and no sound from a clip that has sound; `faststart` (`moov` before `mdat`); BT.709 tags and the colours of the photo; no metadata from a clip that carries a title and a GPS position; the first frame of the MP4 is the still picture; the GIF has more than one picture, repeats for ever, is at most 480 wide and has the mark in every picture, on a light and on a dark clip, and the MP4 has none.
- **Length**: a clip of 1 second is `too_short`, one of 6 seconds gets at most 4.
- **Broken file**: an MP4 that ffmpeg cannot read is an error that the queue repeats, not a refusal.

Integration, worker:
- a refused clip of fal: one request, `failed` with `hard_cut`, the bill stored, no files, and a second run of the same job sends nothing; the same without a bill keeps the reserved price;
- ffmpeg fails once: the next run fetches the clip again, one request in all, `succeeded`;
- canceled while the files are made: `canceled`, no files;
- stopped while the files are made: the next worker finishes the loop with the same job id.

By hand in `verify-change`: a temporary test runs the pipeline on all 16 saved paid clips. Only coffee H3 is refused, all sizes are under the limits, and the verifier looks at the seams of coffee, cat and lake.

### Acceptance criteria

1. The MP4 is H.264 with `faststart`, has no sound track, lasts 2 to 4 seconds and is smaller than 2 MB.
2. The GIF has its own palette, about 12 fps, at most 480 pixels width, repeats for ever and is smaller than 8 MB. Every picture has the mark "AI" in a corner; the MP4 and the still picture have none.
3. The still picture is a JPEG of the first frame of the MP4.
4. What is too big is made smaller; what is still too big is refused.
5. All three files have the shape of the photo and are not stretched, for tall, wide, square, 4:5 and very small photos, and show nothing of the filling.
6. Omni gets a square or 4:5 photo filled up to 9:16, and a 3:2 photo to 16:9; H3 gets the photo unchanged.
7. The end is blended into the start for clips of fal and the mock, and the seam is still clean after encoding. A clip of ffmpeg is not blended.
8. Of all original saved clips only coffee H3 is refused. The small copies give the same: coffee H3 refused, coffee Omni and cat Omni accepted.
9. A refused clip fails with a reason of its own, keeps its bill or its reserved price, is never sent again, and leaves no files.
10. An error that is not the clip's fault is tried again without a second paid request.
11. None of the files has metadata of the photo or the clip, or the user's prompt.
12. The preset styles ask that nothing new appears. The user's own text reaches the model unchanged.
13. The three fixtures are in the repo with their source and licence. The lake is not.
14. `scripts/spike/motion/` is gone, and nothing points to it as if it existed.
15. ADR 0011 and this file name what is unproven with the real model.
16. No paid request was made, and no file with a code owner changed.

**Epic B scenarios**: this ticket makes none of them pass; they need the UI of T-B.7. It prepares AB.23 (the GIF: criterion 2; its file name with "ai-generated" and the download are left to T-B.7) and AB.24 (criteria 1, 5 and 11). There is no `epic-b.spec.ts` yet.

### Risks

- **Unproven with the real model**; the showcase clips after T-B.7 are the check:
  - what Omni does with a filled photo: whether things move in from the filling or out into it, and whether the camera stays still;
  - whether "nothing new appears" keeps birds and other things out;
  - whether the blended seam looks good, and the limit for a hard cut is right, on clips that were not used to set it.
- **A custom prompt can move the camera**, because its text is not changed. With a square or 4:5 photo the filling could then come into the picture. If the showcase clips show it, the human decides: H3 for these photos, or a fixed sentence after the user's text.
- **A small cut stays unnoticed**, like the one in Omni's coffee clip. The blend hides it only in the last half second.
- **Two quick flashes stay unnoticed** (second review, finding 2): three or more hard cuts within a few frames hide each other. The rule that finds them also refuses good clips with one quick movement, so the check stays as it is (ADR 0011).
- **A good clip with very few pictures can be refused**: when every picture is shown four times or more (6 a second or fewer). None of the saved clips is like that.
- **A good clip is refused** when the limit is wrong: the user loses the wait, we lose about $0.26. The warning after 3 of 5 failures shows it.
- **Paid clips and ffmpeg**: a worker without ffmpeg would pay for clips and then fail them. T-B.10 builds the image with it; until then only the human turns `real` on.
- **Going back**: revert the PR. No data changes, and no user has a loop yet.

High risk: yes, Motion cost control. The ticket changes the paid request (the picture that is sent) and decides about paid clips, so it needs the second review.

### Deviations from course

None: the course has no Motion.

### Assumptions and follow-ups

- **The mark "AI" is built here**, although the roadmap does not list it for this ticket: the human decided it (Q5, AB.23), and the GIF is made only here.
- The blend of 0.5 s, the size steps and the 24 fps are constants, chosen from the saved clips.
- **For T-B.6** (goes into the roadmap): every loop now needs ffmpeg, also with the mock. The CI runners have none, so the job `checks` must install it before a scenario can make a loop. `.github/workflows/` has a code owner, and the human has to push that change.
- **For T-B.7** (goes into the roadmap): `gif_key` is `<id>.gif`, so the name "ai-generated" has to come from the download.

## For the human
<!-- only for `· you build` tickets: the parts the human writes, their files and tests, and pointers -->

## Review (round 1)
<!-- review-change: findings table · verdict -->

## Verification (round 1)

On 2026-12-30, commit `0c82ca0`. The branch has everything from `origin/main`.

### Commands

| Check | Result |
|---|---|
| `pnpm lint`, `pnpm lint:root` | ✅ 8 of 8 tasks (6 from the Turbo cache); the root files are clean |
| `pnpm check-types` | ✅ 6 of 6 tasks (4 from the cache) |
| `pnpm test` | ✅ backend 1033, `@repo/scripts` 887, both run now; web 496 and `@repo/trpc` 185 from the cache |
| `pnpm build` | ✅ 4 of 4 tasks (3 from the cache) |
| `node scripts/ci/guards.mjs`, `pnpm format:check` | ✅ 54 files, no violation, no warning |
| Migrations, `db:generate` | not due: no schema and no migration changed |
| `pnpm test:e2e` | not run, not due: no UI, auth, upload or other user flow changed. Of the changed code the API process loads only `fal-models.ts` (followed the imports from `main.ts`), and nothing can start a loop before T-B.6. CI runs the suite on the PR |
| `node scripts/check-dev.mjs` (A2.3), A2.2 | not due: no `dev` script, `turbo.json` or `docker-compose.yml` changed |
| UI smoke test | not due: no UI |
| Scan of the diff | ✅ no secret, no new `any`, no disabled check, no env file except the example, no file with a code owner, `e2e/acceptance` unchanged |

### By hand, with temporary tests (deleted again)

**All 16 saved paid clips** through the real `LoopMedia`, with ffmpeg 7.1.6 of the sandbox. Only `coffee-h3-8` was refused (`hard_cut`, after frame 62). The other 15:
- MP4 0.26 to 1.18 MB, 60 frames; GIF 1.15 to 4.65 MB, 480 × 853, 30 pictures, repeats for ever.
- The seam is 0.09 to 0.90 % of the way from black to white. For 12 clips that is at most 2 times the biggest step around it. Three are above: lake Kling 2.8, cat Kling 2.6 and lake Omni 2.2. Their seams are all under 0.3 %, so this is a tiny step in a clip that hardly moves.
- I looked at the 4 frames before and after the seam of coffee, cat and lake (Omni): no jump. The steam fades, the tail of the cat goes on with a faint double edge, the lake looks the same. I saw single frames, not the playing video.
- The mark "AI" is easy to read in the GIF of the coffee clip.

**The size steps with a real ffmpeg** (the unit tests use a fake one):

| Clip | MP4 tries | Result |
|---|---|---|
| light noise | `crf` 18, 26 | MP4 0.62 MB, GIF 4.05 MB |
| medium noise | `crf` 18, 26, 32 at half size | 360 × 640, MP4 0.06 MB, GIF 1.22 MB |
| strong noise | `crf` 18, 26, 32 at half size | 360 × 640, MP4 0.44 MB, GIF 5.42 MB |
| photo of 6 × 6 | `crf` 18 | 720 × 720, MP4 0.76 MB, GIF 0.82 MB |

The smaller steps of the GIF and `too_large` did not come up with a real ffmpeg: only the unit tests cover them.

**The real `WorkerModule`** with its own `LoopMedia`, the mock provider and a real queue: `succeeded` after 2 seconds, three files stored, MP4 of 720 × 1280 with 60 frames, the prompt in none of them.

### Acceptance criteria

`media` is `loop-media.int.test.ts`, `runner` is `loop-runner.int.test.ts`; both use ffmpeg in its container where they need it.

| # | | Evidence |
|---|---|---|
| 1 | ✅ | `media`: "are an MP4 for the web", "is 4 seconds at most", "is as good in the full size and real quality"; the 15 clips above |
| 2 | ✅ | `media`: "are a GIF that repeats for ever", "has the mark "AI" in every picture" (light and dark); the palette is in `media-recipes.test.ts`; sizes above |
| 3 | ✅ | `media`: "are a still picture that is the first frame of the MP4" |
| 4 | ✅ | `loop-media.test.ts`: both size steps, and "refuses" with `too_large`; noise with a real ffmpeg above |
| 5 | ✅ | `media`: seven shapes without a trace of magenta, corners of four shapes, "does not get wider or narrower"; the 6 × 6 photo above |
| 6 | ✅ | `fal-animation.provider.test.ts`: "asks Omni for the nearest shape", "sends H3 a square photo as it is"; `fill-frame.test.ts` |
| 7 | ✅ | `media`: the three tests of "the seam"; the seams above |
| 8 | ✅ | The 16 originals above; `media`: "the clips of T-B.1" for the small copies |
| 9 | ✅ | `runner`: "a clip that is not good", with and without a bill: one request, no files, a second run sends nothing |
| 10 | ✅ | `runner`: "is not blamed when ffmpeg fails": one request, the clip fetched twice; "the worker can stop" |
| 11 | ✅ | `media`: "have no metadata" (title and GPS position in the clip); ffprobe on real results shows only the tags of the encoder; the prompt is not in the files of the worker above |
| 12 | ✅ | `fal-animation.provider.test.ts`: "asks for nothing new and a still camera", "does not change the user's own text" |
| 13 | ✅ | `test/fixtures/motion/`: three clips and a `README.md` with source and licence, no lake; ffprobe: one video stream each, no metadata of the source |
| 14 | ✅ | The folder is gone. The remaining mentions are tickets, the roadmap and the learning note of T-B.1, which says that the scripts are deleted |
| 15 | ✅ | ADR 0011, "Still unproven with the real model", and "Risks" here |
| 16 | ✅ | Both ledgers have no entry after the live check of T-B.3 (2026-12-30, 09:40), and the tests use a local fake of fal. No changed path is in `CODEOWNERS` |

### Acceptance scenarios

No scenario of Epic B names T-B.5 or an earlier ticket, and there is no `epic-b.spec.ts`, so none is due.

Verdict: **PASS**

## Review (round 1)

Headless reviewer with Read, Grep and Glob only.

Summary: I read the ticket, the verification, the commit list and the diff of all new and changed code, tests and docs. Of the deleted spike scripts I saw only the start; I searched for code that still refers to them and found none. I also read the full loop runner, loop store, worker, queue, wait-for-result, fal and ffmpeg adapters, recipes and ffmpeg runner. What I checked by reading: - Money: a refused clip ends as `failed` with its bill or reserved price, and the run ends well, so nothing is sent again. An ffmpeg error leaves the row in `processing` with its job id, so the next run only fetches the clip again. This also works after the time limit, because `waitForResult` asks at least once. - Cancel, stop and two workers: files are deleted only when the loop ended without a clip. The signal ends ffmpeg, the clips that wait do not start, and the temporary folder is always deleted. - The pipeline: the crop follows the shape of the photo with a border, the blend puts neighbouring source frames at the seam, the frame count is even, and the size steps end in `too_large`. - Privacy: ffmpeg output goes only to the log, the queue gets short codes, and metadata is removed. - The filling is used only for Omni, H3 still gets the photo as it is, and the user's own prompt is unchanged. - The tests cover the test plan and would fail if the behaviour broke. The changed-file list has no file under `e2e/acceptance` and no migration. There is no blocker and no major finding. The two minor findings can be fixed now or become follow-ups. What I could not check without running a command: the tests, lint, types and build (I rely on the verification of commit 0c82ca0); the real output of ffmpeg, so the seams, colours, sizes and the crop on real clips; the 16 saved paid clips, which are not in git; the content and metadata of the three binary fixtures; the two ledgers that show no paid request; and the CODEOWNERS match, which I took from the verification. What Omni does with a filled photo stays unproven, as the ticket and ADR 0011 say.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | minor | apps/backend/src/animations/worker/loop-runner.ts:135 | `start` says that everything that can fail for free comes before the claim. This ticket makes ffmpeg necessary for every fal loop, but nothing checks for it before the paid request. A worker with ANIMATION_PROVIDER=real and no ffmpeg in PATH submits and pays (up to $0.27), then fails with `ffmpeg_missing` in all 6 runs and ends the loop as `gave_up`. It repeats this for each loop until the budget is used up. After 3 failures `checkModel` also advises switching the model, which is the wrong cause. The ticket's Risks accept this until T-B.10, but the roadmap entry of T-B.10 lists only the image, not a check. | Check ffmpeg once when the worker starts (for example `ffmpeg -version` through the runner) and refuse to start without it, or check it before `store.claim`. If it is not done here, add it to T-B.10 in the roadmap as a follow-up. |
| 2 | minor | apps/backend/src/animations/media/measure-loop.ts:29 | Two hard cuts within three frames hide each other, because each one is in the other's `around`. With steps of 0.1, 0.1, 5, 5, 0.1, 0.1 % (one wrong frame that flashes up, or a cut away and back), both ratios are 1. `findHardCut` returns undefined, and the clip with a visible flash is accepted. No test covers this, and neither the ticket's Risks nor ADR 0011 names it. They mention only small cuts. | Either compare with a measure that one other outlier cannot raise (for example the second largest or the median of the six neighbours) and check the decision again on the 16 saved clips, or name the gap in ADR 0011 next to the unproven limit. |
| 3 | nit | docs/roadmap.md:553 | The roadmap still says that "Slow zoom" is in `scripts/spike/motion/local.mjs`, in the present tense. This branch deletes that file, and criterion 14 says that nothing points to the folder as if it existed. | Point to `apps/backend/src/animations/providers/ffmpeg-recipes.ts`, or say that the script was deleted in T-B.5. |
| 4 | nit | docs/tickets/T-B.5.md:230 | The follow-up for T-B.6 names the CI job `e2e` as the one that must install ffmpeg, but the roadmap entry made from it (docs/roadmap.md, under T-B.6) names the job `checks`. Whoever does T-B.6 finds two different answers. | Use the real name of the job in both places. |

High risk: yes — Motion cost control: the ticket changes the picture in the paid fal request and decides what happens to clips that are already paid for (refused, or fetched again). It needs the recorded second review before the merge.

Verdict: **APPROVE**. Findings (blocker / major / minor / nit): 0 / 0 / 2 / 2.

### Answers to round 1

1. **Fixed.** `LoopRunner.start` runs `ffmpeg -version` (`LoopMedia.checkFfmpeg`) before the claim, so without ffmpeg nothing is sent or paid, and the loop goes on when ffmpeg is back. Not at the start of the worker: then `pnpm dev` would stop on a machine without ffmpeg. Tests: `loop-runner.int.test.ts` → "without ffmpeg", `loop-media.test.ts` → "says whether ffmpeg starts". Left as it is: if the retries run out, the loop still counts in the warning that advises another model; the log also has `ffmpeg_missing`. This replaces the point "Paid clips and ffmpeg" under Risks.
2. **Fixed.** A step is compared with the second biggest of the steps around it, so two cuts no longer hide each other. That alone refused good clips that repeat frames near their start or end, so the window is now the eight nearest steps and moves inwards at the ends. Measured again on all 16 saved paid clips and 17 of ffmpeg: only coffee H3 is refused (17.3 times, 2.5 %); the highest good clip is cat Kling (5.6 times, 0.3 %). The limits stay. The table in the plan has the numbers of the old measure; ADR 0011 has the new ones. Tests: `measure-loop.test.ts` → "finds a wrong picture that flashes up", "finds nothing in a clip that shows every picture".
3. **Fixed.** The roadmap names `ffmpeg-recipes.ts` and says that the script was deleted.
4. **Fixed.** Both places say `checks`: that job runs the end-to-end tests in `ci.yml`.

## Verification (round 2)

On 2026-12-30, commits up to `96215ad`. The branch has everything from `origin/main`. Checked: what the answers to review round 1 changed (the check of ffmpeg before the claim, the new measure for a hard cut), and all automated tests.

### Commands

| Check | Result |
|---|---|
| `pnpm lint`, `pnpm lint:root` | ✅ 8 of 8 tasks (7 from the Turbo cache); the root files are clean |
| `pnpm check-types` | ✅ 6 of 6 tasks (5 from the cache); the backend again after the fix below |
| `pnpm test`, first run | ❌ backend 1039 of 1040: `loop-runner.int.test.ts` → "is made again after a crash while ffmpeg was at work" ended as `failed`, not `succeeded`. See below |
| `pnpm test`, after the fix | ✅ backend 1040, run now; web 496, `@repo/scripts` 887 and `@repo/trpc` 185 from the cache |
| `pnpm build` | ✅ 4 of 4 tasks (3 from the cache). Before the fix, which changes only a test |
| `node scripts/ci/guards.mjs`, `pnpm format:check` | ✅ 54 files, no violation, no warning. After the fix, Prettier ran only on the changed file |
| Migrations, `db:generate` | not due: no schema and no migration changed |
| `pnpm test:e2e` | not run, not due, as in round 1: the fixes touch only the worker, and nothing can start a loop before T-B.6. CI runs the suite on the PR |
| `node scripts/check-dev.mjs` (A2.3), A2.2, UI smoke test | not due: no `dev` script, `turbo.json`, `docker-compose.yml` or UI changed |
| Scan of the diff | ✅ no secret, no new `any`, no disabled check, no file with a code owner, `e2e/acceptance` unchanged |

### The test that failed once

It is a race in the test, not in the worker. The test comes from T-B.4. Its fake clock moves 500 ms with every question to the provider, while the fake ffmpeg writes a real file. When the write is slow, the 60 fake seconds are over first, and the loop ends with `time_limit`.

- **Proof**: with a write that takes 400 ms, both tests "is made again after a crash" fail each time, with `time_limit` at exactly 60,000 fake ms. The log of the first failure does not show its reason, but the state was the same: `failed`, without a bill. Alone, the file passed (72 of 72).
- **Fix** (`96215ad`, only the test): the fake clock waits for the file. No assertion and no limit changed. With the same 400 ms, all 5 tests of "a loop of ffmpeg" pass.

### By hand, with temporary tests (deleted again)

**The new measure** on the 16 saved paid clips and 17 clips of ffmpeg, all originals: only `coffee-h3-8` has a hard cut (after frame 62). A picture of the cat clip put into Omni's coffee clip for 1, 2 or 3 frames is found each time, which was finding 2.

**The 16 paid clips** through the real `LoopMedia`, with ffmpeg 7.1.6 of the sandbox: `coffee-h3-8` is refused as `hard_cut`. The other 15 give an MP4 of 0.26 to 1.16 MB and a GIF of 1.15 to 4.65 MB. The photo's shape was taken from the clip here. I did not look at the seams again: the blend and the encoding have not changed since round 1.

**`checkFfmpeg`** with the real runner: passes with ffmpeg, and fails with `ffmpeg_missing` when `PATH` has none.

### Acceptance criteria

| # | | Evidence |
|---|---|---|
| 1–3 | ✅ | `loop-media.int.test.ts`, passed again; the sizes above |
| 4 | ✅ | `loop-media.test.ts`, passed again; the noise clips of round 1 |
| 5–7 | ✅ | `loop-media.int.test.ts`, `fill-frame.test.ts`, `fal-animation.provider.test.ts`, passed again |
| 8 | ✅ | The new measure and the 16 originals above; `loop-media.int.test.ts` → "the clips of T-B.1" for the small copies |
| 9 | ✅ | `loop-runner.int.test.ts` → "a clip that is not good", passed again |
| 10 | ✅ | The same file → "is not blamed when ffmpeg fails", and new: "without ffmpeg" (no request, the loop stays `queued` and goes on later) |
| 11, 12 | ✅ | `loop-media.int.test.ts` → "have no metadata", `fal-animation.provider.test.ts`, passed again; the rest as in round 1 |
| 13 | ✅ | Not changed since round 1 |
| 14 | ✅ | The folder is gone. `git grep` finds it outside the tickets only in the roadmap and in the learning note of T-B.1, which says that the scripts are deleted; the line of finding 3 is corrected |
| 15 | ✅ | ADR 0011 has the numbers of the new measure and still names what is unproven |
| 16 | ✅ | Both ledgers are unchanged since the live check of T-B.3, the tests use a local fake of fal, and no changed path is in `CODEOWNERS` |

### Acceptance scenarios

None is due, as in round 1: no scenario of Epic B names T-B.5 or an earlier ticket, and there is no `epic-b.spec.ts`.

Verdict: **PASS**

## Review (round 2)

Headless reviewer with Read, Grep and Glob only.

Summary: I read the ticket, the verification, the commit list and the diff of all new and changed code, tests and docs. I did not read the deleted spike scripts line by line; a search finds no code that still uses them. I also read the full loop runner, loop store, worker, wait-for-result, photo, ffmpeg runner and ffmpeg recipes. Round 1 findings, all four fixed: 1. `LoopRunner.start` runs `ffmpeg -version` before the claim. If it fails, the loop stays `queued` and nothing is sent. When the retries run out, `giveUp` ends it from `queued` with the reserved price released. Doing this per loop and not at worker start is a fair choice, because `pnpm dev` would otherwise stop without ffmpeg. The warning that still advises another model is only a log line, next to `ffmpeg_missing`. 2. `findHardCut` ignores the biggest neighbour and uses the eight nearest steps, so the two cuts of a flash no longer hide each other. The tests cover flashes of 1 to 3 frames at the start, middle and end, and clips with repeated frames. 3. The roadmap line about "Slow zoom" is corrected. 4. The ticket and the roadmap both name the job `checks`. Also checked by reading: - Money: a refused clip ends as `failed` with its bill or reserved price, and the run ends well, so nothing is sent again. An ffmpeg error leaves the job id in the row, so the next run only fetches the clip, also after the deadline. - Stop and cancel: the signal kills ffmpeg, waiting clips do not start, the temporary folder is deleted, and no files stay for a canceled loop. - Pipeline: crop with a border, blend order at the seam, even frame count, size steps that end in `too_large`. - Privacy: ffmpeg output goes only to the log, the queue gets short codes, and metadata is removed. - Commit 96215ad changes only the fake clock of the test; no assertion or limit became weaker. - No changed path is under `e2e/acceptance`, matches CODEOWNERS, or is a migration. One nit is left, about a number in the docs. Not checked, because I cannot run commands: tests, lint, types, build and guards (I rely on the verification up to 96215ad); the real output of ffmpeg (seams, colours, sizes); the 16 paid clips, which are not in git, and so the new numbers 17.3 and 5.6; the content and metadata of the three binary fixtures; the ledgers that show no paid request. The e2e suite was not run locally and is left to CI. What Omni does with a filled photo, whether it adds new things, and whether the cut limit fits new clips stay unproven, as the ticket and ADR 0011 say.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | nit | docs/adr/0011-motion-video-provider.md:88 | The section "What T-B.5 built" says its numbers come from "the 16 paid clips we have and 12 of ffmpeg", and docs/architecture.md says the limits "were set on 28 clips". But the numbers given there (17.3 and 5.6 times) are from the new measure of review round 1, which the ticket and the verification say was run on 16 paid clips and 17 of ffmpeg. A reader who wants to repeat the measurement finds two different sets. | Write 17 clips of ffmpeg in the ADR and 33 clips in architecture.md, or leave the total out of architecture.md and point to the ADR. |

High risk: yes — Motion cost control: the ticket changes the picture and the preset prompts in the paid fal request, adds a check before the claim of a paid loop, and decides what happens to clips that are already paid for (refused with the bill kept, or fetched again). The second review must be recorded before the merge.

Verdict: **APPROVE**. Findings (blocker / major / minor / nit): 0 / 0 / 0 / 1.

### Answer to round 2

1. **Fixed.** ADR 0011 says 17 clips of ffmpeg and `architecture.md` says 33 clips, as in the last measurement.

## Second review

`/code-review high`, 2026-12-30, on commit `cded317`. 2 findings, both important, both reproduced with a failing test first.

| # | Severity | File | Finding | Answer |
|---|---|---|---|---|
| 1 | important | `media-recipes.ts` | When the video track starts later than the sound, the check counts copies of the first picture that the MP4 does not have. The blend breaks off, and the loop jumps | **Fixed** |
| 2 | important | `measure-loop.ts` | Two quick flashes, or a flash next to a cut, hide each other, so the clip is accepted | **Confirmed, not changed**: a documented gap |

1. **Late video track.** The new integration test gave an MP4 of 62 frames (0.125 s late) and 66 frames (0.25 s late), not 60. Now both graphs count from the first picture (`setpts=PTS-STARTPTS` before `fps`). The MP4 has 60 frames and exactly the pictures of the same clip without the delay. For all 33 saved clips the check gets the same frames, byte for byte, as before the fix. Test: `loop-media.int.test.ts` → "is the same when the video starts … later than the sound".
2. **Two flashes.** The unit test found no cut with two wrong pictures 1 or 2 frames apart. It is not in the repo, because the code stays as it is. Rules tried: the 2nd to 5th biggest step among the 8 to 32 nearest ones. The best simple one was the 4th biggest of 24:

| | Rule we have (2nd of 8) | 4th of 24 |
|---|---|---|
| coffee H3, the hard cut | 17.3 times, 2.5 % | 15.4 times, 2.5 % |
| highest good clip of the 16 paid and 17 of ffmpeg | 5.6 times, 0.25 % (cat Kling) | 2.9 times, 0.07 % (person Kling) |
| highest good clip with steps of 1 % or more | 1.1 times | 1.1 times |
| the same, every picture shown 2 / 3 times | 1.3 / 2.4 times | 1.4 / 1.7 times |
| the same, every picture shown 4 times | refused | 2.0 times |
| two flashes | not found | found |
| still, then 3 or 4 quick steps, then still: made from real pictures of good clips, where the steps reach 1 % | 0 of 20 refused | **20 of 20 refused** |

   The last row decides. Two flashes are four big steps in a row, and so is one quick movement, such as a blink or a flick of a tail. No limit on the size of the steps tells them apart, and a wrongly refused clip costs money. The gap is in ADR 0011 and under Risks.

All 16 paid clips went through the real `LoopMedia` again after the fix, with ffmpeg of the sandbox: only `coffee-h3-8` was refused (`hard_cut`, after frame 62). The other 15 gave an MP4 of 0.26 to 1.16 MB and a GIF of 1.15 to 4.65 MB. No paid request was made.

Also changed: `seed.int.test.ts` has a limit of 20 s for each test, because it took 4.2 s of 5 s in CI. Its checks are the same.

## Verification (round 3)

On 2026-12-30, commits up to `81235c6`. The branch has everything from `origin/main`. Checked: what the second review changed (the late video track, the time limit of the seed tests), and all automated tests.

### Commands

| Check | Result |
|---|---|
| `pnpm lint`, `pnpm lint:root` | ✅ 8 of 8 tasks (7 from the Turbo cache); the root files are clean |
| `pnpm check-types` | ✅ 6 of 6 tasks (5 from the cache) |
| `pnpm test` | ✅ backend 1042, run now; web 496, `@repo/scripts` 887 and `@repo/trpc` 185 from the cache |
| `pnpm build` | ✅ 4 of 4 tasks (3 from the cache) |
| `node scripts/ci/guards.mjs`, `pnpm format:check` | ✅ 55 files, no violation, no warning |
| Migrations, `db:generate` | not due: no schema and no migration changed |
| `pnpm test:e2e` | not run, not due, as in rounds 1 and 2: the fix touches only the ffmpeg arguments of the worker, and nothing can start a loop before T-B.6. CI runs the suite on the PR |
| `node scripts/check-dev.mjs` (A2.3), A2.2, UI smoke test | not due: no `dev` script, `turbo.json`, `docker-compose.yml` or UI changed |
| Scan of the diff | ✅ no secret, no new `any`, no disabled check, no file with a code owner, `e2e/acceptance` unchanged |

### By hand, with a temporary test (deleted again)

Through the real `LoopMedia`, with ffmpeg of the sandbox:
- **The 16 saved paid clips**: only `coffee-h3-8` is refused (`hard_cut`, after frame 62). The other 15 are accepted, each MP4 under 2 MB and each GIF under 8 MB (checked by the test; I did not note the single sizes). The photo's shape was taken from the clip.
- **A late video track on a real clip**: Omni's coffee clip, with its video 0.25 s later than an added sound, gives an MP4 with exactly the same pictures as without the delay.
- I did not look at the seams again: the blend and the encoding are the same as in round 1.

### Acceptance criteria

| # | | Evidence |
|---|---|---|
| 1–3 | ✅ | `loop-media.int.test.ts`, passed again |
| 4 | ✅ | `loop-media.test.ts`, passed again; the noise clips of round 1 |
| 5, 6 | ✅ | `loop-media.int.test.ts`, `fill-frame.test.ts`, `fal-animation.provider.test.ts`, passed again |
| 7 | ✅ | `loop-media.int.test.ts` → the tests of the seam, and new: "is the same when the video starts … later than the sound"; the late clip above |
| 8 | ✅ | The 16 originals above; `loop-media.int.test.ts` → "the clips of T-B.1" for the small copies |
| 9, 10 | ✅ | `loop-runner.int.test.ts` → "a clip that is not good", "is not blamed when ffmpeg fails", "without ffmpeg", passed again |
| 11, 12 | ✅ | `loop-media.int.test.ts` → "have no metadata", `fal-animation.provider.test.ts`, passed again; the rest as in round 1 |
| 13 | ✅ | Not changed since round 1 |
| 14 | ✅ | The folder is gone. `git grep` finds its path only in tickets, the roadmap and the learning note of T-B.1, as in round 2 |
| 15 | ✅ | ADR 0011 and "Risks" name what is unproven, and the gap with two quick flashes |
| 16 | ✅ | Both ledgers are unchanged since the live check of T-B.3 (last written 2026-12-30, 09:40), the tests use a local fake of fal, and no changed path is in `CODEOWNERS` |

### Acceptance scenarios

None is due: no scenario of Epic B names T-B.5 or an earlier ticket, and there is no `epic-b.spec.ts`.

Verdict: **PASS**

## Review (round 3)

Headless reviewer with Read, Grep and Glob only.

Summary: I read the ticket, the verification, the commit list and the diff of all new and changed code, tests and docs. I also read the full loop runner, loop store, worker, queue, wait-for-result, photo helper, ffmpeg runner and ffmpeg recipes, and CODEOWNERS. I did not read the diff of the deleted spike scripts. A search outside the tickets finds their path only in the roadmap and in the learning note of T-B.1, which says they are deleted. I found nothing new to report. Earlier findings: - Round 1: all four are fixed. ffmpeg is checked before the claim, two cuts next to each other no longer hide each other, the roadmap line is corrected, and both places name the job `checks`. - Round 2: the nit is fixed. The ADR says 16 paid clips and 17 of ffmpeg, and architecture.md says 33. - Second review, finding 1 (late video track): fixed. The check and the MP4 now share one filter that counts from the first picture. The new test compares the pictures with those of the same clip without the delay. - Second review, finding 2 (two quick flashes hide each other), confirmed but not changed: I accept the reason. By the author's measurements, the best simple rule tried also refuses clips with one quick movement, and a wrongly refused clip costs money. The gap is in ADR 0011 and under Risks. Checked by reading: - Money: a refused clip ends as `failed` with its bill or reserved price, and the run ends well, so nothing is sent again. After an ffmpeg error the job id stays in the row, so the next run only fetches the clip, also after the deadline. - Stop and cancel: the signal kills ffmpeg, waiting clips do not start, the temporary folder is deleted, and files of a canceled loop are removed. - Pipeline: crop inside the border, blend order at the seam, even frame count, and size steps that end in `too_large`. - Privacy: ffmpeg output goes only to the log, the queue gets short codes, and the recipes strip metadata. - The longer time limit of the seed tests changes no assertion. - No changed path is under `e2e/acceptance`, is a migration, or matches CODEOWNERS. Not checked, because I cannot run commands: - Tests, lint, types, build and guards: I rely on the verification up to 81235c6. The two later commits are described as ticket records only; I did not see their separate diffs. - The real output of ffmpeg: seams, colours, sizes, and the pictures of a late track. - The 16 paid clips, which are not in git, and so the measured numbers (17.3, 5.6, and the table of rules in the second review). - The content and metadata of the three binary fixtures. - The ledgers that show no paid request. - The e2e suite, which was not run locally and is left to CI. Still unproven, as the ticket and ADR 0011 say: what Omni does with a filled photo, whether it adds new things, and whether the blend and the cut limit suit new clips.

No findings.

High risk: yes — Motion cost control: the ticket changes the picture and the preset prompts in the paid fal request, adds an ffmpeg check before a paid loop is claimed, and decides what happens to clips that are already paid for (refused with the bill kept, or fetched again). The second review ran on 2026-12-30 and is recorded in the ticket with 2 findings: 1 fixed, 1 documented as a gap.

Verdict: **APPROVE**. Findings (blocker / major / minor / nit): 0 / 0 / 0 / 0.

## Metrics
- Model: claude-opus-5-6
- Second review (`/security-review` or `/code-review`, high-risk tickets only): ran (/code-review high, 2026-12-30, 2 findings, both confirmed, 1 fixed; the other is a documented gap, because its fix would refuse good clips)
- Started / shipped: 2026-12-30 / 2026-12-30 (PR open)
- Review rounds: 3
- Findings (blocker / major / minor / nit): 0 / 0 / 2 / 3 (2 minor and 2 nits in round 1, 1 nit in round 2, none in round 3; all fixed)
- Acceptance scenarios run (passed / total): 0 / 0 (none is due: no scenario of Epic B names this ticket)
- CI runs until green: 1
- Rescue interventions (count, reasons): 0
- Learning interventions (count, what): 0

### Steps run by the driver
| Step | Result | Code | Model | Turns | Minutes | Output tokens | Cached tokens | Estimate, $ |
|---|---|---|---|---|---|---|---|---|
| plan | done | e3b0c44298fc | claude-opus-5-6 | 33 | 5.6 | 33102 | 2174417 | 2.73 |
| implement | done | 12bbea49a019 | claude-opus-5-6 | 46 | 15.2 | 65797 | 4299284 | 4.08 |
| verify | PASS | 12bbea49a019 | claude-opus-5-6 | 33 | 4.7 | 16846 | 1123847 | 1.52 |
| review | APPROVE | 12bbea49a019 | claude-opus-5-6 | 24 | 1.3 | 9038 | 393425 | 1.47 |
| polish | done | fb169771ae2a | claude-opus-5-6 | 23 | 6.1 | 18414 | 1290227 | 1.57 |
| verify | PASS | b2c83bde537d | claude-opus-5-6 | 23 | 4.6 | 11443 | 778929 | 1.11 |
| review | APPROVE | b2c83bde537d | claude-opus-5-6 | 20 | 0.8 | 5661 | 326175 | 1.18 |
| verify | PASS | 49c7dfdd8966 | claude-opus-5-6 | 12 | 2.7 | 6650 | 362590 | 0.74 |
| review | APPROVE | 49c7dfdd8966 | claude-opus-5-6 | 22 | 0.8 | 4921 | 344176 | 1.29 |
| ship | done | 49c7dfdd8966 | claude-opus-5-6 | 14 | 1.3 | 7585 | 435399 | 0.87 |
