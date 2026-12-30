# T-B.3 — AnimationProvider and adapters

Status: shipped
Lane: full
Branch: feat/T-B.3-animationprovider-and-adapters
PR: [#146](https://github.com/deysan/loopsnap/pull/146) (the live check passed on 2026-12-30)
Learning note: docs/learning/T-B.3-animationprovider-and-adapters.md

## Roadmap entry

- Interface in the style of `StorageProvider`: `submit`, `getStatus`, `fetchResult`, `cancel`.
- Adapters: `mock` (deterministic, instant, for tests and CI), `ffmpeg` (free: "Slow zoom" and "Parallax", see below), and fal with the two models of [ADR 0011](adr/0011-motion-video-provider.md) (Omni Flash 1.2, H3 Max Turbo). `ANIMATION_PROVIDER` chooses between `mock` and the real ones.
- **Follow-up of T-B.1**: `fetchResult` can fail although the status says "completed"; the contract tests cover it. What a canceled job costs at fal was not tried: check it with the budget of T-B.5. With the real adapters, the style chooses between ffmpeg and fal, and a second setting chooses the model at fal. Take the headers from `scripts/spike/motion/fal.mjs` (keep no request, delete the file after a day, no repeat, no other model). Leave `scripts/spike/motion/` in place: T-B.5 deletes it, after the live check below has passed.
- One shared contract test suite that every adapter must pass.
- **"Parallax"** (decided by the human on 2026-12-29, after free test clips from the five spike photos): the photo as a card that tilts in front of a large blurred copy of itself, with a thin light edge so that it stays visible on dark photos. It runs on our own machine and is treated exactly like "Slow zoom": free, no consent, goes on when fal is down or the global budget is used up, counts for the user's 3 loops, and stops only when the budget is set to 0.
  - The recipe below made all five clips (720 × 1280), whose loops all close (the seam is no bigger than the steps beside it). It also ran on one photo cut to 720 × 720 and 720 × 900; those two seams were not measured. One clip takes about 7 seconds. Port it to the style of this repo and keep the numbers. "Slow zoom" is in `scripts/spike/motion/local.mjs`.
  - Known and accepted: the photo is about 20 % smaller than the frame, and dark parts of the blurred background can show faint lines.

  ```js
  /** `width` x `height` is the size of the clip, in the shape of the photo; both even. */
  export function cardArguments(photo, clip, width, height) {
    const FPS = 24,
      FRAMES = 72;
    const w = 2 * width,
      h = 2 * height; // twice the size, scaled down at the end: smooth edges
    const wave = (name, n) => `${name}(2*PI*${n}/${FRAMES})`; // a full turn, so the loop closes
    const [sin, cos] = [wave('sin', 'on'), wave('cos', 'on')];
    const corners = [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ].map(
      ([x, y], i) =>
        `x${i}='W/2+(${x})*W*0.405*(1+(${y})*0.030*${cos}+(${x})*0.035*${sin})+W*0.030*${sin}':` +
        `y${i}='H/2+(${y})*H*0.405*(1+(${x})*0.045*${sin}+(${y})*0.020*${cos})+H*0.010*${cos}'`,
    );
    const tilt = `perspective=${corners.join(':')}:sense=destination:eval=frame:interpolation=linear`;
    const drift = `x='(iw-ow)/2+${0.09 * w}*${wave('sin', 'n')}':y='(ih-oh)/2+${0.05 * w}*${wave('cos', 'n')}'`;
    const graph = [
      `[0]scale=${w}:${h}:flags=lanczos,format=gbrp,loop=${FRAMES - 1}:1,setpts=N/${FPS}/TB,split=2[a][b]`,
      // the background: larger, blurred, darker, moving against the card
      `[a]scale=${width}:${height},gblur=30,eq=brightness=-0.10:saturation=1.15,scale=${1.25 * w}:${1.25 * h}:flags=bicubic,crop=${w}:${h}:${drift},format=gbrp[back]`,
      // the card with its light edge; the mask cuts off the outer 6 pixels, so 6 of 12 stay
      `[b]format=yuv444p,drawbox=c=white@0.45:t=12,format=gbrp,${tilt}[card]`,
      `color=white:s=${w}x${h}:r=${FPS},format=gray,drawbox=c=black:t=6,${tilt},split=2[m][s]`,
      `[s]scale=${width / 2}:${height / 2},gblur=12,format=gray,geq=lum='lum(X,Y)*0.5',scale=${w}:${h},format=gbrp[shadow]`,
      `color=black:s=${w}x${h}:r=${FPS},format=gbrp[black]`,
      `[back][black][shadow]maskedmerge[under]`,
      `[m]format=gbrp[mask]`,
      `[under][card][mask]maskedmerge,scale=${width}:${height}:flags=area,format=yuv420p[v]`,
    ].join(';');
    // -framerate: without it a photo is read at 25 fps, and the loop loses a frame at the seam
    return [
      '-loglevel',
      'error',
      '-y',
      '-framerate',
      `${FPS}`,
      '-i',
      photo,
      '-filter_complex',
      graph,
      '-map',
      '[v]',
      '-frames:v',
      `${FRAMES}`,
      '-r',
      `${FPS}`,
      '-an',
      '-c:v',
      'libx264',
      '-crf',
      '20',
      '-movflags',
      '+faststart',
      clip,
    ];
  }
  ```

- **Money** (decided by the human on 2026-12-29): the steps of the ticket driver make no paid request and never open the fal key. Tests and CI use `mock`, `ffmpeg` and a fake fal server.
- **Live check**: the ticket also builds a small script that sends real requests through the new fal adapter. Only a person starts it; no test, CI job or driver step does.
  - A hard limit of $0.50 in total, over all runs. Before each request the script sets aside the highest price ($0.16 for H3, $0.27 for Omni) and refuses when the sum would pass the limit. It never sends a request again when the answer was lost.
  - Order: one H3 clip first (about $0.12), then one Omni clip (about $0.26).
  - When: in a chat session, after the driver has opened the PR and before the merge, and only after the human's yes. The human provides the fal key. The PR is not merged before the check has passed.

## Course findings

None: beyond the course.

## Plan

### Goal

The app can turn a photo into a short clip through one interface, whoever makes the clip: a fake for tests, ffmpeg on our own machine, or a model at fal. The user sees nothing yet. The worker (T-B.4) will be the first caller.

### Facts checked for this plan (2026-12-29)

- The pages of [Omni](https://fal.ai/models/google/gemini-omni-flash/v1.2/image-to-video/api) and [H3](https://fal.ai/models/minimax/h3-max-turbo/image-to-video/api) still have the fields and the prices per second that the spike used ($0.0819 at 720p, $0.04 at 768p). The base prices behind the bill are only in the price list, which needs the key, so the live check compares them.
- [Canceling](https://fal.ai/docs/documentation/model-apis/inference/queue) is `PUT …/requests/{id}/cancel`: 200 `OK` (was still in the queue, never runs), 202 `CANCELLATION_REQUESTED` (may still finish), 400 `ALREADY_COMPLETED`, 404 `NOT_FOUND`. The page says nothing about the bill.
- The addresses of a request can be built from owner, app and id. In the ledger of the spike they equal the ones fal returned, for Omni and H3. So the id is enough, and `animation.provider_job_id` holds everything.
- **CI has no ffmpeg**: it is not in the software list of the `ubuntu-26.04` runner, which our CI uses. The workflow, `.github/actions/` and `vitest.config.ts` have a code owner. The integration tests need Docker anyway, so ffmpeg runs there in a container. No owned file changes.
- Both recipes were tried with ffmpeg 7.1 in the image `mwader/static-ffmpeg:7.1.1` (amd64 and arm64), on one photo at 720 × 720, 720 × 900, 720 × 404, 160 × 90, 90 × 160 and 64 × 64. Every clip has 72 frames. The seam of "Parallax" is 1.0 to 1.4 times the steps beside it, that of "Slow zoom" 0.4 to 1.8 times. "Parallax" took 2.7 to 5.7 s at a width of 720 and 0.3 s at 90 × 160, so tests use small clips.

### Scope / Out of scope

In:

- the interface, its errors, the adapters `mock`, `ffmpeg` and `fal`, and the choice between them;
- the settings `ANIMATION_PROVIDER`, `ANIMATION_FAL_MODEL` and `FAL_KEY`;
- one contract test suite for all adapters;
- the script for the live check, with its hard limit. It is built and tested here, not run.

Out, with the ticket that does it:

- the queue, retries, time limit per job, writing to `animation`, and importing the new module into an app: T-B.4;
- filling a photo up to 9:16 or 16:9, blending the seam, removing the sound, GIF and poster, the 2 MB limit, storing files: T-B.5;
- limits, budget, the switch for the fal styles, the consent: T-B.6;
- the word `test:fail-once` of the fake provider (`epic-b.md`): it depends on the user, whom a provider does not know, so T-B.6 adds it. `test:refuse` and `test:check-down` belong to the safety check (T-B.8).

### Design

Everything is in `apps/backend/src/animations/`; the adapters are in `providers/` below it. No table, migration, route or UI changes.

#### The interface (`providers/animation.provider.ts`)

```ts
interface AnimationProvider {
  readonly name: 'mock' | 'ffmpeg' | 'fal';
  submit(request: AnimationRequest): Promise<AnimationJob>;
  getStatus(job: AnimationJob): Promise<AnimationJobStatus>;
  fetchResult(job: AnimationJob): Promise<AnimationResult>;
  cancel(job: AnimationJob): Promise<CancelOutcome>;
}
```

| Type                 | Fields                                                                                                                                     |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `AnimationRequest`   | `image: Buffer`, `preset`, `prompt: string \| null`, `model: string \| null`                                                               |
| `AnimationJob`       | `id`, `model: string \| null`: the columns `provider_job_id` and `model`. With `provider` they are all that another process needs to go on |
| `AnimationJobStatus` | `{ state: 'queued' \| 'processing' \| 'completed' \| 'canceled' }` or `{ state: 'failed', reason }`                                        |
| `AnimationResult`    | `video: Buffer` (MP4), `billedCostUsd: number \| null` (null: unknown, 0: free)                                                            |
| `CancelOutcome`      | `canceled` (it does not run), `requested` (it may still finish), `finished` (too late). None of them says that nothing is billed           |

The model is part of the request and of the job, not read from the setting at that moment. The price was reserved for that model, and the setting can change while a job runs.

"Completed" means that the provider has stopped working, not that there is a clip. Only `fetchResult` proves that.

All failures are an `AnimationProviderError` with a `kind`, a short `reason` for developers (`[\w.]{1,60}`, never free text from an answer) and `billedCostUsd` when a bill is known:

| `kind`        | Thrown by       | Meaning for the caller                                                         |
| ------------- | --------------- | ------------------------------------------------------------------------------ |
| `refused`     | `submit`        | The provider surely did not take the request. `retryable` is true for 429 only |
| `unknown`     | `submit`        | The answer was lost. **Never send it again**, and keep the reserved price      |
| `unavailable` | the other three | Ask again later; asking is free. The caller's time limit ends this             |
| `failed`      | `fetchResult`   | There will be no clip                                                          |

#### Choosing (`providers/animation-providers.ts`, module `providers/animation-providers.module.ts`)

- One table says where each preset runs: `slow_zoom` and `parallax` at `ffmpeg`, the other three at `fal`. `isFalPreset(preset)` is exported, because T-B.6 needs the same answer for consent, switch and budget.
- `AnimationProviders.choose(preset)` returns `{ provider, model, maxCostUsd }` for a new loop. `get(name)` returns the adapter for a stored job.
- `ANIMATION_PROVIDER=real`: the table decides, and the setting `ANIMATION_FAL_MODEL` gives the model at fal. `ANIMATION_PROVIDER=mock`: always the mock with model `null`. It keeps the made-up price $0.27 for the fal styles and 0 for the others, because AB.17 and AB.18 test the budget with it.
- `get` with a provider that this process does not have is an error with a clear message.
- The module exports `AnimationProviders`. No app imports it yet; T-B.4 does. `onModuleDestroy` stops running ffmpeg processes.

#### Models at fal (`providers/fal-models.ts`)

| Value of `ANIMATION_FAL_MODEL` and of `animation.model` | Endpoint                                       | Highest price | Base price per billed unit |
| ------------------------------------------------------- | ---------------------------------------------- | ------------- | -------------------------- |
| `gemini-omni-flash-1.2` (default)                       | `google/gemini-omni-flash/v1.2/image-to-video` | $0.27         | $0.0273                    |
| `h3-max-turbo`                                          | `minimax/h3-max-turbo/image-to-video`          | $0.16         | $0.025                     |

The input is that of the spike (3 seconds, 720p or 768P, the photo as first and last frame, H3 without sound and without prompt expansion). Omni gets `16:9` for a wide photo and `9:16` for every other one, until T-B.5 fills the photo up. Prompts: a fixed text for `subtle_motion` and for `water_and_sky`, both ending with "The camera does not move."; for `custom_prompt` the user's own text, unchanged.

#### The fal adapter (`providers/fal-animation.provider.ts`)

- Plain `fetch`, given to the constructor, so that no test can reach the network by accident. The addresses are constants, not settings: the key cannot be sent anywhere else. `redirect: 'error'` and 60 s per request.
- The photo goes inside the request as a JPEG data address (longest edge 1280, first frame only, no metadata, transparent parts white). The upload is WebP; the spike tried only JPEG.
- `submit` sends exactly one request with the headers of the spike: `X-Fal-Store-IO: 0`, `X-Fal-Object-Lifecycle-Preference` with one day, `X-Fal-No-Retry: 1`, `x-app-fal-disable-fallback: true`, `X-Fal-Request-Start-Timeout: 600`. 400, 401, 402, 403, 404, 422 and 429 are `refused`. Everything else without a valid id is `unknown`: another status, no answer, broken JSON.
- `getStatus`: `IN_QUEUE`, `IN_PROGRESS`, `COMPLETED`. `COMPLETED` with `error` or `error_type` is `failed`, with `client_cancelled` it is `canceled`. Any other answer is `unavailable`.
- `fetchResult`: 200 with a file → download. 422 → `failed`. 200 without a file → `failed` (`no_file`). Everything else, also "Request not found", → `unavailable`: this is the lost result of T-B.1. The bill is `X-Fal-Billable-Units` × base price, rounded to 6 decimals; missing, zero or senseless units give `null`. An error carries the bill, too.
- Download without the key, only from `https://*.fal.media`, no redirect, at most 50 MB counted while reading. What does not start like an MP4 (`ftyp`) is `failed` (`not_a_video`). A broken download is `unavailable`.
- Answers are read with Zod. No error or log contains the key, the prompt, the photo or the text of an answer.

```mermaid
sequenceDiagram
  participant W as Caller (worker, T-B.4)
  participant P as fal adapter
  participant Q as queue.fal.run
  participant F as fal.media
  W->>P: submit(photo, preset, prompt, model)
  P->>Q: POST endpoint (once)
  alt answer lost
    P-->>W: error "unknown": never send again
  else taken
    Q-->>P: request_id
    P-->>W: job
  end
  loop until the state is final
    W->>P: getStatus(job)
    P->>Q: GET …/status
  end
  W->>P: fetchResult(job)
  P->>Q: GET …/requests/{id}
  alt result there
    Q-->>P: address, billed units
    P->>F: GET file, without the key
    P-->>W: video, bill
  else not found
    P-->>W: error "unavailable": ask again until the time limit
  end
```

#### The ffmpeg adapter (`providers/ffmpeg-animation.provider.ts`, recipes in `providers/ffmpeg-recipes.ts`)

- Both recipes keep the numbers of the spike and of the roadmap. "Slow zoom" gets the size as a parameter: scaled to four times the clip, as before (2880 for 720).
- The clip has the shape of the photo and fits into 720 × 1280, both sides even. A smaller photo is scaled up, so that edge, blur and tilt look the same on every photo. sharp makes the still picture at the size of the clip; ffmpeg reads only this file, under a fixed name in a folder of its own.
- A job lives in the memory of the process. `submit` starts ffmpeg and returns at once. A job that the process does not know (after a restart) is `failed` (`job_lost`): it cost nothing, so the caller may start it again.
- ffmpeg starts without a shell and gets only `PATH` as environment, so it never sees `FAL_KEY`. After 2 minutes it is killed (`timeout`). The last 2000 characters of its error output go to the log; the `reason` is only `ffmpeg_failed` or `ffmpeg_missing`.
- `cancel` kills the process. The folder is deleted after a failure or a cancel, one hour after the end of a finished job (checked at the next `submit`), and when the app stops. Until then `fetchResult` can be repeated.
- The adapter gets a function `run(args, signal)`. The app passes the one that starts `ffmpeg` from `PATH`, the integration test one that runs `docker run` (the image has no shell to keep a container open for `docker exec`).
- It does not limit how many clips are made at once. The worker does (T-B.4).

#### The mock (`providers/mock-animation.provider.ts`)

- Answers at once with the same tiny MP4 (3 s, moving, at most 5 KB), stored as base64 in `mock-clip.ts`, so that neither ffmpeg nor a copied file is needed.
- With `custom_prompt` these words of `epic-b.md` work: `test:slow` (ready after 10 s), `test:fail` (`failed`), `test:hiccup` (the first `getStatus` is `unavailable`), `test:hang` (stays `processing`). The word and the start time are part of the job id, so a restarted worker sees the same job.
- It bills $0.25 for a fal style and 0 for the others.
- Added while coding: the word `test:lost` ("completed", but the result never arrives). The contract needs this case from every adapter, and T-B.4 needs it for AB.9.

#### Config (`config/env.ts`, `.env.example`, `dev.passThroughEnv` in `turbo.json`)

| Variable              | Values                          | Default                                                         |
| --------------------- | ------------------------------- | --------------------------------------------------------------- |
| `ANIMATION_PROVIDER`  | `mock`, `real`                  | `mock`: nobody pays without having asked for it                 |
| `ANIMATION_FAL_MODEL` | the two of the table above      | `gemini-omni-flash-1.2`                                         |
| `FAL_KEY`             | one fal key (`[\w:.-]{20,300}`) | none; needed with `real`, and the message never shows the value |

#### The live check (`live-check/main.ts`, `live-check/live-check.ts`, `live-check/ledger.ts`)

Built like `db:seed`: `pnpm --filter backend motion:live-check <command>` compiles into `build/` and runs there.

| Command                       | What it does                                                         |
| ----------------------------- | -------------------------------------------------------------------- |
| none                          | Shows the plan, the limit and what was counted so far. Sends nothing |
| `h3 --photo <file> --spend`   | Sends the first clip                                                 |
| `omni --photo <file> --spend` | Sends the second one; refused until an H3 clip is done               |
| `resume`                      | Fetches the result of a request that fal has, without a new request  |

- It uses the adapter itself, and only adds the money rules around it.
- **Limit**: $0.50 over all runs, counted in millionths of a dollar. The ledger is `~/loopsnap-live-check/ledger.json`. Before a request its highest price is written there and to the disk (`fsync`, then rename). It is not lowered when a smaller bill comes. Only `refused` takes it out again. H3 and Omni together count $0.43.
- **Never twice**: an entry without an answer (`unknown`, or the script died) or with an open request blocks every new request. A damaged ledger also blocks. A lock file keeps out a second run at the same time.
- Before it reserves, it compares the base price with the price list of fal (free). This also finds a wrong key.
- It refuses to send without `--spend`, in a step of the ticket driver (`LOOPSNAP_FACTORY_RUN`) and in CI (`CI`).
- The key comes from the file `~/.config/loopsnap-agent/fal-key` with mode 600, as in the spike, so it is in no command line and no environment.
- It asks for the result for at most 15 minutes, stores the clip next to the ledger, and prints time, size and bill. A bill above the highest price or an unknown bill is an error.

No ADR: ADR 0011 already holds the hard choices, and the rest stays inside one folder.

### Tasks

- [x] 1. The interface with its types and `AnimationProviderError`; the contract suite as a function `describeAnimationProvider(name, harness)` in `providers/testing/`, left out of the build; the mock with its clip, and the contract run against it.
- [x] 2. The three settings in `config/env.ts` with unit tests, `.env.example` and `turbo.json`.
- [x] 3. `ffmpeg-recipes.ts` (size of the clip, both recipes) and the function that starts ffmpeg, with unit tests that need no ffmpeg (Node plays the program).
- [x] 4. The ffmpeg adapter with unit tests on a fake `run`, and `test/ffmpeg-animation.int.test.ts`: the contract and the measure of the seam with the real ffmpeg in a container (image pinned by tag and digest).
- [x] 5. `fal-models.ts`, the fal adapter, and a fake fal server on `node:http` in `providers/testing/`; the contract and the tests of its own.
- [x] 6. `AnimationProviders` and its module, with tests of the choice for every preset and setting.
- [x] 7. The live check with its ledger, tested against the fake fal server and a temporary folder; the script in `package.json`.
- [x] 8. Docs: "Motion" in `docs/architecture.md` (interface, kinds of errors, who may send again), the row in `docs/stack.md` (ffmpeg 7.1, the test image), a runbook `docs/runbooks/motion-live-check.md`, and the follow-ups below in `docs/roadmap.md`.

Follow-ups to write into the roadmap (task 8):

- T-B.4: import the module; the integration tests that start the app must set `ANIMATION_PROVIDER=mock`, because a developer's root env file may say `real`; one "Parallax" at a time; `job_lost` may be started again, `unknown` never.
- T-B.5: `scripts/agent/setup.sh` does not install ffmpeg, so a new sandbox has none (it has a code owner: the human adds it). `custom_prompt` does not ask for a still camera, which the filling needs.
- T-B.6: `test:fail-once`; `playwright.config.ts` has a code owner and must start the backend with `ANIMATION_PROVIDER=mock`, before anything can send a request.
- T-B.10: refuse `mock` in production.

### After the PR is open: the live check

Not a task of the implement step, and no step of the driver does it. In a chat session, after the human's yes and with their key: first H3, then Omni. **The PR is not merged before both have passed**, although autonomy is HIGH. The result goes into this file. `ship-ticket` writes this condition into the PR.

**Result: passed on 2026-12-30.** One request for each model, both answered at the first try. No `resume`, no lost answer.

| | H3 Max Turbo | Omni Flash 1.2 |
|---|---|---|
| Sent (UTC) | 2026-12-30 09:39:14 | 2026-12-30 09:40:10 |
| Time until the clip was stored | 8 s | 41 s |
| Size | 2.9 MB (3,055,734 bytes) | 2.2 MB (2,257,806 bytes) |
| Clip | 768×1344, 73 frames at 24 fps, no sound | 720×1280, 72 frames at 24 fps, with a sound track |
| Bill | $0.1200 (highest price $0.16) | $0.2542 (highest price $0.27) |
| Request id | `01a2c651-74dd-7cb1-bd65-16c4545675f8` | `01a2c652-5008-76f0-bccf-a7cc431dcfe8` |

- **Total: $0.3742** billed, $0.43 of the $0.50 counted. The human compared the bills with the dashboard of fal: about $3.28 in total, as expected (the spike's $2.904 and this check).
- Photo: the lake of the spike, style "Subtle motion". Both clips show it, and the ripples in the reflection move, but only faintly, like the spike's clips of the same photo.
- Omni added a bird that is not in the photo. It flies in and leaves before the end, so the seam is fine. Follow-up in T-B.5.

### Test plan

Contract, the same cases for `mock`, `ffmpeg` and `fal`:

- `submit` returns a job with an id; two equal requests give two jobs;
- the job reaches `completed`; `fetchResult` gives an MP4 and a bill that is a number or null; asking twice gives the same clip;
- `completed`, but `fetchResult` fails: an `AnimationProviderError` of kind `failed` or `unavailable`, never an empty clip;
- a job that fails: `getStatus` says `failed` with a reason, `fetchResult` throws `failed`;
- `cancel` of a running job, then its state is never `completed` with a clip (for `requested` the harness lets the job end as canceled); `cancel` of a finished job is `finished`;
- a job object that was turned into JSON and back works;
- no error contains the prompt.

Unit:

- env: defaults; `real` without a key; a bad key is refused without showing it; an unknown provider or model.
- Recipes: size for a tall, a wide, a square, a 4:5 and a tiny photo, always even; the arguments of both recipes at 720 × 1280 equal the ones of the roadmap and the spike.
- Starting ffmpeg: exit code, missing program, stop by signal, `FAL_KEY` not in its environment, long error output is cut.
- ffmpeg adapter: time limit, unknown job, folders gone after failure, cancel, one hour and stop of the app; a fal preset is `refused`.
- fal adapter: exact body for each model and preset; every header; exactly one request in every case, also after 500, 408, a cut connection and broken JSON; each refusal status, 429 `retryable`; each state; failed with a bill; "Request not found"; bill 9.48933 units of Omni = $0.259059, 4.8 of H3 = $0.12; missing, zero and text units; a file on another host, over `http`, behind a redirect, too large without `Content-Length`, not an MP4; the key goes only to `queue.fal.run`; each answer to a cancel; status and result use the model of the job after the setting has changed.
- Choice: every preset with `mock` and `real`; both models; a stored job of a provider that is not there.
- Mock: each word, also in a new instance; the words do nothing with other presets; the clip has 2 to 4 seconds (read from its `mvhd` box).
- Live check: nothing is sent without `--spend`, in a driver step, in CI, with a wrong price, over the limit, with an open or unclear entry, with a damaged ledger, with a lock, or for Omni before H3; the price is on the disk before the request arrives at the fake server; a lost answer, then a second run: still one request; `resume` sends no new one.

Integration (ffmpeg 7.1 in a container, small clips): the contract; 72 frames at 24 per second, H.264, `yuv420p`, no sound, shape of the photo for tall, wide and square; the seam of both recipes is at most twice the biggest of the six steps around it, and the clip moves; one clip of each recipe at full size (time limit 60 s). The seam of the small clips is measured without compression loss (`-crf 0`), that of the full-size clips in their real quality: at 90 pixels the loss alone is up to 2.3 times the steps around the seam of "Slow zoom", while the movement itself closes (1.0 times). Measured while coding.

E2e: none new, because there is no user flow. There is no change to a client cache.

### Acceptance criteria

1. `mock`, `ffmpeg` and `fal` implement `submit`, `getStatus`, `fetchResult` and `cancel`, and pass the same contract suite.
2. The suite has the case "completed, but no result", for every adapter.
3. With the default settings no request can leave the machine: the provider is `mock`. `real` without a key stops the start with a message that names `FAL_KEY` and not its value.
4. With `real`, "Slow zoom" and "Parallax" run in ffmpeg and the other three at fal, with the model of the setting. A stored job keeps its own model.
5. A request to fal has the five headers of the spike and is sent once. A lost answer is `unknown`, a sure refusal `refused`.
6. The bill of the two known clips of the spike comes out exactly; an unknown bill is null, not 0.
7. The key goes only to `queue.fal.run` (and to `api.fal.ai` in the live check). No key, prompt or text of an answer is in an error or a log. ffmpeg does not get the key.
8. Both recipes have the numbers of the roadmap and the spike. The clips have the shape of the photo, 3 seconds, no sound, and a seam within the limit of the test plan.
9. A canceled ffmpeg job leaves no process and no folder.
10. The live check cannot count more than $0.50 over all runs, never repeats a request without an answer, sends H3 before Omni, and refuses in a driver step and in CI.
11. The tests need no ffmpeg on the machine and no key, and reach no provider. No file with a code owner changes. `scripts/spike/motion/` is unchanged.
12. **Before the merge, not in the verify step**: the live check has passed for H3 and for Omni.

No scenario of `epic-b.md` names T-B.3, and there is no `epic-b.spec.ts` yet. What the file says about the fake provider is in criterion 1 and in the tests of the mock, except the three words named under "Out". The "Then" lines themselves belong to T-B.6 to T-B.9.

### Risks

- **Money.** A second request for the same loop is the expensive mistake. Hence one request per `submit`, no SDK, `unknown` as its own kind, and tests that count requests. High-risk (Motion cost control): the ticket needs the second review.
- **The live check can end without a clip**, because Omni lost 1 of 5 results in the spike. A second Omni clip does not fit under $0.50. Then the human decides.
- **Prices can change.** The highest prices are constants. The live check compares the base price once; later a bill above the reserved price is the sign, and T-B.4 has to warn about it.
- **A test image from a third party** (Docker Hub, 113 MB): pinned by digest, used only in tests. If Docker Hub does not answer, CI fails, as it does for PostgreSQL.
- **Time on CI**: one full-size "Parallax" takes about 7 s here and longer on 4 cores. All others are small.
- **Rollback**: revert the PR. No data changes, and no app uses the module yet.

### Deviations from course

None: the course has no Motion.

## For the human

<!-- only for `· you build` tickets: the parts the human writes, their files and tests, and pointers -->

## Review (round 1)

<!-- review-change: findings table · verdict -->

## Verification (round 1)

Run on 2026-12-30 at `ab128f1`. `origin/main` has nothing that the branch lacks. Everything that could be run passes. One check that the skill asks for is **not run**: A2.3 needs `pnpm dev`, which a step of the driver must not start.

### Commands

| Check | Result |
|---|---|
| `pnpm lint`, `pnpm lint:root` | ✅ 8 of 8 tasks, no warnings |
| `pnpm check-types` | ✅ 6 of 6 tasks |
| `pnpm format:check` | ✅ |
| `pnpm test` | ✅ trpc 185, web 496, backend 805, scripts 998 tests |
| `pnpm build` | ✅ 4 of 4 tasks (from Turbo's cache) |
| `node scripts/ci/guards.mjs` | ✅ no violations. 2 warnings: say in the PR body why `apps/backend/package.json` (script `motion:live-check`) and `turbo.json` changed |
| Migrations | not due: no schema and no migration changed |
| `pnpm test:e2e` | not run, not due: no UI, auth, upload or other user flow changed, and no app imports the new module |
| Scan of the diff | ✅ no secret, no env file except the example, no transcript, no new `any`, no disabled check. One `skipIf` for Windows, which has no file modes |

The tests of the animations and the settings were run a second time, only to list their names: 254 unit tests and 17 with the real ffmpeg 7.1 in a container, all passed.

### Tried by hand

- The built backend with `ANIMATION_PROVIDER=real` and no key: exit code 1, `FAL_KEY: is required when ANIMATION_PROVIDER is real`. With a bad key: exit code 1, and the value is not in the output.
- The built ffmpeg adapter with the ffmpeg 7.1.6 that this sandbox has: the running process has only `PATH` in its environment. After `cancel` there was no process and no folder. At 720 × 1280 "Slow zoom" took 1.3 s and "Parallax" 8.3 s. After `close` no folder was left.
- `motion:live-check` with an empty home folder: without a command it shows the plan and sends nothing. `h3 … --spend` and `omni … --spend` are refused in this step (exit code 1) and write no ledger. No paid request was made and no key was opened.

### Acceptance criteria

| # | Result | Evidence |
|---|---|---|
| 1 | ✅ | The 7 contract cases pass for `MockAnimationProvider`, `FalAnimationProvider`, and `FfmpegAnimationProvider` with a fake and with the real ffmpeg |
| 2 | ✅ | "never gives an empty clip when the job is completed without a result", in all four runs |
| 3 | ✅ | "takes the mock without any setting"; the backend started by hand without a key and with a bad one |
| 4 | ✅ | "lets the style decide, with … at fal" for both models; "asks about a job at its own model" for both |
| 5 | ✅ | "sends the headers that keep the photo private and the price fixed"; "sends once and calls the answer lost after …" (7 cases); "takes status … for a sure refusal" (7 cases) |
| 6 | ✅ | "computes the bill of …" for 9.48933 units of Omni and 4.8 of H3; "does not know the bill when fal does not say it"; senseless units |
| 7 | ✅ | "sends the key to the queue of fal and not to the host of the file"; "sends the key only to fal: its queue and its price list"; "gives the code of a refusal, not its text"; the contract looks for the prompt in the errors; the environment of the real process |
| 8 | ✅ | "makes slow_zoom / parallax as the human chose it"; "makes a loop in the shape of a … photo" (8 cases: 72 frames, 3 s, one stream, seam); "closes in its full size and real quality" for both |
| 9 | ✅ | "has stopped the process and deleted the folder when a cancel returns"; the same with the real process |
| 10 | ✅ | "sends H3, then Omni, and counts their highest prices"; "has the price on the disk before the request arrives"; "never sends again after a lost answer"; "refuses Omni before H3", "refuses a full limit"; "sends and asks nothing when LOOPSNAP_FACTORY_RUN / CI is set"; refused by hand in this step |
| 11 | ✅ | The real ffmpeg of the tests runs in a container without a network, and fal is a local fake server. No changed path has a code owner, and `scripts/spike/motion/` has no diff |
| 12 | ✅ (after this step) | The live check passed in a chat on 2026-12-30: "After the PR is open: the live check" |

### Acceptance scenarios

No scenario names T-B.3, and there is no `epic-b.spec.ts`. The diff of `e2e/acceptance` is empty.

- A2.2 — not due: `docker-compose.yml` did not change.
- A2.3 — ❌ **not run**. It is by hand only, and due because the branch changes the `dev` task in `turbo.json`: three names (`ANIMATION_PROVIDER`, `ANIMATION_FAL_MODEL`, `FAL_KEY`) are new in `passThroughEnv`. A dry run of Turbo, which starts nothing, accepts the file, lists the three names, and has the `dev` commands of web and backend as before. So a problem is unlikely, but this does not show that both apps start and stop.

UI smoke test: not due, there is no UI.

### What is missing

No defect was found, so there is nothing for `implement-ticket` to fix. The human:

1. checks out this branch and runs `pnpm dev`. Both apps report ready, `http://localhost:3000/login` shows the sign-in page, and `http://localhost:4000/api/health` answers. After Ctrl+C nothing listens on ports 3000 and 4000;
2. writes the result with the date below this list, sets `Status: verifying` here and in `docs/progress.md`, commits, and starts the driver again with `--retry`. Round 2 can then take A2.3 from that note.

**Result, 2026-12-30: A2.3 ✅ passed.** The agent ran it in a chat session, not in a driver step, at the human's request, at `1db880f`:

- Before: nothing listened on ports 3000 and 4000, and the local database was up. `pnpm dev` ran on a terminal with the values of `.env.example`; no `ANIMATION_*` variable and no `FAL_KEY` was set.
- Start: the output showed both apps as ready (`web:dev: ✓ Ready in 278ms`, `backend:dev: Backend ready on http://localhost:4000/api`).
- `http://localhost:3000/login` answered 200 with the sign-in page ("Sign in to your account", email and password fields). `http://localhost:4000/api/health` answered 200 with `{"status":"ok","database":"up"}`.
- Stop: Ctrl+C ended `pnpm dev` in 0.2 s with exit code 0. No process of its session was left, and nothing listened on ports 3000 and 4000.

Verdict: **FAIL** (A2.3 could not be run in this step)

## Verification (round 2)

Run on 2026-12-30 at `05c7953`. Since round 1 (`ab128f1`) only this file has changed, plus the status in `docs/progress.md`, which is back to its text of round 1. No code, setting or test differs, and `origin/main` has nothing that the branch lacks. So this round covers the one open check, A2.3, and what an edit of the docs can break.

### Commands

| Check | Result |
|---|---|
| `git diff ab128f1..HEAD -- . ':!docs'` | ✅ empty: the results of round 1 hold for this code |
| `pnpm format:check` | ✅ |
| `pnpm lint:root` | ✅ no warnings |
| `node scripts/ci/guards.mjs` | ✅ no violations, the same 2 warnings as in round 1 (`apps/backend/package.json`, `turbo.json`: explain both in the PR body) |
| `git diff origin/main...HEAD -- e2e/acceptance scripts/spike/motion` | ✅ empty |
| `pnpm lint`, `check-types`, `test`, `build` | not repeated: passed in round 1 on the same code. CI runs them again on the PR |
| Migrations, `pnpm test:e2e`, UI smoke test | not due, for the reasons in round 1 |

### Acceptance scenarios

- A2.3 — ✅ — not run in this step, which must not start `pnpm dev`. The evidence is the note of 2026-12-30 at the end of round 1: a chat session ran it at `1db880f`, both apps were ready and answered 200, and after Ctrl+C no process and no listener was left. The code is the same since then.
- A2.2 — not due: `docker-compose.yml` did not change.
- No scenario names T-B.3.

### Acceptance criteria

1 to 11: ✅, with the evidence of round 1. 12 was not part of this step: the live check for H3 and Omni passed later, in a chat on 2026-12-30.

Verdict: **PASS**

## Review (round 1)

Headless reviewer with Read, Grep and Glob only.

Summary: I found no blocker and no major problem: two minor findings and two nits. **What I read:** all code, tests, config and docs in the diff. I skipped most of the part that adds the ticket file, because I read that file directly. I compared the code with the plan, the spike (`fal.mjs`, `local.mjs`, and the endpoint and price lines of `models.mjs`), the Motion lines of ADR 0011, the fake-provider words in `epic-b.md`, and CODEOWNERS. **Paid requests** - `submit` sends one request, with the five headers of the spike. - The refusal statuses equal those of the spike. Everything else without a valid id is `unknown`. - Endpoints, base prices and the unit `seconds` equal the spike's. **Key and privacy** - The key goes only to `queue.fal.run`, and to `api.fal.ai` in the live check. Redirects are refused, and the file is downloaded without the key. - Errors carry only short codes. ffmpeg gets only `PATH`. **Live check** - The highest price is on the disk before the request is sent, and only a refusal takes it out of the count. - An unclear, open or damaged ledger blocks new requests, and so does a lock. - H3 comes before Omni. The script refuses in CI and in a driver step; the variable name matches `scripts/agent/driver-step.mjs`. **ffmpeg** - I compared both recipes with the roadmap and the spike by eye. The numbers are the same. - Cancel, timeout, close and cleanup look right for a single process. **Scope:** the list of changed files has nothing under `e2e/acceptance/` or `scripts/spike/motion/`, and no path with a code owner. There are no earlier findings to judge. **Not checked, because I could not run commands** - I ran no test, lint, type check, build or guard. For those I rely on the verification notes. - I did not see the ffmpeg clips or their seams, and did not check the digest of the test image. - The behaviour of spawn at the file descriptor limit (first finding) is from reading only. - I did not check fal's current API, prices or cancel answers. Only the live check can confirm them, and it is still open.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | minor | apps/backend/src/animations/providers/run-ffmpeg.ts:41 | When the process has run out of file descriptors (EMFILE/ENFILE), Node's spawn returns before it creates the stdio pipes, so `child.stderr` is undefined. `child.stderr.setEncoding` then throws before the `error` listener is attached. The promise rejects, but Node still emits `error` on the next tick with no listener, and that ends the whole backend or worker process instead of failing one loop. This comes from reading the code and from my knowledge of Node's source. I did not reproduce it. | Attach the `error` and `close` listeners directly after `spawn`, before touching `child.stderr`, and tolerate a missing `stderr`. Add a unit test with a mocked spawn if that is cheap. |
| 2 | minor | apps/backend/src/animations/providers/ffmpeg-animation.provider.ts:131 | For a job this process does not know, `cancel` answers `canceled` ("it does not run") and `getStatus` answers `job_lost`. That holds only after a restart. If the API process cancels or asks while the worker process (T-B.4, a separate image in T-B.10) is running the job, the answer is false: ffmpeg goes on in the worker, and `job_lost` invites a second start. The interface comment on `AnimationJob` ("all another process needs to go on with it") hides this. The docs say that the jobs live in memory, but no follow-up says that only the process that submitted the job may call the adapter. | State in the class comment and in the T-B.4 and T-B.6 follow-ups in docs/roadmap.md that cancel and status of an ffmpeg job must go through the worker that submitted it. The same applies to a canceled mock job, because `canceled` is an in-memory set. |
| 3 | nit | apps/backend/src/animations/live-check/live-check.ts:190 | After a paid submit, the request id is written to the ledger first and printed second. If that write fails (disk full, damaged file), the script ends without showing the id. The entry stays `reserved`, so no money rule breaks, but `resume` cannot fetch the paid clip and the person has to search the dashboard without an id. | Log the request id before calling `update`. |
| 4 | nit | docs/learning/T-B.3-animationprovider-and-adapters.md:32 | The example calls `describeProvider('mock', mockHarness)`, but the function in the repo is `describeAnimationProvider`. A reader who searches for the name in the note finds nothing. | Use the real function name in the example. |

High risk: yes — Motion cost control: the change adds the adapter that sends paid requests to fal, the reserved prices, the handling of FAL_KEY, and a script that spends real money under a $0.50 limit. The second review must be recorded before the merge. The live check for H3 and Omni (criterion 12) must also pass before the merge.

Verdict: **APPROVE**. Findings (blocker / major / minor / nit): 0 / 0 / 2 / 2.

## Verification (round 3)

Run on 2026-12-30 at `79d5497`. After round 2 the second review and review round 1 led to fixes in the code (bill of fal, start of ffmpeg, live check, colours of the clips), so all checks ran again. `origin/main` has nothing that the branch lacks.

### Commands

| Check | Result |
|---|---|
| `pnpm lint`, `pnpm lint:root` | ✅ 8 of 8 tasks, no warnings |
| `pnpm check-types` | ✅ 6 of 6 tasks |
| `pnpm format:check` | ✅ |
| `pnpm test` | ✅ trpc 185, web 496, backend 817 (12 more than in round 1), scripts 998 tests |
| `pnpm build` | ✅ 4 of 4 tasks |
| `node scripts/ci/guards.mjs` | ✅ no violations, the same 2 warnings as before (`apps/backend/package.json`, `turbo.json`: explain both in the PR body) |
| `git diff origin/main...HEAD -- e2e/acceptance scripts/spike/motion` | ✅ empty |
| Migrations | not due: no schema and no migration changed |
| `pnpm test:e2e`, UI smoke test | not due: no UI, auth, upload or other user flow changed, and no app imports the new module |
| Scan of the diff | ✅ no secret (the keys in the tests are made up), no env file except the example, no transcript, no new `any`, no disabled check. The one `skipIf` for Windows is that of round 1 |

The tests of the animations and the settings ran a second time, only to list their names: 264 unit tests and 19 with the real ffmpeg 7.1 in a container, all passed.

### The fixes since round 2

| Fix | Result | Evidence |
|---|---|---|
| Bill of fal in full precision | ✅ | "computes the bill of …" for `1.7999999999999998`, `5.920000000000001` and `0.30000000000000004` units; `1.`, `1.7.9` and 21 decimals stay unknown |
| ffmpeg that cannot be started | ✅ | "fails, and does not end our process, when no file descriptor is left" (with a replaced `spawn`) |
| No paid request after one without a known bill | ✅ | "refuses H3 after a clip without a bill", "refuses Omni after an older request without a bill"; a refused request does not block the next one |
| The id of a paid request is shown before the ledger is written | ✅ | "shows the id of a paid request also when the ledger cannot be written" |
| Colours in BT.709, with tags | ✅ | "shows the colours of the photo, as BT.709" for both recipes; `ffprobe` on two clips made by hand says `tv`, `bt709` |

### Tried by hand

- The compiled ffmpeg adapter with the ffmpeg 7.1.6 of this sandbox: the running process has only `PATH` in its environment, although `FAL_KEY` was set to a made-up value. After `cancel` no process and no folder was left, and none after `close`. At 720 × 1280 "Slow zoom" took 0.5 s and "Parallax" 7.8 s, 72 frames each. The first try used old files in the ignored folder `build/`, which `pnpm build` does not write (it writes `dist/`); the results here are from after compiling `build/` again.
- The compiled live check with an empty home folder: without a command it shows the plan and sends nothing. `h3 … --spend` and `omni … --spend` are refused in this step (exit code 1) and write no ledger. No paid request was made and no key was opened.

### Acceptance criteria

| # | Result | Evidence |
|---|---|---|
| 1 | ✅ | The 7 contract cases pass for the mock, for fal, and for ffmpeg with a fake and with the real program |
| 2 | ✅ | "never gives an empty clip when the job is completed without a result", in all four runs |
| 3 | ✅ | "takes the mock without any setting"; "needs a key for the real providers"; "stops startup on a bad fal key without printing it". The start by hand is from round 1: the settings have not changed since |
| 4 | ✅ | The tests of `AnimationProviders.choose`; "asks about a job at its own model" for both models |
| 5 | ✅ | "sends the headers that keep the photo private and the price fixed"; "sends once and calls the answer lost after …"; "takes status … for a sure refusal" |
| 6 | ✅ | "computes the bill of …" for 9.48933 units of Omni and 4.8 of H3, and the cases above; senseless units give null |
| 7 | ✅ | "sends the key only to fal: its queue and its price list"; "gives the code of a refusal, not its text"; the contract looks for the prompt in the errors; the environment of the real process |
| 8 | ✅ | "makes slow_zoom / parallax as the human chose it" (the recipe plus only the BT.709 settings); "makes a loop in the shape of a … photo" (8 cases); "closes in its full size and real quality" for both |
| 9 | ✅ | "cancels a running job, which then has no clip"; the cancel by hand with the real process |
| 10 | ✅ | "sends H3, then Omni, and counts their highest prices"; "has the price on the disk before the request arrives"; "never sends again after a lost answer"; "refuses Omni before H3", "refuses a full limit"; "sends and asks nothing when LOOPSNAP_FACTORY_RUN / CI is set" |
| 11 | ✅ | The tests use ffmpeg in a container and a local fake of fal. No changed path has a code owner, and `scripts/spike/motion/` has no diff |
| 12 | ✅ (after this step) | The live check for H3 and Omni passed in a chat on 2026-12-30: "After the PR is open: the live check" |

### Acceptance scenarios

No scenario names T-B.3, and there is no `epic-b.spec.ts`.

- A2.2 — not due: `docker-compose.yml` did not change.
- A2.3 — ✅ — not run in this step, which must not start `pnpm dev`. The evidence is the note at the end of round 1 (passed at `1db880f`). Since then `turbo.json`, the `package.json` files with the `dev` scripts and `docker-compose.yml` have not changed, and no app imports the code that has.

Verdict: **PASS**

## Review (round 2)

Headless reviewer with Read, Grep and Glob only.

Summary: No blocker and no major finding: two minor and one nit. **What I read:** all code, tests, config and docs in the diff. I read the ticket file directly instead of its part of the diff. I compared the fal adapter with `scripts/spike/motion/fal.mjs`, "Slow zoom" with `local.mjs`, the endpoints and base prices with `models.mjs`, the mock's words with `epic-b.md`, and the changed paths with CODEOWNERS. **Earlier findings (round 1):** - 1 (ffmpeg without file descriptors): fixed. The listeners are attached before `stderr` is touched, a missing `stderr` is tolerated, and there is a test. - 2 (jobs known only to one process): fixed for ffmpeg in comments, architecture and roadmap. The part about the mock is still open, see the second finding. - 3 (id shown before the ledger is written) and 4 (function name in the learning note): fixed. **Fixes of the second review:** - Unrounded units of fal are now read as a bill, and senseless ones stay unknown. - An entry without a known bill blocks every further paid request. - The BT.709 options are the only difference from the chosen recipes, and a test compares the exact arguments. **Money and key:** `submit` sends one request with the five headers of the spike. Everything that is not a sure refusal is `unknown`. The highest price is on the disk before the request is sent. The live check refuses in CI and in a driver step. **Scope:** nothing under `e2e/acceptance/` or `scripts/spike/motion/` is in the diff, and no changed path has a code owner. **Not checked, because I could not run commands:** - I ran no test, lint, type check, build or guard. I rely on verification round 3 for those. - I did not see the clips, their seams or their colours, and did not check the digest of the test image. - I did not check fal's current API, prices, bills or cancel answers. Only the live check can confirm them, and it is still open.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | minor | apps/backend/src/animations/live-check/live-check.ts:276 | When fal reports a failed job, `billOfFailure` asks for the bill exactly once and turns every error into null, including a transient `unavailable` (cut connection, status 5xx). `finish` then stores the final state `failed` without a bill. `resume` only looks at `submitted` entries, so it never asks again, and the new `unbilled` rule in ledger.ts refuses every later request. One lost free answer, or a failure that fal does not bill (for example its start timeout), therefore ends the live check for good. The runbook offers no legal way on: it says to compare with the dashboard, and also not to edit the ledger. No money is at risk, because it fails closed, but criterion 12 can then not be met without breaking the runbook. | Let an `unavailable` without a known bill pass through, so that the loop in `waitForResult` asks again until its deadline and the entry stays `submitted` for `resume`. Add a test with status `COMPLETED` plus an error, and a result that is cut once and then gives 422 with units. Also say in the runbook what the human does when the dashboard shows that a failed request cost nothing. |
| 2 | minor | apps/backend/src/animations/providers/mock-animation.provider.ts:35 | This is the open half of finding 2 of round 1, and the ticket gives no reason for leaving it. A canceled mock job is remembered only in the `canceled` set of one instance. If the API process cancels a `test:slow` or `test:hang` job, the worker still sees `processing` and then `completed` with a clip. The comment of the class ("a restarted process sees the same job") and the one on `AnimationJob` ("all another process needs ... except for ffmpeg") say the opposite. The follow-ups for T-B.4 and T-B.6 in docs/roadmap.md name only ffmpeg. | Say in the class comment and in the `AnimationJob` comment that a cancel of the mock is known only to the process that made it, and write "ffmpeg and mock" in the T-B.4 and T-B.6 follow-ups. |
| 3 | nit | docs/architecture.md:239 | "The key goes only to `queue.fal.run`" is not exact: the live check also sends it to `api.fal.ai` for the price list (`PRICES` in live-check.ts), as criterion 7 and the test "sends the key only to fal: its queue and its price list" say. | Add "and, in the live check, to `api.fal.ai`". |

High risk: yes — Motion cost control: the change adds the adapter that sends paid requests to fal, the reserved prices, the handling of FAL_KEY and a script that spends real money under a $0.50 limit. The second review is recorded in the ticket's Metrics (/code-review high, 4 findings, all fixed). The live check for H3 and Omni (criterion 12) is still open and must pass before the merge.

Verdict: **APPROVE**. Findings (blocker / major / minor / nit): 0 / 0 / 2 / 1.

## Metrics

- Model: claude-opus-5-6
- Second review (`/security-review` or `/code-review`, high-risk tickets only): ran (/code-review high, 2026-12-30, 4 important, all confirmed and fixed, each with a test: the bill of fal with more than 12 decimals was read as unknown; ffmpeg that cannot start for lack of file descriptors ended the whole process, also finding 1 of review round 1; after a request without a known bill the live check could send another paid one; the ffmpeg clips had the colours of BT.601 without a tag, now BT.709 with tags, movement and edge unchanged). Fixed with them: findings 2 to 4 of review round 1
- Started / shipped: 2026-12-29 / 2026-12-30 (PR open; the live check, criterion 12, passed on 2026-12-30)
- Review rounds: 2
- Findings (blocker / major / minor / nit): 0 / 0 / 4 / 3 (2 minor and 2 nits in round 1, 2 minor and 1 nit in round 2). Round 1 is fixed, except the mock half of finding 2, which is finding 2 of round 2. Of round 2 the nit is fixed in the ship step, and so is the part of finding 2 in the docs. Open in the code, as follow-ups in T-B.4: finding 1 (the live check passed without meeting it) and the two comments of finding 2
- Acceptance scenarios run (passed / total): 1 / 1 (A2.3, by hand in a chat session); none is tagged with this ticket
- CI runs until green: 1
- Rescue interventions (count, reasons): 1 (verification round 1 was blocked: A2.3 needs `pnpm dev`, which a driver step must not start, so the human had it run in a chat session)
- Learning interventions (count, what): 0

### Steps run by the driver
| Step | Result | Code | Model | Turns | Minutes | Output tokens | Cached tokens | Estimate, $ |
|---|---|---|---|---|---|---|---|---|
| plan | done | e3b0c44298fc | claude-opus-5-6 | 32 | 6.4 | 42010 | 1369642 | 2.3 |
| implement | failed | af16f2bd08a2 | claude-opus-5-6 | 38 | 16.1 | 95525 | 4129673 | 4.39 |
| implement | done | af16f2bd08a2 | claude-opus-5-6 | 15 | 1 | 3867 | 466455 | 0.76 |
| verify | blocked | af16f2bd08a2 | claude-opus-5-6 | 26 | 3.3 | 13002 | 727114 | 1.38 |
| verify | PASS | af16f2bd08a2 | claude-opus-5-6 | 9 | 0.6 | 2846 | 236225 | 0.43 |
| review | APPROVE | af16f2bd08a2 | claude-opus-5-6 | 19 | 1.1 | 7837 | 402220 | 1.44 |
| polish | skipped |  | claude-opus-5-6 | 0 | 0 | 0 | 0 | 0 |
| verify | PASS | b962fe7af973 | claude-opus-5-6 | 21 | 3 | 8816 | 645613 | 0.91 |
| review | APPROVE | b962fe7af973 | claude-opus-5-6 | 20 | 1.1 | 7442 | 385913 | 1.51 |
| ship | done | b962fe7af973 | claude-opus-5-6 | 14 | 1.5 | 9187 | 572749 | 0.98 |
