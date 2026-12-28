# T-B.1 — Spike: provider comparison and ADR

Status: BLOCKED: the human approves the plan, then creates a fal.ai account with $5 prepaid credit, stores the key in the sandbox and allows the hosts (see "What you have to do")
Lane: full
Branch: feat/T-B.1-provider-spike
PR: —
Learning note: docs/learning/T-B.1-provider-spike.md

## Roadmap entry
- Try at least Gemini Omni Flash (direct), two fal.ai models and a local ffmpeg effect on the same five test photos (people, pets, landscape, food, a city at night). Budget $5, keys provided by the human.
- Measure latency, cost per clip, quality notes, loop seam, content refusals, terms of use, data retention.
- **Output**: ADR choosing the default provider and a fallback; sample outputs kept outside git (or tiny, licence-free ones in `docs/`).

Asked by the human for this run: only the plan. No accounts, no paid calls, no keys in the chat. Prefer prepaid credit without automatic top-up.

## Course findings
None: beyond the course.

## Plan
The human chose **A: everything through fal** (2026-12-28). The rest of the plan waits for approval. Tasks 1 to 4 were allowed before it, because they need no key and no money.

### Goal
Know, from our own clips and not from marketing, which provider Motion uses by default and which one is the fallback, for less than $5.

### Facts, read on the official pages on 2026-12-28
All fal and Wikimedia pages linked here were opened. **The Google pages were not**: `ai.google.dev` now redirects to `aistudio.google.com`, which the sandbox does not allow. What this file says about Google directly comes from search extracts. The spike does not need it, the ADR does.

| Roadmap says | Now |
|---|---|
| Sora API shut down on 2026-09-24 | Confirmed by an extract of the [OpenAI deprecations](https://developers.openai.com/api/docs/deprecations) |
| Veo 3.1 preview retired on 2026-10-22 | Confirmed by an extract of the [Gemini deprecations](https://ai.google.dev/gemini-api/docs/deprecations) |
| Gemini Omni Flash, about $0.07/s at 720p, 3–10 s | Now version 1.2, 3–15 s, at most 10 s with an end image. $0.0819/s through fal |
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
- **Money**: credit is bought in advance, expires after 365 days and is not refunded. Prices exclude tax. A [guide of fal](https://fal.ai/learn/tools/how-to-generate-ai-videos-with-an-api) gives $1 as the smallest top-up. No page mentions an automatic top-up, so look for one when you pay.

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
1. **$5 of prepaid credit.** The only limit that holds even if our code is wrong. At zero, fal rejects requests.
2. **The key**: four models, 7 days ([keys](https://fal.ai/docs/documentation/model-apis/authentication/key-based)). It limits what can be called, **not how much** is spent: [Spending Controls](https://fal.ai/docs/documentation/organizations/spending-controls) are for enterprise plans.
3. **The script** (`scripts/spike/motion/`):
   - without `--spend` it sends nothing;
   - before each request it asks fal for the price, for free, and stops when that is higher than planned or unknown;
   - it writes the highest price to the ledger **before** it sends, and keeps it counted after a failure;
   - a lost answer stops everything until a person has looked; the request is never sent again;
   - it stops after the first clip until the dashboard amount is entered, and when the dashboard shows more than the ledger;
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
Allowed: `fal.ai`, `ai.google.dev`, `commons.wikimedia.org`, `upload.wikimedia.org`. Needed for the paid part: `queue.fal.run` (requests), `api.fal.ai` (prices), `v3.fal.media` and `v3b.fal.media` (download). `rest.fal.ai` is no longer needed: photos travel inside the request, so no copy is uploaded first. Optional, for the ADR: `aistudio.google.com`.

### Scope
- In: the four candidates, the spike script, measurements, the ADR, the learning note, corrected facts in `docs/roadmap.md` and `docs/stack.md`.
- Out: `AnimationProvider`, tables, queue, UI (T-B.2 to T-B.7), the moderation check (T-B.8), T-F.11, Epic 13. No change in `apps/` or `packages/`.

### Tasks
1. [x] Open the linked pages; correct prices, terms, retention, cost. Google's pages are still open.
2. [x] Ledger and limits, with tests.
3. [x] fal client with a fake fal, with tests; dry run.
4. [x] Photos and ffmpeg clips: 4 of 5. The fifth needs the portrait from task 5.
5. [ ] Portrait, then the first paid clip (H3); compare the ledger with the dashboard.
6. [ ] The other clips, then repeats if there is room.
7. [ ] Measure; one page with all clips side by side for the human to look at.
8. [ ] `docs/adr/0011-motion-video-provider.md`: default, fallback, cost per clip, terms, what was not tried.
9. [ ] Correct the roadmap and `docs/stack.md`; learning note in Ukrainian.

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
- **Formats**: Omni makes only 16:9 and 9:16. Motion must handle square and 4:5 photos; the ADR says how each model treats them, T-B.5 solves it.
- **Five photos are few**: the result is a reasoned choice, not a benchmark.
- Rollback: nothing in the app changes; delete the key.

High risk: yes — the script spends real money, so its limits get a second review before task 5.

### Deviations from course
None: beyond the course. Deviation from the roadmap, chosen by the human: Omni Flash runs through fal, not directly. So Google's own speed, refusals and API are not tried.

## Metrics
- Model: Claude Opus 5.6
- Second review (`/security-review` or `/code-review`, high-risk tickets only):
- Started / shipped: 2026-12-28 /
- Review rounds:
- Findings (blocker / major / minor / nit):
- Acceptance scenarios run (passed / total):
- CI runs until green:
- Rescue interventions (count, reasons):
- Learning interventions (count, what):
