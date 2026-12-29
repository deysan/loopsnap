# T-B.1 — Spike: provider comparison and ADR

Status: shipped
Lane: full
Branch: feat/T-B.1-provider-spike
PR: https://github.com/deysan/loopsnap/pull/139
Learning note: docs/learning/T-B.1-provider-spike.md

## Roadmap entry
- Try at least Gemini Omni Flash (direct), two fal.ai models and a local ffmpeg effect on the same five test photos (people, pets, landscape, food, a city at night). Budget $5, keys provided by the human.
- Measure latency, cost per clip, quality notes, loop seam, content refusals, terms of use, data retention.
- **Output**: ADR choosing the default provider and a fallback; sample outputs kept outside git (or tiny, licence-free ones in `docs/`).

Asked by the human for this run: only the plan. No accounts, no paid calls, no keys in the chat. Prefer prepaid credit without automatic top-up.

## Course findings
None: beyond the course.

## Plan
The human chose **A: everything through fal** (2026-12-28). The human approved the rest on 2026-12-29. Tasks 1 to 4 were done before that, because they need no key and no money.

### Goal
Know, from our own clips and not from marketing, which provider Motion uses by default and which one is the fallback, for less than $5.

### Facts, read on the official pages on 2026-12-28
All fal and Wikimedia pages linked here were opened. Google's pages redirect to `aistudio.google.com`; they were opened on 2026-12-29, when the sandbox allowed it. Only the OpenAI page comes from a search extract.

| Roadmap says | Now |
|---|---|
| Sora API shut down on 2026-09-24 | Confirmed by an extract of the [OpenAI deprecations](https://developers.openai.com/api/docs/deprecations) |
| Veo 3.1 preview retired on 2026-10-22 | Confirmed by the [Gemini deprecations](https://ai.google.dev/gemini-api/docs/deprecations) |
| Gemini Omni Flash, about $0.07/s at 720p, 3–10 s | Now version 1.2, 3–15 s, at most 10 s with an end image. $0.0819/s through fal, about $0.07/s [directly](https://ai.google.dev/gemini-api/docs/pricing) |
| fal.ai has many models, priced per second | Yes, with exceptions per clip or per token |

### What we compare
Each clip is asked for 3 s, 9:16, without sound where that can be switched off. The photo is the first and the last frame, because that should give a loop without a jump.

| Model | Price | Runs at | Facts |
|---|---|---|---|
| [`minimax/h3-max-turbo/image-to-video`](https://fal.ai/models/minimax/h3-max-turbo/image-to-video) | $0.04/s at 768p ($0.025 at 480p, $0.08 at 1080p) | fal itself | 0.92–15 s, can be up to about 0.7 s longer than asked. Sound can be off, at the same price. End image. Commercial use |
| [`google/gemini-omni-flash/v1.2/image-to-video`](https://fal.ai/models/google/gemini-omni-flash/v1.2/image-to-video) | $0.0819/s at 720p, plus $1.50 per 1M input tokens | partner | 3–15 s, end image, only 16:9 and 9:16. Sound is always there; we remove it. Commercial use |
| [`fal-ai/kling-video/v3/standard/image-to-video`](https://fal.ai/models/fal-ai/kling-video/v3/standard/image-to-video) | $0.084/s without sound; $0.14/s in the budget | partner | 3–15 s, end image. Commercial use |
| ffmpeg zoom in and out | $0 | the sandbox | The free fallback |

**Wan 2.2 Turbo is out**: its [page](https://fal.ai/models/fal-ai/wan/v2.2-a14b/image-to-video/turbo) says that it is removed on January 4, 2027, and names H3 Max Turbo as the replacement.

**The Kling price.** The model page and the [price page](https://fal.ai/pricing) agree: $0.084/s without sound, $0.126/s (shown as $0.13) with it. $0.14 is in the [text version of the price page](https://fal.ai/pricing.md) and in the page data, for Kling 3 Standard and Pro alike. It is probably a base unit that fal multiplies: 0.6 × 0.14 = 0.084 and 0.9 × 0.14 = 0.126. That is a conclusion, not a statement of fal, so the budget counts $0.14. fal's free [estimate API](https://fal.ai/docs/documentation/model-apis/pricing) gives the price of our exact request once there is a key, before anything is paid.

Not taken: Wan 3.0 and 2.7 ($0.10/s at 720p, both with an end image) cost more than twice as much as H3. Seedance 2.5 costs $0.47/s at 720p.

### Terms and data at fal
- **Use**: commercial use is allowed for models with that badge; all four have it ([FAQ](https://fal.ai/docs/documentation/model-apis/faq)).
- **Training**: the [API terms](https://fal.ai/legal/api-services) say that customer content is not used to build fal's products, except for models marked "Pending Enterprise Ready". The [general terms](https://fal.ai/legal/terms-of-service) (2026-09-08) allow use of anonymized or aggregated usage data, also for AI models.
- **Who gets the photo**: Omni and Kling are partner models, so the photo goes to that partner. H3 and FLUX run at fal. That is a point for H3 in the product.
- **Requests** are kept 90 days by default; `X-Fal-Store-IO: 0` switches it off ([retention](https://fal.ai/docs/documentation/model-apis/media-expiration)). It does not cover logs of the model's owner.
- **Files** are public to anyone with the link. fal's pages disagree on the default: ["at least 7 days"](https://fal.ai/docs/documentation/model-apis/faq) or [for ever](https://fal.ai/docs/documentation/model-apis/common-parameters). We set one day.
- **Age**: 18, also for the users of our app ([terms](https://fal.ai/legal/terms-of-service)). T-B.8 must decide how Motion is limited to adults.
- **Likeness**: the [use policy](https://fal.ai/legal/acceptable-use-policy) forbids deepfakes that impersonate somebody without consent. Also for T-B.8.
- **Money**: credit is bought in advance, expires after 365 days and is not refunded. Prices exclude tax. A [guide of fal](https://fal.ai/learn/tools/how-to-generate-ai-videos-with-an-api) gives $1 as the smallest top-up, but the billing page asked for at least **$10** (the human, 2026-12-29). Automatic top-up is off and the card is removed.

### Cost
| Item | Requests | Expected | Counted by the script (highest price) |
|---|---|---|---|
| H3 Max Turbo, 3 to 3.7 s | 5 | $0.60 to $0.74 | 5 × $0.16 = $0.80 |
| Omni Flash 1.2, 3 s | 5 | $1.23, plus a few cents for input | 5 × $0.26 = $1.30 |
| Kling 3 Standard, 3 s | 5 | $1.26 | 5 × $0.42 = $2.10 |
| Portrait, [FLUX.1 schnell](https://fal.ai/models/fal-ai/flux/schnell), $0.003 per megapixel | up to 3 | $0.01 | $0.009 |
| **Together** | | **about $3.10 to $3.30** | **$4.209** |

The script stops at **$4.50**. That leaves room for one repeat, or two of H3. More repeats need a lower Kling price in the code, which is a reviewed change.

### What stops the spending
1. **$10 of prepaid credit**, without automatic top-up or a card. The only limit that holds even if our code is wrong. At zero, fal rejects requests. It was planned as $5, but $10 is the smallest top-up, so **the $5 budget of this ticket is now held only by the script**, which still stops at $4.50. The rest of the credit is for later tickets, only with the human's approval.
2. **The key**: four models, 7 days ([keys](https://fal.ai/docs/documentation/model-apis/authentication/key-based)). It limits what can be called, **not how much** is spent: [Spending Controls](https://fal.ai/docs/documentation/organizations/spending-controls) are for enterprise plans.
3. **The script** (`scripts/spike/motion/`):
   - without `--spend` it sends nothing;
   - before each request it asks fal for the price, for free, and stops when that is higher than planned or unknown;
   - it writes the highest price to the ledger **before** it sends, and keeps it counted after a failure;
   - a lost answer stops everything until a person has looked; the request is never sent again;
   - after the first finished clip of **each** model it stops until the dashboard amount is entered, so every price is seen alone. It also stops when the dashboard shows more than was counted;
   - the address of a paid file is stored before the download, so a blocked host or a crash does not lose it;
   - it stops after two failures in a row, on a damaged or missing ledger, and while another run is at work;
   - length, size, sound and model are fixed in the code; at most three repeats and three portraits;
   - fal is told not to repeat a request and not to switch to another model.

To stop everything: delete the key in the fal dashboard.

### Test photos
In `~/motion-spike/photos`, cut to 720 × 1280, all metadata removed: the cat photo carried GPS data. I looked at each one: no people.

| Subject | Photo | Licence on its page |
|---|---|---|
| Person | Made with FLUX.1 schnell in the paid part: an adult who does not exist | Commercial use |
| Pet | [Tuxedo cat](https://commons.wikimedia.org/wiki/File:Tuxedo_Cat_Standing_on_a_Wooden_Dining_Table.jpg) | CC0, own work of the uploader. The tag on the collar cannot be read |
| Landscape | [Lake Ingalls](https://commons.wikimedia.org/wiki/File:Mountains_reflected_in_a_lake_(Unsplash).jpg) | CC0: dated 2015-10-13, before Unsplash changed its licence on 2017-06-05. Commons lists it as "review needed", so no volunteer has confirmed it |
| Food | [Coffee cup](https://commons.wikimedia.org/wiki/File:Coffee_cup_seen_from_above.jpg) | CC0, confirmed by the Commons licence review |
| City at night | [Cincinnati](https://commons.wikimedia.org/wiki/File:Downtown_Cincinnati_skyline_at_night.jpg) | CC0, own work of the uploader |

One generated face tests movement and quality, but not how a provider treats photos of real people. The ADR says so.

### Hosts
Allowed: `fal.ai`, `ai.google.dev`, `commons.wikimedia.org`, `upload.wikimedia.org`. Needed for the paid part: `queue.fal.run` (requests), `api.fal.ai` (prices), `v3.fal.media` and `v3b.fal.media` (download). `rest.fal.ai` is no longer needed: photos travel inside the request, so no copy is uploaded first. For the ADR, not for the clips: `aistudio.google.com`.

### What you have to do
Done by the human on 2026-12-29, who also approved the plan.

The list of models is final: it was checked on the pages of fal on 2026-12-28.

1. **Approve the plan.**
2. At <https://fal.ai>: a personal account, no team, no subscription.
3. Buy the smallest amount of credit, **$10**; tax may come on top. Leave automatic top-up off.
4. Dashboard → Keys: one key, name `loopsnap-spike`, preset **API**, expiry **7 days**, and under "Allowed models" exactly these four:
   - `minimax/h3-max-turbo/image-to-video`
   - `google/gemini-omni-flash/v1.2/image-to-video`
   - `fal-ai/kling-video/v3/standard/image-to-video`
   - `fal-ai/flux/schnell`
5. **Mac**: allow the hosts for this sandbox.
   ```bash
   sbx policy allow network --sandbox loopsnap queue.fal.run:443,api.fal.ai:443,v3.fal.media:443,v3b.fal.media:443,aistudio.google.com:443
   ```
6. **Sandbox**, in its own shell (`sbx exec -it loopsnap bash`), not in Claude Code: store the key. The command asks for it and does not show it.
   ```bash
   FILE=~/.config/loopsnap-agent/fal-key
   read -rsp 'fal key: ' KEY && (umask 077 && printf '%s\n' "$KEY" > "$FILE") && chmod 600 "$FILE"; unset KEY
   ```
   The agent runs as the same user and could open the file. What protects you is the $10 of credit, the four models and the 7 days.
7. Say "approved, continue".

During the paid part you are needed **three times**: after the first clip of each model I ask for the amount spent on your fal dashboard, because the key cannot see it.

Afterwards: delete the key at fal, `rm ~/.config/loopsnap-agent/fal-key` in the sandbox, and remove each paid host on the Mac with `sbx policy rm network --sandbox loopsnap --resource <host>`.

### Scope
- In: the four candidates, the spike script, measurements, the ADR, the learning note, corrected facts in `docs/roadmap.md` and `docs/stack.md`.
- Out: `AnimationProvider`, tables, queue, UI (T-B.2 to T-B.7), the moderation check (T-B.8), T-F.11, Epic 13. No change in `apps/` or `packages/`.

### Tasks
1. [x] Open the linked pages; correct prices, terms, retention, cost.
2. [x] Ledger and limits, with tests.
3. [x] fal client with a fake fal, with tests; dry run.
4. [x] Photos and ffmpeg clips, five of each.
5. [x] Portrait, then the first paid clip of each model; compare the ledger with the dashboard.
6. [x] The other clips. No repeats; the city with Omni has no result.
7. [x] Measure; one page with all clips side by side for the human to look at.
8. [x] `docs/adr/0011-motion-video-provider.md`: default, fallback, cost per clip, terms, what was not tried.
9. [x] Correct the roadmap and `docs/stack.md`; learning note in Ukrainian.

Measured for each clip: time from request to file, price, length, size, refusals, loop seam (similarity of the first and the last frame, and a look at the loop), and quality notes: faces, invented objects, and whether it moves at all.

### Test plan
Unit tests without network or key, in `scripts/spike/motion/*.test.mjs`: the cap, also at its exact edge; a missing, damaged or locked ledger; the price check; lost, wrong and refused answers; the first-clip and two-failures stops; fixed inputs; the key in no message and at no other host.

### Acceptance criteria
1. Five photos × four candidates have a clip or a recorded refusal or failure.
2. For each clip: latency, cost, loop seam, quality note.
3. Spending by the fal dashboard is under $5, and the ledger is not lower than the dashboard.
4. Prices, terms and retention come from official pages that were opened, with links and the date.
5. The ADR names a default and a fallback, with the cost per clip.
6. No key, clip or photo in git, except tiny licence-free samples in `docs/`.
7. The roadmap facts are corrected.

Acceptance scenarios: none. `epic-b.md` says that the user sees nothing of T-B.1 to T-B.5.

### Risks
- **A model refuses photos inside the request.** fal's [docs](https://fal.ai/docs/documentation/model-apis/fal-cdn) say that models accept them, but recommend them only for small files; ours are 30 to 160 KB. If one refuses, I stop and ask.
- **Prices change before the run**: the estimate before each request notices it.
- **A partner refuses the generated person**: that is a result, not a failure of the spike. It stays counted.
- **Formats**: Omni makes only 16:9 and 9:16. Motion must handle square and 4:5 photos; the ADR says how each model treats them, T-B.5 solves it.
- **Five photos are few**: the result is a reasoned choice, not a benchmark.
- Rollback: nothing in the app changes; delete the key.

High risk: yes — the script spends real money, so its limits get a second review before task 5.

### Deviations from course
None: beyond the course. Deviation from the roadmap, chosen by the human: Omni Flash runs through fal, not directly. So Google's own speed, refusals and API are not tried.

## Second review of the spending limits (before the paid part)
By the `code-reviewer` subagent in a fresh context, on 2026-12-28, for `scripts/spike/motion/` only. The whole ticket still gets its normal verification and review after task 9.

| Round | Commit | Verdict | Findings (blocker / major / minor / nit) |
|---|---|---|---|
| 1 | `39a9d3e` | CHANGES REQUESTED | 0 / 5 / 5 / 1, all fixed in `8bce217` |
| 2 | `8bce217` | CHANGES REQUESTED | 0 / 1 / 5 / 0, fixed in `b3ef309` |
| 3 | `b3ef309` | **APPROVE** | 0 / 0 / 3 / 2, open |

In all rounds: no way to pass $4.50 by the script's own count, to send a request twice or uncounted, or to leak the key. The major findings were a first-clip stop that could be skipped (rounds 1 and 2), a paid result that could be lost, one stuck request that blocked the others, a weak price check for Omni, and missing tests.

Open from round 3. The code stays as it was approved; the rules below cover them.

| # | Severity | Finding |
|---|---|---|
| 1 | minor | `checked` while a request is open, or an early `--final`, can block the script for good. No money is lost |
| 2 | minor | A refused clip leaves room in which an overcharge of the next clip could hide. fal would have to bill far above its own estimate |
| 3 | minor | The check for a late dashboard compares totals, so it can miss one late clip when clips are sent in an unusual order |
| 4 | nit | Four safeguards can be removed without a failing test: the read-back in `reserve`, the order in `resume`, the `fileUrl` condition in `attach`, the host condition in `requestUrls` |
| 5 | nit | `attach 1` without an id gives a misleading message |

Rules for the paid part:
1. The portrait first, then `run all --spend`, so each model is checked early.
2. `checked` only when the script asks for it, never while a request is open.
3. `--final` only when the dashboard clearly shows the last clip.
4. After a refused clip, look at the price of the next clip itself, not only at the total.
5. At an overrun, stop and look. Never edit or recreate the ledger to get past it.
6. Free generations and the promotion for H3 Max can make the dashboard show less than expected, even $0. That is not the normal price: the results give the list price, the estimate and the dashboard amount side by side. `--final` is then used only after the human confirms the amount.

Not proven: how fal really behaves. Prices, headers and addresses come from its documentation; the first portrait ($0.003) is the test.

### Changed during the paid part, on 2026-12-29
Each change was approved by the human first and then checked by the same reviewer.

| Why | Change | Commit | Verdict |
|---|---|---|---|
| fal has no estimate for H3 ("right now") and Omni ("not supported yet") | Only for these two, and only after this clear answer: the base price in the price list of fal must be exactly the planned one, and the page price is stored as the expected price. After each clip: billed units × base price; too high stops for good, missing or far too low stops until a person has looked | `12320d3`, `41354ab` | CHANGES REQUESTED: 0 / 1 / 3 / 2. The bill was not checked when the download failed |
| Findings of that check | The bill is computed, stored and shown before the download; the price list must agree before every clip | `77ce69e` | **APPROVE**: 0 / 0 / 1 / 0, open: a result without a file loses its bill (the script does stop) |
| The first Omni clip cost $0.259, counted $0.26 | Omni counts $0.27. All clips together: at most $4.243 | `6bdca3d` | **APPROVE**: 0 / 0 / 2 / 1, about how to run it |

## Results
### A lost result: Omni through fal
Request 12, the city photo with Omni (`01a2c25e-4e93-7bf0-8413-f7eb83fc474f`, 2026-12-29, 15:14 UTC). fal reported it as completed, after 29 seconds of work. Its result was never available: the script asked for 15 minutes, and a last look got "404 Request not found". No bill came with it, and the dashboard showed exactly three Omni clips ($0.78), so it was **not billed so far**. The cause is not known; the other Omni requests used the same headers.

The script did what it should: it stopped and sent nothing again. The $0.27 stays counted. A repeat would pass $4.50, so the human accepted the gap: **Omni has no city clip**. What the app has to do about it is in `docs/adr/0011-motion-video-provider.md`.

### The clips
14 of 15 paid clips, no refusals, plus the portrait and five ffmpeg clips. Bills: $2.904 by units × base price (H3 $0.600, Omni $1.041, Kling $1.260, portrait $0.003), $4.243 counted. Every dashboard amount so far fits the bills. The estimate of Kling, its billed units and the dashboard agree; $0.14 in the price list of fal is only a base unit, the price without sound is $0.084 per second.

Seam: the change from the last frame back to the first, in percent of brightness over the whole picture, and how many times the steps around it. Jump: the most sudden step inside the clip. Around 1× is ordinary movement.

| Photo | Model | Time | Billed | Seam | Jump inside |
|---|---|---|---|---|---|
| cat | H3 Max Turbo | 8 s | $0.120 | 0.47 % (1.3×) | 0.33 % (2.3×) at 1.2 s |
| cat | Omni Flash 1.2 | 33 s | $0.259 | 0.60 % (0.7×) | 0.86 % (1.3×) at 0.6 s |
| cat | Kling 3 Standard | 59 s | $0.252 | 0.52 % (2.0×) | 0.12 % (1.2×) at 0.5 s |
| cat | ffmpeg | under 1 s | $0 | 0.43 % (0.8×) | 1.65 % (1.0×) at 0.8 s |
| lake | H3 Max Turbo | 8 s | $0.120 | 0.42 % (3.8×) | 0.20 % (1.5×) at 2.8 s |
| lake | Omni Flash 1.2 | 59 s | $0.261 | 0.50 % (7.9×) | 0.30 % (5.7×) at 1.3 s |
| lake | Kling 3 Standard | 75 s | $0.252 | 0.54 % (2.8×) | 0.12 % (1.2×) at 2.2 s |
| lake | ffmpeg | under 1 s | $0 | 0.37 % (0.7×) | 1.50 % (1.0×) at 0.8 s |
| coffee | H3 Max Turbo | 7 s | $0.120 | 0.17 % (2.3×) | 2.51 % (14.6×) at 2.6 s |
| coffee | Omni Flash 1.2 | 61 s | $0.263 | 0.28 % (0.3×) | 0.92 % (1.9×) at 2.9 s |
| coffee | Kling 3 Standard | 68 s | $0.252 | 0.25 % (3.6×) | 0.04 % (1.2×) at 0.5 s |
| coffee | ffmpeg | under 1 s | $0 | 0.09 % (0.7×) | 0.44 % (1.0×) at 0.8 s |
| city | H3 Max Turbo | 8 s | $0.120 | 0.74 % (2.7×) | 0.51 % (2.1×) at 0.9 s |
| city | Omni Flash 1.2 | no result | not billed so far | | |
| city | Kling 3 Standard | 59 s | $0.252 | 0.72 % (1.5×) | 0.44 % (1.1×) at 2.6 s |
| city | ffmpeg | under 1 s | $0 | 0.62 % (0.7×) | 2.62 % (1.1×) at 0.9 s |
| person | H3 Max Turbo | 12 s | $0.120 | 0.37 % (3.2×) | 0.13 % (1.7×) at 2.8 s |
| person | Omni Flash 1.2 | 56 s | $0.258 | 0.47 % (2.1×) | 0.41 % (1.5×) at 1.1 s |
| person | Kling 3 Standard | 70 s | $0.252 | 0.43 % (2.3×) | 0.18 % (2.0×) at 0.9 s |
| person | ffmpeg | under 1 s | $0 | 0.31 % (0.9×) | 1.05 % (1.0×) at 2.2 s |

The numbers do not replace looking: a small object that jumps changes little, and a clip that hardly moves closes easily. In the coffee clip both H3 (at 2.6 s) and Omni (at 2.9 s) cut back to the first picture. The numbers show only the cut of H3; the human saw the one of Omni.

The last dashboard amount was $2.90, so the lost request was still not billed.

### Quality notes
From looking at still frames of each clip (the agent) and at the running clips on the page (the human).

| Photo | H3 Max Turbo | Omni Flash 1.2 | Kling 3 Standard |
|---|---|---|---|
| cat | Eyes close fully, ears turn back, tail swings | The most movement: eyes, mouth, a wide swing of the tail, which leaves the picture for a moment | One blink, otherwise nearly still |
| lake | Hardly moves | Hardly moves | Hardly moves |
| coffee | A thin haze, then a hard cut back to the first picture | Steam and swirls, the liveliest clip; then a cut back to the first picture 0.1 s before the end, smaller than that of H3 | Nearly still, no steam |
| city | Reflections ripple | no result | Reflections ripple |
| person | Eyes stay closed for a while; a strand of hair stands up | One blink, a natural face | One blink, a natural face |

No invented objects apart from the steam that was asked for, and no broken faces in the frames. ffmpeg only zooms, and closes every time.

### The human's choice, 2026-12-29
Default Omni Flash 1.2 ("the most alive"), fallback H3 Max Turbo by a setting, ffmpeg for "Slow zoom" and for the time when fal is down. Global budget $1 a day at the start. No repeats. Reasons, what speaks against Omni and what follows: `docs/adr/0011-motion-video-provider.md`.

## Verification (round 1)
On 2026-12-29, commit `d255767`.

| Check | Result |
|---|---|
| `pnpm lint`, `pnpm check-types`, Prettier | ✅ |
| `pnpm test` | ✅ 2130 tests: scripts 997, web 496, backend 494, `@repo/trpc` 143 |
| `pnpm build` | ✅ from Turbo's cache: nothing in `apps/` or `packages/` changed |
| `guards` | ✅ no violations, no warnings |
| Migrations, `pnpm test:e2e`, UI smoke test | Not run: no schema, no UI, no user flow |
| Diff scan | ✅ the fal key is not in the history of the branch and not in `~/motion-spike`; no media; no disabled check; `any` only with a reason; `e2e/acceptance` unchanged |

| # | Criterion | Evidence |
|---|---|---|
| 1 | Five photos × four candidates | ✅ 19 clips and one recorded failure (city with Omni) |
| 2 | Latency, cost, seam, quality note | ✅ tables in Results |
| 3 | Under $5, ledger not lower than the dashboard | ✅ dashboard $2.90, bills $2.904, ledger $4.243 |
| 4 | Prices, terms and retention from opened official pages | ✅ fal, Wikimedia and Google. ⚠️ Not opened: the OpenAI page about Sora, which plays no part in the choice |
| 5 | ADR with default, fallback, cost per clip | ✅ ADR 0011 |
| 6 | No key, clip or photo in git | ✅ diff scan |
| 7 | Roadmap facts corrected | ✅ `docs/roadmap.md`, `docs/stack.md`. Q1 in `epic-b.md` still says $2: a follow-up, because this branch must not change it |

Acceptance scenarios: none for this ticket.

Verdict: **PASS**

## Review (round 1)

Scope: `git diff origin/main...HEAD`, 15 files. I recomputed every number from `~/motion-spike/ledger.json`, `measures.json` and the clips (ffprobe, single frames). I did not repeat the review of the spending limits. I did not reopen the linked fal and Google pages, so their quotes (55 days, age 18, EEA/CH/UK, about $0.07 per second) are not confirmed again here.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | major | `docs/adr/0011-motion-video-provider.md:17`, `:63-65` (also `docs/tickets/T-B.1.md:251`, `:262`, `docs/roadmap.md:558`, the learning note) | **Omni's coffee clip has the same defect as H3's, but the ADR describes it more mildly.** Only H3 "cuts back to the first picture"; for Omni "the steam disappears". In fact the steam and the swirls on the coffee vanish between frames 70 and 71 (2.9 s), and the picture is back at the start photo. Distance to the first frame: Omni 1.09 % → 0.28 %, H3 2.36 % → 0.27 %. Omni's is smaller and later, but it is also a cut. The "Cons" of option A do not mention it, while those of option B list "a hard cut in the coffee clip". So the comparison favours the chosen model, and the human asked for honest cons. | Add to A's cons: "in the coffee clip steam and swirls vanish in one frame, 0.1 s before the end". In point 4, say that both models cut back to the first picture, and that the measure finds only H3's. Align the ticket, roadmap and learning note. |
| 2 | major | `scripts/spike/motion/measure.mjs:47-50` | **`jump` misses every cut when the first two frames are identical.** Then `steps[0]` is 0, `ratio` is 0, and `size - size / ratio` is `NaN`. `reduce` starts with that element, and every comparison with `NaN` is false. Confirmed: grey values `0,0,0,0,200,200,200,200,200,200` give `{ frame: 1, size: 0, ratio: 0 }`. No spike clip has a zero step, so **the published table is not affected**. But the ADR and roadmap offer this function to T-B.5 for refusing hard cuts, and there it would silently pass a clip with a still start. The tests have zero steps only at the end. | Have `describeStep` also return `excess: size - Math.max(0.02, ...around)` and compare that. Add a test with two equal first frames and a later cut. |
| 3 | minor | `docs/adr/0011-motion-video-provider.md:64` | The ADR does not say that Omni's lake clip has the worst seam ratio of all (7.9×) and an inner step of 5.7×, although it hardly moves and has no visible cut in the frames I looked at. A T-B.5 limit of, say, 5× would refuse this usable clip. Only one cut (14.6×) supports any limit. | Add the 7.9× and 5.7×, and say that a limit has to be calibrated on more clips. |
| 4 | minor | `docs/adr/0011-motion-video-provider.md:40`, `docs/roadmap.md:523`, `:542` | "ffmpeg stands in when fal is down" does not say who switches, or what a user gets who chose "Water and sky" or a custom prompt. An automatic zoom would contradict the ADR's own argument against another look without a visible reason. Also, "Slow zoom" always uses ffmpeg while other styles use fal, so one `ANIMATION_PROVIDER` value cannot select the adapter. "Parallax" is assigned to nobody. | State: by hand or automatic, which styles stay available, routing by style plus a setting for the AI model, and which adapter makes "Parallax". |
| 5 | minor | `docs/roadmap.md:537`, `:550`; `docs/adr/0011-motion-video-provider.md:49` | "Count failures per provider" cannot tell Omni from H3, because both are the provider fal. The `animation` table of T-B.2 has `provider` but no model, and one `cost` for both the reserved price and the bill. T-B.2 got no follow-up. | Add a T-B.2 follow-up: model (endpoint), reserved cost, billed cost (empty while unknown). Say "per model" in the ADR and T-B.4. |
| 6 | minor | `docs/roadmap.md:534`, `:574`; `docs/adr/0011-motion-video-provider.md:69` | Consent before the first loop and the limit to adults are visible behaviour, but `epic-b.md` has no scenario for them: in AB.1 "Animate" leads straight to the styles. The `write-acceptance` follow-up names only the $2 in Q1, and T-B.7 (UI, before T-B.8) has no follow-up. The spec and dialog could be built without consent, and the implementer may not change the scenarios. | Extend the follow-up: scenarios for consent and age, after the human's decision and before T-B.7. Add a pointer in T-B.7, also for the wait of about a minute. |
| 7 | minor | `docs/adr/0011-motion-video-provider.md:66-71`, `docs/roadmap.md:574` | Two points the ticket found for T-B.8 are lost: fal's use policy forbids deepfakes of people without consent (ticket line 58, "Also for T-B.8"), and `X-Fal-Store-IO: 0` does not cover logs of the model's owner (line 55). The 55 days are given only for the direct API, without saying that retention at Google through fal is unknown. | Add all three to point 5 of the ADR and to the T-B.8 follow-up. |
| 8 | minor | `docs/adr/0011-motion-video-provider.md:55`, `docs/roadmap.md:550` | "Until its bill is known" has no way to happen for a lost result: the units come in a header of the result that never arrives, and the ticket says that the key cannot see the dashboard. The worker would wait for a bill that never comes. | Say that the highest price stays counted for that day, unless a person corrects it. |
| 9 | minor | `docs/adr/0011-motion-video-provider.md:73-78`, `docs/roadmap.md:541` | Canceling at fal was not tried, and the ADR does not say so. T-B.3 has `cancel`, and AB.4 and Q2 depend on what a canceled job costs. | Add "cancel not tried; a canceled job keeps its highest price until a bill is known" to the ADR and the T-B.3 follow-up. |
| 10 | nit | `docs/adr/0011-motion-video-provider.md:75` | "The budget reserves $0.27 for a clip" is true only for Omni; the spike counted $0.16 for H3. The roadmap has it right for Omni. | "$0.27 for an Omni clip, $0.16 for H3". |
| 11 | nit | `scripts/spike/motion/local.mjs:20` | `zoomArguments` is exported, but nothing imports or tests it. | Drop the `export`. |

**Checked and correct**
- **Money**: bills $2.904 (H3 $0.600, Omni $1.041, Kling $1.260, portrait $0.003), counted $4.243, Omni $0.258 to $0.263. The direct API is about 14 % cheaper at the quoted price, and $1 a day is about 3 Omni loops.
- **Times and files**: all times match the ledger. Three of four Omni clips and four of five H3 clips are over 2 MB. All four Omni clips have a sound track; no other clip does. The seam and jump columns match `measures.json`.
- **Shapes**: 720 × 720 and 720 × 900 are right, and the proposal is marked as not tried.
- **The human's other requirements are there**: time limit and lost results outside the user's limit (AB.9), manual switch with reasons, sound removal, Google as partner with the age rules, the direct API as not tried, $1 as a setting. Q1 is the only place in `epic-b.md` that still says $2, and it has a follow-up.
- **Conventions**: `e2e/acceptance/**`, `apps/` and `packages/` are unchanged; no media in the diff, and I saw no key in it. The scope fits the ticket.

Verdict: **CHANGES REQUESTED**. The choice of Omni follows from the results and does not have to change. Finding 1 needs a few sentences, finding 2 a small fix and one test. Findings 3 to 9 are short text changes, best made in the same pass because later tickets build on them.

CHANGES REQUESTED: 0 blocker, 2 major, 7 minor, 2 nit

### Answers to round 1
All eleven findings are right and fixed.

- 1: measured again: Omni goes from 1.09 % to 0.28 % away from the first picture between frames 70 and 71, H3 from 2.36 % to 0.27 %. The ADR now names the cut in the cons of Omni and says that it is the same fault.
- 2: fixed, with a test. The published numbers did not change.
- 3 to 9: in the ADR and in the follow-ups of T-B.1 to T-B.8. Two of them are proposals of the agent, not yet decided: when fal is down, a person switches the fal styles off, and ffmpeg never replaces another style in silence (4).
- 10 and 11: fixed.

## Review (round 2)

Scope: `git diff 5c87fff..HEAD` (commit `c41f000`), read against the whole ADR, the roadmap follow-ups, `stack.md`, the learning note, the ticket and `epic-b.md`.

**Findings of round 1**

| # | Severity | State | Checked |
|---|---|---|---|
| 1 | major | closed | Omni's cut is now in the cons of option A, and point 4 calls it the same fault as H3's. Ticket, roadmap and learning note agree. |
| 2 | major | closed | `jump` now compares `excess`, so no `NaN` is left. My failing example now gives frame 4, and a second one with two equal first frames gives frame 8. `measure.test.mjs` passes (7 tests), and the new test covers the bug. I measured all 19 clips again: seam and jump are the same as in `measures.json`. |
| 3 | minor | closed | 5.7× and 7.9× are in the ADR, which says that the limit needs more clips and is not enough alone. The roadmap says the same. |
| 4 | minor | closed | The ADR now answers all four questions: a person switches, the style chooses between ffmpeg and fal, the setting names the model, "Parallax" is planned for ffmpeg. The proposal is marked in the ADR and the ticket. What is left is in findings 12 and 13. |
| 5 | minor | closed | T-B.2 has a follow-up for the model and two costs. The ADR and T-B.4 count per model. |
| 6 | minor | closed | Scenarios for consent and age come before T-B.7, after the human's decision. T-B.7 has its pointer. |
| 7 | minor | closed | The use policy, the logs of the model's owner and the unknown retention at Google are in the ADR. The T-B.8 follow-up has the first and the third, and the ADR holds the second. |
| 8 | minor | closed | The highest price stays for that day; only a person can correct it. |
| 9 | minor | closed | "Not tried" is in the ADR and in T-B.3. |
| 10 | nit | closed | $0.27 for Omni, $0.16 for H3. |
| 11 | nit | closed | `export` removed. |

**New findings**

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 12 | minor | `docs/roadmap.md:543-544` | Two neighbouring lines of T-B.3 disagree: the adapters are "Selected by `ANIMATION_PROVIDER`", and "the style chooses between ffmpeg and fal, a setting chooses the model at fal". Whoever builds T-B.3 cannot tell what `ANIMATION_PROVIDER` still selects. | Say what is left for it, for example `mock` or the real adapters, and that the fal model has a setting of its own. |
| 13 | minor | `docs/adr/0011-motion-video-provider.md:41`; `docs/roadmap.md`, follow-ups of T-B.1, T-B.6 and T-B.7 | The proposed switch for the fal styles has no ticket that builds it: T-B.7 only shows its effect. The existing switch cannot do the job, because with a budget of zero "no loop starts at all" (AB.18), "Slow zoom" included. The user would see unavailable styles, but the `write-acceptance` follow-up does not mention a scenario for that. T-B.7 also treats the switch as decided. | If the human agrees to the proposal: give the setting and the refusal in the API to T-B.6, and add the scenario to the `write-acceptance` follow-up. Until then, mark it as a proposal in T-B.7. |
| 14 | nit | `docs/roadmap.md:544`, T-B.5 follow-up | T-B.3 wants to check the price of a canceled job "with the budget of T-B.5", but T-B.5 comes later and its own follow-up does not mention this check. It could be forgotten. | Name the check in the T-B.5 follow-up. |

**Checked, no contradiction**
- `stack.md`, the ticket and the learning note agree with the ADR on ffmpeg, the coffee clips and the manual switch.
- AB.9, AB.17, AB.18, AB.24 and Q2 fit the ADR. The $2 in Q1 is still covered by its follow-up.
- `e2e/`, `apps/` and `packages/` are unchanged on the branch, and the new commit brings no media.
- As in round 1, I did not reopen the pages of fal and Google.

Verdict: **APPROVE**. Both major findings are closed, and nothing new blocks. Findings 12 to 14 are a few words in the roadmap: fix them now or keep them as follow-ups. The two proposals about the time when fal is down still need the human's yes or no.

APPROVE: 0 blocker, 0 major, 2 minor, 1 nit

### Answers to round 2
12 to 14 are fixed in the roadmap (wording only). The switch for the time when fal is down is marked as a proposal everywhere; the human decides.

## Second review (`/security-review`, 2026-12-29)
The human started `/security-review` on commit `bd1bce5`. A separate agent without earlier context read the six scripts in `scripts/spike/motion/` in full and ran nothing.

Result: **no HIGH or MEDIUM vulnerability**, nothing to fix. Checked: where the key can be sent (fixed fal addresses, no redirects), the key in logs, ledger and git, the download address, file paths, the calls of ffmpeg, parsing of answers, personal data. Considered and rejected: the price estimate also sends the photo, without the "do not store" header, but to the same provider; a crafted video for ffmpeg would need a compromised fal.

The human's adviser also read the final spending code and the ADR and found nothing that blocks (reported by the human).

## Decisions of the human after the review (2026-12-29)
Recorded in ADR 0011 and in the follow-ups in the roadmap.
1. When fal is down, a person switches the fal styles off by a setting, and "Slow zoom" keeps working.
2. Before the first loop with a fal style, a dialog says that the photo goes to fal and Google. The user confirms that they are 18 or older and agrees; the date is stored. "Slow zoom" needs no consent. Whether this is enough for Google's rule on apps for people under 18 stays open for T-B.8, before real users get Motion.
3. The budget is $1 a day. Q1, the consent and the switch go into one `write-acceptance` PR, in a separate session after this merge.

## Metrics
- Model: Claude Opus 5.6
- Second review (`/security-review` or `/code-review`, high-risk tickets only): ran (`/security-review`, 2026-12-29, no findings). Before that, the spending limits by a second `code-reviewer` subagent, before the paid calls and at every change (0 / 7 / 19 / 6, last verdict APPROVE)
- Started / shipped: 2026-12-28 / 2026-12-29 (PR open, the human merges)
- Review rounds: 2 for the ticket, 6 for the spending limits
- Findings (blocker / major / minor / nit): 0 / 2 / 9 / 3
- Acceptance scenarios run (passed / total): none for this ticket
- CI runs until green: 1
- Rescue interventions (count, reasons): 1 (the human and their adviser corrected the plan: a model about to be removed, a wrong price, limits that need another fal plan. The official pages were blocked in the sandbox, and the plan leaned on search extracts)
- Learning interventions (count, what): 0
- Money: $2.90 of $5
