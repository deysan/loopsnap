# 0011 — Video provider for Motion

- Status: accepted (the human chose on 2026-12-29)
- Date: 2026-12-29
- Ticket: T-B.1

## Context
Motion turns a photo into a loop of about 3 seconds. The spike made such loops from five test photos (a cat, a lake, a coffee cup, a city at night, a generated person) with three models through fal.ai and with a zoom in ffmpeg. The photo was the first and the last frame. The human compared all clips side by side. Every clip, bill and measurement is in `docs/tickets/T-B.1.md`.

Five photos and one clip per photo are a reasoned choice, not a benchmark. The person does not exist, so the spike says nothing about how a provider treats photos of real people.

## Options
### A. Gemini Omni Flash 1.2 through fal
- Pros: the liveliest motion of all, and that is what Motion is for.
- Cons: one of five results was lost; in the coffee clip steam and swirls vanish from one frame to the next, 0.1 s before the end; the slowest answer is about a minute; only 9:16 and 16:9; always with sound; the photo goes to Google.
- Cost: $0.258 to $0.263 per clip, 33 to 61 s.

### B. MiniMax H3 Max Turbo through fal
- Pros: the cheapest and fastest model; runs at fal itself, so the photo goes to no further partner; sound can be off.
- Cons: less motion than Omni in most clips; a hard cut in the coffee clip.
- Cost: $0.120 per clip, 7 to 12 s.

### C. Kling 3 Standard through fal
- Pros: calm and clean, no cut.
- Cons: hardly any motion, at almost the price of Omni; the slowest; a partner, too.
- Cost: $0.252 per clip, 59 to 75 s.

### D. ffmpeg on our own machine
- Pros: free, no photo leaves us, always closes. The zoom takes under a second, the "Parallax" card about 7.
- Cons: only a camera effect: nothing in the picture moves.
- Cost: $0.

### E. Gemini Omni Flash directly from Google (not tried)
- Pros: Google's [price page](https://ai.google.dev/gemini-api/docs/pricing) gives about $0.07 per second at 720p, so about $0.22 for 3 seconds with input: roughly 14 % less than through fal.
- Cons: a second account, bill and adapter; Google keeps prompts, their context and the output for [55 days](https://ai.google.dev/gemini-api/docs/usage-policies) to look for misuse. Speed, refusals and lost results are unknown.

## Decision
- **Default: Omni Flash 1.2 through fal (A).** The human accepts its higher price and longer wait for the livelier motion.
- **Fallback: H3 Max Turbo through fal (B)**, switched by a setting. Both run through fal, so one adapter serves them, and the setting names the model.
- **ffmpeg (D)** makes the styles "Slow zoom" and "Parallax", always. The style decides between ffmpeg and fal, not the setting.
- **"Parallax" is a floating card** (decided by the human on 2026-12-29, see below) and is treated exactly like "Slow zoom": free, no consent, goes on when fal is down or the global budget is used up, counts for the user's 3 loops, and stops only when the budget is set to 0.
- **When fal is down**, H3 does not help, because it runs there as well. A person switches the fal styles off by a setting, the user sees that they are not available now, and "Slow zoom" and "Parallax" go on working (decided by the human on 2026-12-29). ffmpeg never replaces another style in silence: a user who asked for moving water should not get a zoom.
- **No paid generation just for tests** (decided by the human on 2026-12-30). T-B.4 to T-B.9 use `mock`, `ffmpeg`, the fake fal server and the clips already paid for. The points marked **unproven** below stay so until the human makes the showcase clips after T-B.7, for about $4, some from square and 4:5 photos.
- **The global budget starts at $1 a day**, about 3 Omni loops. It is a setting (`ANIMATION_DAILY_BUDGET_USD`).

### "Parallax" is a floating card
The photo tilts as a card in front of a large blurred copy of itself, and the two move against each other. A thin light edge keeps the card visible on dark photos. The recipe is in the roadmap (T-B.3). Tried for free on the five photos, next to "Slow zoom":
- **The card (chosen)** looks clearly different from the zoom on every photo, and nothing inside the photo bends. The depth is only between the card and its background, and the photo gets about 20 % smaller.
- **A depth warp in ffmpeg** guessed that the middle and the bottom of a photo are near. ffmpeg cannot see depth, so the guess is often wrong: the cup, the Ferris wheel and the towers bent.
- **Omni with a prompt** could give real depth, but was not tried. It costs about $0.26 a clip, takes from the $1 a day and needs the consent.

### The switch to H3 is made by hand, not automatically
Recommended for the start, because an automatic switch
- can pay twice: when a result is lost, nobody knows at that moment whether it will be billed;
- would hide how often Omni fails, and that is what we have to learn first;
- gives the user another look and another length of wait than the last time, without a reason they can see.

What happens by itself: asking again for a status or a result (free), and sending again when fal has surely refused to take the request. A job that got no result fails with a message, and the user can try again. The worker counts failures per model (both have the same provider, fal) and warns the human. Look at this again when there are real numbers, for example 100 jobs.

## What speaks against Omni, and what follows
1. **One of five results was lost.** fal reported the job as completed after 29 seconds of work, but the result was never available ("Request not found", asked for 15 minutes). It was not billed, as far as the dashboard showed on the same day. The cause is unknown. So:
   - every job has a time limit of its own (T-B.4). "Completed" is not success: only a stored file is. The slowest clip that did finish took 75 seconds;
   - a lost result does not count for the user's daily limit (AB.9);
   - it stays in the global budget of that day at the highest price. Its bill comes with the result, so the worker will never learn it; only a person can look at the dashboard of fal and correct it;
   - the file is copied to our own storage at once: we ask fal to delete it after a day.
2. **Only 9:16 and 16:9**, but AB.24 wants the shape of the photo. T-B.5 builds this; how the real model treats it is **unproven**:
   - put the photo in the middle of the frame, 9:16 or 16:9, that needs less filling, and fill the rest with a blurred copy of its edges;
   - ask for a camera that does not move, and send this picture as first and last frame;
   - cut the filling off the finished clip. From 720 × 1280 a square photo gives 720 × 720 and a 4:5 photo 720 × 900, enough for the feed.
   - Risks: things move in from the filling or out into it, and the camera may move all the same. The price does not change. T-B.5 tests only the geometry, with ffmpeg; the showcase clips are the real check. If it looks bad: H3 for these photos. It got no shape from us and answered in about the 9:16 of our photo; other shapes were not tried with it either.
3. **Sound is always there.** T-B.5 removes the track, not only its volume.
4. **Loops can jump before the end.** In the coffee clip both models cut back to the first picture: Omni at 2.9 seconds, where steam and swirls vanish from one frame to the next, and H3 at 2.6 seconds. Omni's cut is smaller and later, but it is the same fault.
   - The end frame alone does not make a good loop. The measurement of the spike finds the cut of H3 (14.6 times the steps around it), but **not the cut of Omni**: 1.9 times, no more than ordinary movement in other clips. The other way round, Omni's lake clip has 5.7 times inside and 7.9 times at the seam, although it hardly moves and shows no cut. So a limit on that number would let a bad clip through and refuse a good one. T-B.5 sets it on all saved clips; whether it is right for other clips is **unproven**. It is not enough alone.
   - T-B.5 builds this, how it looks on new clips is **unproven**: always blend the last part of a second into the start, so that steam fades instead of vanishing, and use the measurement to refuse only very hard cuts. Playing forwards and backwards also closes every loop, but steam and water would run backwards.
5. **The photo goes to Google as a partner of fal**, and both have rules on age. Settled by the human on 2026-12-31 in [ADR 0014](0014-motion-safety-check.md) (built in T-B.8 and T-B.11):
   - [fal](https://fal.ai/legal/terms-of-service) wants users of our app to be 18 or older. The [Gemini API terms](https://ai.google.dev/gemini-api/terms) also forbid apps that people under 18 are likely to use. A line in our terms is probably not enough for the second one;
   - Google's page on [Omni](https://ai.google.dev/gemini-api/docs/omni) says that uploading and editing images with minors is not supported in the EEA, Switzerland and the UK, and neither are "certain recognizable people" anywhere. Family photos may be refused. Whether the same holds through fal is not known;
   - how long Google keeps a photo that comes through fal is not known; the 55 days are for the direct API. fal keeps no copy of the request when we ask for that (`X-Fal-Store-IO: 0`), but this does not cover the logs of the model's owner;
   - the [use policy](https://fal.ai/legal/acceptable-use-policy) of fal forbids deepfakes that impersonate somebody without consent. A photo of another person is the normal case in a social app;
   - **Consent, decided by the human on 2026-12-29**: before the first loop with a fal style, a dialog says that the photo goes to fal and Google. The user confirms that they are 18 or older and agrees, and we store the date. "Slow zoom" and "Parallax" need no consent, because the photo stays with us. From T-B.8 on it also names OpenAI, which checks the photo and the prompt first;
   - **Google's rule on apps that people under 18 are likely to use**: the whole app is for people who are 18 or older, and sign-up asks for it (T-B.11, before real users). This lowers the risk; nobody has confirmed that it is enough for Google;
   - the user must be told, before the first loop, that the photo goes to fal and Google, and agree;
   - every clip carries Google's invisible SynthID mark. That fits our own "AI-generated" label and does not replace it.
6. **Files can be bigger than our limit.** Three of the four Omni clips and four of the five H3 clips are over the 2 MB of AB.24, so T-B.5 encodes every clip again.
7. **It can add things that are not in the photo.** In the live check of T-B.3 a bird flew through the lake clip. T-B.5 adds to the prompts of the preset styles that nothing new appears. Whether the model follows that is **unproven**.

## What T-B.5 built (2026-12-30)
Without a paid request, on the 16 paid clips we have and 17 of ffmpeg:
- **Shape**: a square or 4:5 photo is filled up to 9:16 and a 3:2 photo to 16:9, with the photo itself, mirrored at its edges and blurred. The filling is cut off the clip again, with 2 pixels of the photo on each side. H3 still gets the photo as it is.
- **Seam**: the last half second fades into the first one, so a clip of 3 seconds becomes one of 2.5.
- **Hard cut**: a clip is refused when one step between two frames is at least 9 times the steps around it and at least 1 % of the way from black to white. It is compared with the eight nearest steps, and the biggest of them does not count, because a picture that flashes up for a moment makes two cuts, which would hide each other. Measured like this, the cut of H3 has 17.3 times and 2.5 %. The good clip with the highest number, Kling's cat, has 5.6 times and 0.3 %. Only this one clip is refused.
- **Known gap of that check**: two wrong pictures that flash up within a few frames of each other, or one right next to a real cut, are not found, because three or more big steps hide each other. We tried to compare with the fourth biggest of the 24 nearest steps. That finds two flashes and still refuses only the clip of H3 (15.4 times; the highest good clip has 2.9). But it also refuses a good clip in which something moves quickly for three or four frames and is still otherwise: made from real pictures of 20 of our good clips, it refused all 20, and the rule we have refuses none. The size of the steps alone cannot tell the two apart. A wrongly refused clip costs about $0.26 and none of our clips has two flashes, so the rule stays.
- **Repeated pictures**: a good clip that shows every picture two or three times is accepted. With four times or more (6 pictures a second or fewer) it can be refused. None of our clips is like that.
- **A refused clip** ends its loop with a reason of its own. Its bill stays in the budget, and nothing is sent again.
- **Nothing new**: the prompts of the preset styles ask for no new people, animals or objects. The user's own text is not changed, so it does not ask for a still camera either.

**Still unproven with the real model**, until the showcase clips after T-B.7:
1. what Omni does with a filled photo: whether things move in from the filling or out into it, and whether the camera stays still;
2. whether "nothing new appears" keeps birds and other things out;
3. whether the blended seam looks good, and the limit for a hard cut is right, on clips that were not used to set it. Only one clip has a hard cut, so that limit is a careful guess.

## The first real loops (2026-12-31 and 2027-01-01)
- **Square photo (2026-12-31)**: the human made one real loop. It looked good and cost $0.26.
- **Portrait photo, about 3:4 (2027-01-01)**: the human made one with "Water and sky" from a photo of a church. Only the sky and the clouds moved, and the human saw no fault. The exact bill was not checked.

Two good clips are a good sign for the filled-up shape, not a proof: the three points above stay **unproven** until there are more clips, also from 4:5 photos.

## Consequences
- T-B.3 builds one fal adapter that serves both models, next to `mock` and `ffmpeg`. The model is a setting.
- The price is known only roughly before a request: fal gives no estimate for Omni, and its input tokens add about 1.5 cents. The bill is the billed units (`X-Fal-Billable-Units`) times the base price. This matched the dashboard for all three models. The budget reserves $0.27 for an Omni clip and $0.16 for one of H3.
- Canceling a job at fal was not tried, so nobody knows what a canceled one costs, and we do not test it (decided by the human on 2026-12-30). It counts at its highest price until a bill is known.
- $1 a day is used up by one user who makes all 3 of their loops. That is acceptable for a portfolio, and the message for a used-up budget will be seen often.
- fal wants prepaid credit, $10 at least. Without automatic top-up it is the last limit on spending: at zero, Motion stops.
- Look again when: more than a few percent of the jobs get no result, the price changes, fal or Google changes its rules on age, or option E is worth a second account.
