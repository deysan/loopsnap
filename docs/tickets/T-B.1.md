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
### Goal
Know, from our own clips and not from marketing, which provider Motion uses by default and which one is the fallback, for less than $5.

### How the facts were checked (2026-12-28)
**Not yet good enough to spend money on.** The sandbox firewall blocks `ai.google.dev`, `fal.ai` and `commons.wikimedia.org`, so no official page was opened. The facts below come from a web search limited to the official domains, which returns extracts that can be old. "Unclear" marks where the extracts disagree or say nothing. Task 1 opens every linked page and corrects this section before the first paid call.

### Roadmap facts, checked again
| Roadmap says | Now |
|---|---|
| Sora API shut down on 2026-09-24 | Confirmed: [OpenAI deprecations](https://developers.openai.com/api/docs/deprecations). No replacement |
| Veo 3.1 preview retired on 2026-10-22 | Confirmed: [Gemini deprecations](https://ai.google.dev/gemini-api/docs/deprecations) |
| Gemini Omni Flash, about $0.07/s at 720p, 3–10 s | Price still right, but the model is now `gemini-omni-1.2-flash` and makes 3–15 s (3–10 s with a first and a last frame). The preview model is shut down and 1.1 is deprecated: [model](https://ai.google.dev/gemini-api/docs/models/gemini-omni-flash), [guide](https://ai.google.dev/gemini-api/docs/omni) |
| fal.ai has many models, priced per second | Mostly: some are priced per clip (Wan 2.2 Turbo) or per token (Seedance) |

### What we compare
All at 720p, without sound where it can be switched off. The photo is both the first and the last frame, because that should give a loop without a visible jump.

| # | Model | Price | Clip | Why |
|---|---|---|---|---|
| 1 | Gemini Omni Flash 1.2, through fal: [`google/gemini-omni-flash/v1.2/image-to-video`](https://fal.ai/models/google/gemini-omni-flash/v1.2/image-to-video) | $0.0819/s, plus input at $1.50 per 1M tokens | 3 s, about $0.25 | Named in the roadmap |
| 2 | Kling 3 Standard: [`fal-ai/kling-video/v3/standard/image-to-video`](https://fal.ai/models/fal-ai/kling-video/v3/standard/image-to-video) | $0.084/s with `generate_audio: false` (it is on by default, $0.126/s) | 3 s, about $0.25. Unclear: 3 s is documented for its sister models only; otherwise 5 s, $0.42 | Current mid-price model with a last frame |
| 3 | Wan 2.2 Turbo: [`fal-ai/wan/v2.2-a14b/image-to-video/turbo`](https://fal.ai/models/fal-ai/wan/v2.2-a14b/image-to-video/turbo) | $0.10 per clip | Length cannot be set; probably about 5 s | Cheapest, has a last frame |
| 4 | ffmpeg zoom and pan, in the sandbox | $0 | 3 s | The free fallback |

Left out: Seedance 2.5 ([$0.22/s at 480p, $0.47/s at 720p](https://fal.ai/models/bytedance/seedance-2.5/image-to-video)) costs too much for a free feature. [Wan 3.0](https://fal.ai/models/alibaba/wan-3.0/image-to-video) ($0.10/s) and [Wan 2.7](https://fal.ai/models/fal-ai/wan/v2.7/image-to-video) ($0.10/s, from 2 s, with a last frame) are the replacements if model 2 or 3 is gone or unusable.

### Decision for you: Omni through fal, or directly from Google
The roadmap says "direct". **I recommend fal for the spike.**

| | A. Everything through fal (recommended) | B. Omni directly from Google, the rest through fal |
|---|---|---|
| You pay in | $5 once | $5 to fal and at least $5 to Google, so over $5 in cash |
| Risk | The credit is the most that can be lost | Google's first payment can be higher; [a user reports €30](https://discuss.ai.google.dev/t/prepay-minimum-is-30-for-security-reasons-does-it-apply-only-to-the-first-purchase/189625). [Unused credit expires after 12 months and is not refunded](https://ai.google.dev/gemini-api/docs/billing) |
| Omni price | $0.0819/s | about $0.07/s: [$12 per 1M video tokens](https://ai.google.dev/gemini-api/docs/pricing) at about 5,792 tokens per second |
| What we do not learn | Google's own speed, refusals and API | — |

With A, the ADR compares Google's terms and price from its documents and says that the direct API was not tried. If Omni wins, T-B.3 can still use Google directly.

### Terms and data
| | fal.ai | Google Gemini API, paid (only for B, and for the ADR) |
|---|---|---|
| Commercial use | Allowed for models with the "Commercial use" badge ([FAQ](https://fal.ai/docs/documentation/model-apis/faq)). fal gives no promise that output is original or free of other people's rights ([API terms](https://fal.ai/legal/api-services)) | Ownership clause not found in the extracts; read the [terms](https://ai.google.dev/gemini-api/terms) |
| Training on our data | API terms: customer content is not used to build its products. The [general terms](https://fal.ai/legal/terms-of-service) (updated 2026-09-08) allow use of anonymized usage data | Not used to improve products on the paid service ([terms](https://ai.google.dev/gemini-api/terms), effective 2026-03-23) |
| Who else gets the photo | For models that run at a partner, the photo goes to that partner ([API terms](https://fal.ai/legal/api-services)). Expected for Omni (Google) and Kling; fal labels them. Task 1 checks each model | Google only |
| How long data is kept | Requests: 90 days by default, though another fal page says 30. `X-Fal-Store-IO: 0` switches it off. Files: unclear, "at least 7 days" or for ever, and public by link; a header sets an expiry ([retention](https://fal.ai/docs/documentation/model-apis/media-expiration), [headers](https://fal.ai/docs/documentation/model-apis/common-parameters)) | 55 days for abuse checks ([policy](https://ai.google.dev/gemini-api/docs/usage-policies)) |
| Age | 18, or the age of majority; we answer for our users ([terms](https://fal.ai/legal/terms-of-service), [use policy](https://fal.ai/legal/acceptable-use-policy)) | 18, and not in apps aimed at minors ([terms](https://ai.google.dev/gemini-api/terms)) |
| Region | Nothing found | For users in the EEA, Switzerland and the UK, only the paid service. Uploading images of minors is not supported there ([guide](https://ai.google.dev/gemini-api/docs/omni)) |
| Watermark | Depends on the model | Invisible SynthID in every video |

The age rules matter for the product: T-B.8 must decide how Motion is limited to adults.

### Cost
| Item | Count | Cost |
|---|---|---|
| Omni Flash 1.2, 3 s | 5 | $1.23, plus about $0.02 for input |
| Kling 3 Standard, 3 s | 5 | $1.26 |
| Wan 2.2 Turbo | 5 | $0.50 |
| Test portrait, [FLUX.1 schnell](https://fal.ai/models/fal-ai/flux/schnell), $0.003 per megapixel | up to 3 | $0.01 |
| ffmpeg | 5 | $0 |
| **Expected** | | **about $3.02** |
| Repeats, at most 3 clips | 3 | up to $0.76 |
| **Expected at most** | | **about $3.78** |

If Kling takes no less than 5 s, the expected cost is about $3.86, and the limit of $4.50 leaves room for one or two repeats.

### What stops the spending
1. **Prepaid credit: $5, no automatic top-up.** This is the real limit: at zero, fal [rejects requests](https://fal.ai/docs/documentation/model-apis/faq). Unclear: the extracts do not say whether fal has an automatic top-up. If you see one, leave it off.
2. **A narrow key**: only our four models, valid for 7 days ([keys](https://fal.ai/docs/documentation/model-apis/authentication/key-based)).
3. **A limit at fal**: lock the key at $4.50, if your account offers it. One fal page describes it for personal accounts, [another](https://fal.ai/docs/documentation/model-apis/faq) only for Enterprise. It reacts after [about a minute](https://fal.ai/docs/documentation/organizations/spending-controls), so it is not exact.
4. **The spike script**, tested with a fake provider before it gets the key:
   - without `--spend` it only prints what it would do and cost;
   - it writes the full price of a clip to a ledger file **before** sending the request, and refuses when the total would pass **$4.50**. A failed or refused clip stays counted;
   - one request at a time, only listed models, with fixed length, resolution and sound;
   - no automatic retry. If an answer is lost, it asks for the status of the same request and never sends it again;
   - it stops after two failures in a row, and when a price from fal's pricing API is higher than in this plan.
5. **One clip first.** I compare its cost on your fal dashboard with the ledger (you read me the number, because the key cannot see billing), and only then run the rest.

If something still goes wrong: delete the key in the fal dashboard. That stops it at once, and the most that can be lost is the $5.

### What you have to do
About the plan:
1. Say "approved", and A or B.

At fal (for A):

2. Create a personal account at <https://fal.ai>. No team, no subscription.
3. Buy **$5** of credit. fal's guides name a minimum of [$1](https://fal.ai/learn/tools/how-to-generate-ai-videos-with-an-api), but the plan needs about $3 to $4. Tax may come on top. It expires after 365 days and is not refunded. Leave automatic top-up off if there is one.
4. Create one key in the dashboard:
   - name `loopsnap-spike`, preset **API** (not FULL, not ADMIN), expiry 7 days;
   - allowed models, which cannot be changed later: `google/gemini-omni-flash/v1.2/image-to-video`, `fal-ai/kling-video/v3/standard/image-to-video`, `fal-ai/wan/v2.2-a14b/image-to-video/turbo`, `fal-ai/flux/schnell`.
5. If Spending Controls are offered: monthly threshold $4.50 for this key, with auto-lock.

On the Mac, **before** steps 3 and 4 if you want the prices confirmed first:

6. Allow the hosts:
   ```bash
   # reading only: official pages and test photos
   sbx policy allow network --sandbox loopsnap fal.ai:443,docs.fal.ai:443,ai.google.dev:443,commons.wikimedia.org:443,upload.wikimedia.org:443
   # the paid API
   sbx policy allow network --sandbox loopsnap queue.fal.run:443,api.fal.ai:443,rest.fal.ai:443,v3.fal.media:443,v3b.fal.media:443
   ```

In the sandbox (`sbx exec -it loopsnap bash`), not in Claude Code and not with `!`, because its output lands in the chat:

7. Store the key. The command asks for it and does not show it:
   ```bash
   FILE=~/.config/loopsnap-agent/fal-key
   read -rsp 'fal key: ' KEY && (umask 077 && printf '%s\n' "$KEY" > "$FILE") && chmod 600 "$FILE"; unset KEY
   ```
   The script reads this file and never prints it. The agent runs as the same user, so it could open the file: the limits above, not the file, are what protects you.
8. Say "continue".

After the spike: delete the key at fal and the file in the sandbox (`rm ~/.config/loopsnap-agent/fal-key`), and remove the hosts with `sbx policy rm network --sandbox loopsnap --resource <host>`.

For B, also: a Google AI Studio project with **prepaid** billing, the smallest amount it offers, auto-reload off, a [project spend cap](https://ai.google.dev/gemini-api/docs/billing) of $2 (it can react about 10 minutes late), and a key limited to the Gemini API, stored the same way as `gemini-key`. Leave Omni out of the fal key. Stop if Google asks for more than you want to pay.

### Hosts
| Host | What for |
|---|---|
| `fal.ai`, `docs.fal.ai`, `ai.google.dev` | Read the official prices and terms |
| `commons.wikimedia.org`, `upload.wikimedia.org` | Licence pages and test photos |
| `queue.fal.run` | Send a request, ask for its status, cancel it |
| `api.fal.ai` | Prices, and deleting the stored data of a request |
| `rest.fal.ai`, `v3.fal.media`, `v3b.fal.media` | Upload photos, download clips |
| `generativelanguage.googleapis.com` | Only for B. The sandbox reaches it already |

Not needed: fal's backup domains and `fal.run`. ffmpeg comes from the Debian mirror, which is allowed. `sbx policy approval ls` may show requests from my checks today; the commands above cover them.

### Test photos
| Subject | Photo | Licence |
|---|---|---|
| Person | A portrait of an adult who does not exist, made with FLUX.1 schnell as part of the spike | No real person. fal's page says commercial use is included |
| Pet | [Tuxedo cat on a dining table](https://commons.wikimedia.org/wiki/File:Tuxedo_Cat_Standing_on_a_Wooden_Dining_Table.jpg) | CC0, uploader's own work |
| Landscape | [Mountains reflected in a lake](https://commons.wikimedia.org/wiki/File:Mountains_reflected_in_a_lake_(Unsplash).jpg), Lake Ingalls | CC0, if it was on Unsplash before 2017-06-05, when Unsplash changed its licence. Otherwise [this lake from a plane](https://commons.wikimedia.org/wiki/File:Lake_in_Rocky_Mountains_from_airplane_38000_feet_up.JPG), CC0, own work |
| Food | [Coffee cup from above](https://commons.wikimedia.org/wiki/File:Coffee_cup_seen_from_above.jpg) | CC0 |
| City at night | [Cincinnati skyline across the river](https://commons.wikimedia.org/wiki/File:Downtown_Cincinnati_skyline_at_night.jpg) | CC0 |

I have not seen the photos yet. Before use I check each one for recognizable people, and its licence section. One generated face tests movement and quality, but not how a provider treats photos of real people; the ADR says so.

Every photo is cut to 9:16 (720 × 1280) once, so that all models get the same input.

### Scope
- In: the four candidates, a small spike script, measurements, the ADR, the learning note, corrected facts in `docs/roadmap.md` and `docs/stack.md`.
- Out: `AnimationProvider`, tables, queue, UI (T-B.2 to T-B.7), the OpenAI moderation check (T-B.8), T-F.11, Epic 13. No change in `apps/` or `packages/`.

### Design
- `scripts/spike/motion/`: the runner, the ledger and the fal client, with plain `fetch` and no new dependency. It stays in the repo because T-B.9 repeats the comparison on the same photos.
- Photos, clips and the ledger go to `~/motion-spike/`, outside git.
- Requests carry `X-Fal-Store-IO: 0` and a file expiry of one day. Afterwards the script tries to delete the stored data; unclear whether the API preset may do that. If not, the expiry does it.
- The same prompt per photo for every model, for example "steam rises slowly from the cup, the camera does not move".

Measured for each clip: time from request to finished file, price in the ledger, length and size, refusals with the reason, and the loop seam (similarity of the first and the last frame, and a look at the loop played three times). Quality notes cover faces and hands, invented objects, and whether it moves at all: with the same first and last frame, a model may return a still picture.

### Tasks
1. [ ] Open every linked page, correct prices, terms and "unclear" points here. Stop and tell the human if the expected cost rises above $4.50 or a term forbids our use.
2. [ ] Ledger and limits, with tests.
3. [ ] fal client with a fake server, with tests; dry run of the whole plan.
4. [ ] Photos: licences, crop. Install ffmpeg; make the five ffmpeg clips.
5. [ ] First paid clip; compare the ledger with the dashboard.
6. [ ] The other clips, then at most three repeats.
7. [ ] Measure; one page with all clips side by side for the human to look at.
8. [ ] `docs/adr/0011-motion-video-provider.md`: default, fallback, cost per clip, terms, what was not tried.
9. [ ] Correct the roadmap and `docs/stack.md`; learning note in Ukrainian.

### Test plan
Unit tests only, without network or key:
- the ledger refuses the clip that would pass $4.50, also after a restart and with a damaged ledger file;
- the price is written before the request is sent, and stays after a failure;
- without `--spend` nothing is sent; an unknown model, length or sound setting is refused;
- a lost answer to a submit stops the run and is not sent again; a lost status answer is asked again for the same request;
- two failures in a row stop the run; a higher price from the pricing API stops it;
- the key appears in no output and no error.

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
- **Prices or models change before the run**: task 1 and the pricing API check.
- **Clips longer than the 2–4 s of the roadmap** (Wan): cutting breaks the loop, so try playing it faster, and record it.
- **Formats**: Omni's guide names only 16:9 and 9:16. Motion must handle square and 4:5 photos; the ADR says what each model does with them, and T-B.5 solves it.
- **Five photos are few**: the result is a reasoned choice, not a benchmark. `AnimationProvider` keeps it changeable.
- Rollback: nothing in the app changes; delete the key.

High risk: yes — the script spends real money, so its limits get a second review before task 5.

### Deviations from course
None: beyond the course. Deviation from the roadmap, if you choose A: Omni Flash runs through fal, not directly.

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
