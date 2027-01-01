# T-B.8 — Safety

Status: shipped
Lane: full
Branch: feat/T-B.8-safety
PR: https://github.com/deysan/loopsnap/pull/167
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
None: beyond the course.

## Plan
### Goal
Before a photo and a prompt leave the app, they are checked, and the user knows and agrees who gets them, and can take that back. Nobody can flood Motion with requests, and everybody can report somebody else's loop.

### Scope / Out of scope

In:

- the check of photo and prompt before every loop with a fal style, with its result on record and a clear message for each outcome;
- the limit of 10 attempts in 10 minutes;
- version 2 of the consent (OpenAI, the line about rights), and taking the consent back in "Edit profile";
- "Report" on somebody else's loop;
- the three findings and the axe scan left from T-B.7.

Out:

- The checkbox at sign-up: T-B.11. A suggested prompt: T-B.9.
- A page for reading reports, and hiding a reported post (Q9): the human reads the table, a runbook has the queries.
- A check of ordinary posts and of the two free styles (ADR 0014).
- A real request to OpenAI. No agent has a key. The adapter is tested against a fake server; the first real check is the human's, with the runbook.
- The two ideas of T-B.7 that wait for the human (a message outside the dialog, pausing the feed behind a dialog).
- A general limit of requests per second. Refused requests are not attempts, so many of them at once can still hold the connections of the pool for a moment. Suggested follow-up.

The label "AI-generated" is there since T-B.7; nothing changes.

**This is a high-risk ticket** (cost control of Motion, a new authorization rule, a migration on a table with data), so it needs the second review.

### Design

ADRs: [0014](../adr/0014-motion-safety-check.md) (what is checked, decided by the human) and [0015](../adr/0015-safety-check-in-the-worker.md) (new: the check runs in the worker). Backend paths are in `apps/backend/src/`, web paths in `apps/web/src/`.

#### Way of a loop with a fal style

```mermaid
sequenceDiagram
  participant B as Browser
  participant API as animations.create
  participant DB as PostgreSQL
  participant W as Worker
  participant O as OpenAI
  participant F as fal
  B->>API: style, photo, prompt
  API->>DB: consent, open loop, loops of today, attempts, budget
  API->>DB: loop (queued, price reserved) and job
  API-->>B: queued
  W->>O: smaller photo and prompt, without a lock
  alt allowed
    W->>DB: allowed, then claim
    W->>F: submit
  else refused or no answer
    W->>DB: failed, reason, price 0
  end
  B->>API: animations.get
  API-->>B: failed, with `failure`
```

**An attempt is a row in `animation`.** A request that is refused earlier stores no row, as today. A loop that fails counts neither for the day nor, when nothing was sent, for the budget (T-B.6), but its row still counts as an attempt.

#### Data: migration `0012_motion_safety` (only additions)

`animation`:

| Column | Meaning |
|---|---|
| `check_result` text, null | `allowed`, `refused`, `unreachable`, `not_needed`. Null: not checked yet, or a loop from before T-B.8 |
| `checked_at` timestamptz, null | when the check answered or was given up |
| `check_categories` text[], null | the flagged categories of a refusal, for developers. Names only, never the text |

Constraints: `animation_check_result_known`; `animation_checked_at_matches` (`checked_at` is there exactly for `allowed`, `refused` and `unreachable`; a null result needs an empty `checked_at`). Old rows have null in all three, so the migration cannot fail on them. The index `(user_id, created_at)` already serves the count of attempts.

`post_report` (`posts/posts.schema.ts`): `id`, `post_id` (cascade), `user_id` (who reports, cascade), `reason` text with a check, `created_at`. Unique `(user_id, post_id)`, index on `post_id`.

`motion_consent` does not change. Taking back **deletes all rows of the user**, of every version. Assumption: we keep no history of withdrawn consents, the least data that works.

#### The check: `animations/safety/`

- `safety-check.ts`: `interface SafetyCheck { check({ image, prompt }, signal): Promise<SafetyVerdict> }`. The verdict is `{ result: 'allowed' }` or `{ result: 'refused', blame: 'prompt' | 'photo' | 'both', categories }`. When there is no answer it throws `SafetyCheckError` with a short code.
- `openai-safety-check.ts`: `POST https://api.openai.com/v1/moderations`, model `omni-moderation-latest`, one request with a `text` part (only with a prompt) and an `image_url` part (data URL). As in the fal adapter: no SDK, the address is a constant, `fetch` is a parameter without a default, Zod on the answer, a limit for its size, and no text of an answer in an error or a log.
  - The photo goes through `openPhoto`, longest edge 1280, JPEG: no metadata leaves the app and it stays far below 20 MB.
  - `flagged` decides. `category_applied_input_types` says which inputs the score of a category applies to, not what caused the flag (corrected after the second review). Flagged categories that apply to `text` only blame the prompt. When one applies to `image`, too, the prompt and the photo are each checked alone, and the one that is flagged is to blame; `both` when that gives no clear answer. Without a prompt it is always the photo. `illicit` may be null.
  - 10 seconds for a try, one more try after a network error, a timeout, 429 or 5xx. **Everything else that is not a valid answer also counts as unreachable** (401, 400, a strange body): it never means "allowed". 401 and 403 are logged as an error, because only the human can repair the key.
- `mock-safety-check.ts`: `test:refuse` blames the prompt, `test:check-down` throws, a photo that is all #ff00ff is refused as a photo. It measures the colour with sharp (mean of each channel within a tolerance, little deviation), because the upload has encoded the photo again. Same word borders as in the mock provider.
- **One switch**: `ANIMATION_PROVIDER=mock` uses the fake check, `real` the real one. So no setting can combine a paid provider with a fake check, and `scripts/e2e-stack.mjs` needs no change.

#### The worker (`worker/loop-runner.ts`, `worker/loop-store.ts`)

`start` checks before `claim`, while the loop is `queued`:

- `check_result` is already `allowed` or `not_needed`: go on. A run after a crash does not ask again.
- a free style: `not_needed`. `AnimationsService.create` stores it; the runner does it for older rows.
- allowed: store it, then claim.
- refused: one update from `queued` to `failed` with error `prompt_refused`, `photo_refused` or `photo_and_prompt_refused`, the result, the categories and price 0.
- no answer: the same with error `check_unavailable` and result `unreachable`. The queue does not repeat it; "Try again" is a new attempt.
- the worker stops during the check: a `LoopError`, so the queue repeats it. It is not "unreachable".
- the user canceled during the check: the result is still recorded, and nothing is sent.

`claim` gets the condition `check_result in ('allowed', 'not_needed')`, so an unchecked loop cannot be sent by any path. `countFailures` skips loops without `started_at`: they were never at the model.

#### API

| Procedure | Change |
|---|---|
| `animations.create` | After "no loops left" and before the budget: 429 "You have tried to make too many loops in a short time. Please wait 7 minutes." Minutes rounded up, at least "1 minute"; never "today" |
| `animations.get`, `list` | New field `failure`: null unless `failed`, else `prompt_refused`, `photo_refused`, `photo_and_prompt_refused`, `check_unavailable`, `refused_by_company` or `other`. `toAnimation` maps it from the stored code. The code itself stays private |
| `animations.limits` | New field `tryAgainAt`: null, or when the next attempt is allowed |
| `animations.withdrawConsent` | New, no input, answers `{ hasConsent: false }`. Takes `lockUser` first, so no request that began before can start a loop after the answer. A second time changes nothing. 401 without a session |
| `posts.reportPost` | New: `reportPostInput` `{ postId, reason }`, answers `{ wasReported: boolean }`, true when the user had reported it before; the first reason stays. 404 unknown post, 403 own post, 400 a photo, 401 without a session |

- Attempts are counted in `MotionLimits`: the 10th newest row of the user younger than 10 minutes, if there is one, gives `created_at + 10 minutes`. Under the lock of the user, so requests at the same moment cannot trick it. A cancel or a failure changes nothing.
- `refused_by_company` stands for fal's `content_policy_violation`, which can still come after our check (follow-up of T-B.1: children in some countries, recognizable people). Other codes of fal are not known, so they stay `other`.
- `REPORT_REASONS`: `sexual`, `violence`, `hate`, `person_without_consent`, `other`. The same list stands in the schema of the table, compared by a unit test as for the other lists.
- `MOTION_CONSENT` becomes `{ version: 2, companies: ['fal', 'Google', 'OpenAI'] }`.

#### Config

| Variable | Rule |
|---|---|
| `ANIMATION_ATTEMPTS_PER_10_MINUTES` | whole number 1 to 1000, default 10, checked as text like `ANIMATION_DAILY_LOOPS_PER_USER` |
| `OPENAI_API_KEY` | optional; required when `ANIMATION_PROVIDER=real`, else the start fails with a clear message. Pattern without spaces or line breaks |

Both go into `.env.example` (with Edit, because the hook blocks shell commands that name such files), `passThroughEnv` in `turbo.json`, and the first one into `test/setup/database-url.ts`. No new package.

#### UI

**After a refusal** (`motion-view.tsx`, `lib/motion/messages.ts`). `failureMessage(loop)` replaces the fixed `LOOP_FAILED`, also in `LoopStatus` for the loop of the other draft:

| `failure` | The alert says | Button |
|---|---|---|
| `prompt_refused` | an automatic check found that the prompt breaks the rules; change it. Did not count for today | "Create loop", disabled until something changes |
| `photo_refused` | this photo breaks the rules and cannot be animated with this style; use another photo. **Without the word "prompt"** | the same |
| `photo_and_prompt_refused` | the photo and the prompt together break the rules; change one of them | the same |
| `refused_by_company` | the company that makes the loop refused it; change the prompt or use another photo | the same |
| `check_unavailable` | this style does not work at the moment, please try again later. **Without "rules" or "allowed"** | "Try again" |
| `other` | as today | "Try again" |

Photo, style, prompt and caption stay, as after any failure.

**Too many attempts.** The step does not warn before, and "Create loop" stays enabled. After the refusal the alert shows the text of the server. `explain` in `use-loop.ts` must not cover it with the notice about the budget: when `tryAgainAt` is set and no earlier reason is true, the server's text wins.

**Consent dialog.** It names the three companies from `MOTION_CONSENT` and says: OpenAI checks the photo and the prompt first, then fal and Google make the loop; we do not know how long Google keeps the photo. Above the buttons stands `I have the right to use the photos I animate, and the people in them agree.` as plain text, with "By choosing “Agree” you also say:" before it. One checkbox, not ticked. `max-h` and scrolling like the other dialogs, because the text is longer now.

**Part "Motion" in "Edit profile"** (`components/motion/consent-settings.tsx`): a `<section>` named "Motion" by its `h3`, below the form and outside of it, so it never submits or resets the form. It reads `animations.limits`.

- Loading: a line of text. Error: `LoadError`. Agreed: who gets the photos, and "Take back consent". Not agreed: "You have not agreed. We ask before the first loop that needs it."
- The question is the existing `ConfirmDialog`: "Take back your consent?", "Photos that were already sent cannot be called back. Loops that you have or that are being made stay.", "Take back" and "Keep consent".
- The dialog stays mounted when the limits are read again, so an error is not lost. After success the limits are reset and the focus goes to the section, because the button is gone.

**"Report"** (`components/motion/report-loop.tsx`) stands in `LoopDetails`, so the feed and the post dialog both have it; `LoopDetails` gets the author and the viewer, and own loops have no button.

- Dialog "Report this loop?": native radio buttons, "Cancel" and "Send report" (disabled without a reason). An error is an alert, and the dialog stays open with the reason.
- After success **the dialog closes**, and a `role="status"` in `LoopDetails` says "Thank you. We have received your report." or "You have already reported this loop." The scenario looks for the post right after that, and a post behind a modal dialog is hidden from it. The status element is always there and empty, so a screen reader announces the change.
- No text before the success contains "received" or "thank".

**Follow-ups of T-B.7**:

- `hasOtherDraft`: an open loop hides "Show other photo" only when it belongs to the draft that is not on screen (`own`).
- A loop on screen that is closed from outside is handled like at the next opening, by one shared function: `expired` or `discarded` leads to the photo with `LOOP_GONE`, `shared` empties the draft. The user's own "Discard" still leads to the Motion step without a message.
- `LoopPlayer`: in view means half of the loop is visible, **or** the visible part fills half of the height of the window. This needs more thresholds than 0 and 0.5.

### Tasks

- [x] 1. Contracts in `packages/trpc`: consent version 2, `failure`, `tryAgainAt`, `withdrawConsent` output, `reportPost` input and output, with schema tests.
- [x] 2. Migration `0012_motion_safety`: the three columns and `post_report`, with schema tests (constraints, unique, cascade, old rows with null).
- [x] 3. The check: interface, OpenAI adapter and fake, both settings in `env.ts`, `turbo.json` and `.env.example`, with unit tests against a fake `fetch`.
- [x] 4. The worker checks before the claim; `claim` and `countFailures` get their conditions; `toAnimation` maps `failure`. Unit and integration tests of runner and store.
- [x] 5. The limit of attempts in `MotionLimits`, `request` and `limits`, with integration tests on a fake clock.
- [x] 6. `animations.withdrawConsent` with its lock, and the tests of the old consent version.
- [x] 7. `posts.reportPost`, with integration and HTTP tests. Generate the tRPC types.
- [x] 8. Web: messages per `failure`, the button after a refusal, the text for too many attempts, the new consent dialog. Extend `src/test/motion-server.ts`.
- [x] 9. Web: the part "Motion" in "Edit profile".
- [x] 10. Web: "Report" in the feed and in the post dialog.
- [x] 11. The three fixes from T-B.7 with their tests, and the axe scan of "Drop your other photo?" in both themes in `e2e/tests/motion.spec.ts`.
- [x] 12. Docs: `docs/architecture.md` (order of the refusals, the check, reports, consent, UI) and `docs/runbooks/motion-safety.md` (setting the key, the first real check, reading checks, prices and reports with SQL, what to do when OpenAI is down).

### Test plan

Unit:

- OpenAI adapter: exact request (one text and one image part; no text part without a prompt; photo smaller and without EXIF); allowed; blame for the prompt, the photo and both, with the extra requests and their failures; null in `illicit`; one retry and not more; timeout, 401, 400, broken JSON and a too large answer all throw; stop signal; key, prompt and photo in no error and no log.
- Fake check: each word with and without word borders; the magenta photo after the real upload pipeline is refused; other photos, also a pink one, are not.
- `env.ts`: `real` without the key fails, `mock` without it starts; limits of the new number, empty text.
- `failureMessage`: which words each text must and must not have, as in the table.

Integration (PostgreSQL):

- Runner: refused and unreachable never call the provider, price 0, day and budget unchanged; free styles never call the check, also while it is down; a second run after `allowed` does not check again; stop during the check goes back to the queue; cancel during the check; a loop without a result cannot be claimed.
- Attempts: ten of every outcome (finished, failed, canceled, refused, down) and both kinds of styles, then 429 for a fal and a free style; refused earlier requests store nothing and do not make the wait longer; 9 allowed, 10 not; exactly 10 minutes after the first one it works; another user is not affected; several requests at the same moment for the last attempt; order: before the budget, after "no loops left".
- Consent: version 1 is refused; a stored version 1 does not count, and nothing is handed over (AB.37); taking back with a waiting request, twice, and only for the own user; a loop that is being made ends as `succeeded`.
- Reports: twice and at the same moment gives one row with the first reason; own post, photo, unknown post; deleted with the post and with the user.
- AB.28: the five loops with their status, times, result and price; the sum equals what the budget counts; the captured log has no key, cookie, email address, prompt or photo.

Component (web), including slow and lost answers:

- After each `failure`: text, button, what stays in the form; the message goes after a change; a failure of the other draft.
- Too many attempts, also while the budget is used up.
- Take back: slow answer (the dialog cannot be closed, no second request), error, lost answer (an error; the next try ends well and the button is gone), and the limits read again while the request is on its way.
- Agreeing in the "Create new post" dialog and then opening "Edit profile" shows the button, and the other way round.
- Report: slow answer and a second click, error, lost answer (the next try says "already reported"), no button on own loops and photos, focus back on "Report".
- T-B.7: "Show other photo" clicked beside a loop from another tab, in "asks before a loop from another tab takes the place of a photo"; a loop that expires and one discarded in another tab while its preview is open and the window gets the focus back; a loop higher than two windows starts by itself.

This ticket marks no list as stale: a report changes no post, and the limits are reset, not marked.

End to end: `ACCEPTANCE_TICKETS=T-B.8` (AB.26, AB.27, AB.29, AB.37 to AB.39), all of T-B.6 and T-B.7 again, and the axe scan of task 11.

### Acceptance criteria

1. **AB.26**: with `test:refuse` an alert says that the prompt breaks the rules and can be changed; no "Try again"; the text is still there; loops left unchanged. After a change the loop is made and shared.
2. **AB.26**: the magenta photo with "Water and sky" gives an alert about the photo, without the word "prompt"; loops left unchanged. "Slow zoom" makes a loop of it.
3. **AB.26**: with `test:check-down` no loop is made, and the alert says "again", but not "rules" or "allowed"; loops left unchanged.
4. **AB.26** (backend): after a refusal or without an answer the provider was never asked and the budget is unchanged; the free styles go on.
5. **AB.27**: the 11th attempt gets 429, for a fal and a free style, with a waiting time in minutes and without "today" or "daily". In the dialog this is an alert; prompt and caption stay; the photo can be shared without motion. Another user is not affected.
6. **AB.27** (backend): a refused request is not handed to the check, is no attempt and does not make the wait longer; after 10 minutes a loop starts.
7. **AB.28** (backend): every loop has status, times, result of the check and price on record; the sum is what the budget counts; nothing private is in the log.
8. **AB.29**: "Report" on somebody else's loop asks for a reason and can be canceled; an error is an alert and nothing says "received"; then the report is confirmed and the post is still visible; a second report says "already reported"; no "Report" on own loops and on photos, and the author reads nothing about it; 401 without a session.
9. **AB.29** (backend): there is one report after the second one.
10. **AB.37**: the dialog names fal, Google and OpenAI, says that OpenAI checks photo and prompt, has the exact line about the rights, and exactly one checkbox, "I am 18 or older", not ticked. No serious or critical axe violation in either theme; fits 390 px. After "Agree" the loop is made and can be shared. A consent to version 1 is refused.
11. **AB.37** (backend): a user with a stored consent to version 1 is asked again, and nothing is handed over before.
12. **AB.38**: a region "Motion" in "Edit profile" on the own profile only, with "Take back consent". The question has "take back" in its name and says that photos already sent cannot be called back. "Keep consent" and an error of the server change nothing; the error is an alert. After success the button is gone, also after a reload. Same axe and size checks for the part and the question.
13. **AB.38**: the shared loop still plays, the one being made gets ready and can be shared; the next fal style asks again, with the checkbox not ticked, and after agreeing the loop is made.
14. **AB.39**: 401 without a session; a foreign user id has no effect; the running loop ends as `succeeded`; afterwards fal styles are refused with a message about the consent and nothing is handed over, "Slow zoom" works; a second time is no server error; agreeing again works.
15. **Commercial bar**: clear refusal messages, results recorded, AI content labelled (since T-B.7), rate limit, a report link: criteria 1 to 9.
16. The three findings of T-B.7 are fixed as described, and "Drop your other photo?" has no serious axe violation in either theme.
17. All scenarios of T-B.6 and T-B.7 still pass, among them AB.33 and AB.34 with version 2 of the consent.

No "Then" line of these scenarios is left to a later ticket.

### Risks

- **A wrong refusal** of a harmless photo or prompt. The message says that a check is automatic; the free styles still work. The categories are on record, so the human can see how often it happens.
- **The gaps of the check** stand in ADR 0014. "Allowed" is not "harmless".
- **The real adapter is unproven** until the human makes the first real check: the shape of the answer was read in OpenAI's documentation on 2027-01-01, not seen.
- **The human's root env file**: with `ANIMATION_PROVIDER=real` the app does not start any more without `OPENAI_API_KEY`. The message says so, and the PR must say it, too.
- **Loops in the queue during the update**: a queued loop with a fal style from before is checked by OpenAI, although its user agreed to version 1. There are no real users yet; empty the queue before the update if that changes.
- **More than 10 attempts in an older test** of one user would now fail. The full e2e run shows it.
- **Rollback**: revert the PR. The migration only adds, so the older code runs with it: it writes null into the new columns. `ANIMATION_FAL_ENABLED=false` stops new loops that leave the app, without a rollback.

### Deviations from course
None: Motion is not part of the course.

### Follow-ups to write down when shipping

- T-B.10: set `OPENAI_API_KEY` (API and worker) and `ANIMATION_ATTEMPTS_PER_10_MINUTES` in production; an alarm for "check unreachable".
- T-B.9: the prompt helper sends the photo to a company, too, so the consent must cover it (open point in `epic-b.md`).
- A general limit of requests per user for the whole API.

## For the human
**Before you start the app with `ANIMATION_PROVIDER=real`**: it now needs `OPENAI_API_KEY`, too ([runbook](../runbooks/motion-safety.md)). The real check has not been tried yet.

<!-- only for `· you build` tickets: the parts the human writes, their files and tests, and pointers -->

## Verification (round 1)

2027-01-01, on 6c1138b. `origin/main` has nothing that this branch does not have.

Verdict: **PASS**

### Commands

| Check | Result |
|---|---|
| `pnpm lint` | pass, 8 tasks (all from the Turbo cache, for the same files) |
| `pnpm check-types` | pass, 6 tasks (all from the Turbo cache) |
| `pnpm test` | pass: backend 1341, web 623, trpc 213, scripts 897 tests |
| `pnpm build` | pass, 4 tasks (3 from the Turbo cache) |
| Migrations on an empty database (throwaway project `loopsnap-verify`) | pass: 13 applied, a second run changes nothing; `post_report` and the three new columns have their constraints and indexes. `db:generate`: "No schema changes" |
| `ACCEPTANCE_TICKETS=T-B.8 pnpm test:e2e`, in two parts at the same time | pass, 291 tests: `epic-b` 35 in the main checkout; all other files 256 in an extra worktree (33 of our own e2e tests, 2 temporary smoke tests, 221 scenarios of Epics 1 to 12) |
| `node scripts/check-dev.mjs` (A2.3) | pass, exit code 0 |
| `node scripts/ci/guards.mjs` | pass, 80 files, no violations. One warning: `turbo.json` changed (two names in `passThroughEnv`), to be explained in the PR |
| Scan of the diff | no secret, env file, transcript, disabled check or new handwritten `any` (two in the generated tRPC router); no file with a code owner |
| `git diff origin/main...HEAD -- e2e/acceptance` | empty |

### Acceptance criteria

| # | Result | Evidence |
|---|---|---|
| 1 | ✅ | AB.26; `create-loop.test.tsx`, "offers no second try of the same loop after prompt_refused, only a change"; screenshot 2 |
| 2 | ✅ | AB.26; `mock-safety-check.test.ts`, "refuses the magenta photo after its upload, with and without a prompt" |
| 3 | ✅ | AB.26; `create-loop.test.tsx`, "offers the same loop again when the check did not answer" |
| 4 | ✅ | `motion-safety.int.test.ts`, "is not sent and costs nothing when the check blames …" and "… when the check has no answer / breaks"; "is made without the check, also while that is down" for both free styles |
| 5 | ✅ | AB.27; `create-loop.test.tsx`, "shows how long to wait after too many attempts", also with the budget used up |
| 6 | ✅ | `motion-limits.int.test.ts`, "counts ten loops that were …, for every style" (7 outcomes), "ends exactly 10 minutes after the first one, whatever was refused meanwhile", "gives the last attempt to one of several requests at once", and the order of the refusals |
| 7 | ✅ | AB.28: `motion-safety.int.test.ts`, "have the status, the times, the check and the price of every loop, and nothing private is in the log" |
| 8 | ✅ | AB.29; `report-loop.test.tsx` (6 tests); `posts.router.int.test.ts` and its HTTP tests, "refuses an own post, a photo, an unknown post, a wrong reason and nobody" |
| 9 | ✅ | `posts.router.int.test.ts`, "stores one report per user, with the first reason, and hides nothing" and "stores one report for many requests at the same moment" |
| 10 | ✅ | AB.37, with axe in both themes and the size at 390 pixels; screenshot 1 |
| 11 | ✅ | `motion-safety.int.test.ts`, "is asked for again after version 1, and nothing is handed over before (AB.37)"; `motion-consent.int.test.ts`, "asks a user again who agreed before OpenAI was named" |
| 12 | ✅ | AB.38, with the same axe and size checks; `consent-settings.test.tsx` (6 tests); screenshot 3 |
| 13 | ✅ | AB.38 |
| 14 | ✅ | AB.39; `motion-limits.int.test.ts`, "stops the styles of fal, for this user only, and not the free ones" and "waits for a request that has begun, and no later one goes by the old consent"; `motion-safety.int.test.ts`, "can be taken back while a loop is being made, which still gets ready" |
| 15 | ✅ | criteria 1 to 9; "AI-generated" stands under the loop in the smoke test |
| 16 | ✅ | `create-loop.test.tsx`: "asks before a loop from another tab takes the place of a photo" (clicks "Show other photo"), "that was expired / discarded leads to its photo with a message, and to a new loop"; `loop-player.test.tsx`, "plays when it fills half of the window, however high it is", and in a real browser a loop of 812 pixels played by itself in a window of 200; `motion.spec.ts`, "the question "Drop your other photo?" has no serious accessibility problem", both themes |
| 17 | ✅ | all scenarios of T-B.6 and T-B.7 below, AB.33 and AB.34 among them |

### Acceptance scenarios

| Scenario | Result | Evidence |
|---|---|---|
| AB.26 | ✅ | `epic-b.spec.ts`; the provider, the budget and the free styles while the check is down: criterion 4 |
| AB.27 | ✅ | `epic-b.spec.ts`; what is an attempt, and the 10 minutes: criterion 6 |
| AB.28 (no browser test) | ✅ | criterion 7 |
| AB.29 | ✅ | `epic-b.spec.ts`; one report: criterion 9 |
| AB.37 | ✅ | `epic-b.spec.ts`; a consent from before: criterion 11 |
| AB.38 | ✅ | `epic-b.spec.ts` |
| AB.39 | ✅ | `epic-b.spec.ts`; nothing handed over: criterion 14 |
| AB.1 to AB.15, AB.17 to AB.25, AB.32 to AB.36 | ✅ each that is tagged T-B.6 or T-B.7 | `epic-b.spec.ts`, 29 tests |
| AB.16, AB.31 (no browser test) | ✅ | `motion-limits.int.test.ts`, "midnight UTC" and "a finished loop that nobody shares"; the other backend and component tests of T-B.6 and T-B.7, all in `pnpm test` |
| Epics 1 to 12 | ✅ | all scenarios with a browser test |
| A2.3 | ✅ | `scripts/check-dev.mjs`: due, because the `dev` task in `turbo.json` changed |
| A2.2 | not due | no change of `docker-compose.yml` |

### UI smoke test

A temporary Playwright test (deleted) walked through consent, refusal, "Edit profile", the question, and a report, in the light theme at 1280 pixels and the dark one at 390. No error in the browser console.

1. `docs/tickets/assets/T-B.8-consent-desktop.png`
2. `docs/tickets/assets/T-B.8-refused-mobile-dark.png`
3. `docs/tickets/assets/T-B.8-settings-mobile-dark.png`

### Seen, not a reason to fail

- "Edit profile": "Save" and "Cancel" stand in the grey footer, which now lies in the middle of the dialog, above the part "Motion", with its rounded corners and a second line under it (screenshot 3). It works, but looks like the end of the dialog.
- The real request to OpenAI is still unproven, as the plan says: no agent has a key. The adapter ran only against a fake server.

## Review (round 1)

Headless reviewer with Read, Grep and Glob only.

Summary: Checked: the plan, the acceptance criteria, the scenarios AB.26 to AB.29 and AB.37 to AB.39, the verification results, and the diff except the generated Drizzle snapshot, which I did not read, and the diff's copy of the ticket file, which I read directly instead. I read these in full: loop-runner, loop-store, animation-worker, animations.service, use-create-post, use-loop, edit-profile and api-errors. I also looked at two of the three screenshots (refusal and settings). What holds in the code: every path to a paid request goes through `claim`, which needs `allowed` or `not_needed`. Anything that is not a valid answer of the check ends as `unreachable`, never as allowed. The attempts are counted under the lock of the user and in the agreed order. Taking the consent back waits for that lock and uses only the user of the session. Reports are unique per user and post, with the right error codes. The migration only adds, and old rows with null satisfy its constraints. I saw no key, prompt or photo going into errors or logs. The list of changed files has nothing under e2e/acceptance. There were no earlier findings to judge. The five minor findings can be fixed now or become follow-ups. The first one (a loop left without a job after a double run) is the one most worth fixing now. Not checked, because I could not run commands: tests, lint, types, build, the migration on a database with data, axe and the browser behaviour; for these I rely on the verification report. The race in the first finding and the lost warning in the second are read from the code, not reproduced. I did not compare the OpenAI request and answer with the live documentation, and no real request has been made yet: the human's first real check in the runbook has to prove the adapter.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | minor | apps/backend/src/animations/worker/loop-runner.ts:201 | Two runs of one loop can strand it. Run A loses its heartbeat during the check and the queue starts run B while check_result is still null. A stores `allowed`. B's own check then times out or refuses: `store.refuse` returns false because check_result is set, `saveCheck` changes nothing, `mayLeave` returns false and `start` returns normally, so pg-boss completes the job. If A dies before its claim, or while processing, the loop stays `queued` or `processing` with no job. `giveUp` never runs, the price stays reserved and the user gets 'one loop at a time' until they cancel by hand. `start` guards against exactly this for a lost claim ('the job must stay in the queue'), but the new path skips that guard. It needs a double run, two different results and a crash, so it is rare. Read in the code, not reproduced. | When `store.refuse` returns false, save the check, then read the status again. If it is still `queued` or `processing`, throw a LoopError (for example `checked_by_another`) so the queue keeps the job. Add an integration test in which the loop gets `allowed` during a check that then rejects. |
| 2 | minor | apps/backend/src/animations/worker/loop-store.ts:180 | `isNotNull(startedAt)` excludes more than the loops that the safety check stopped. When fal answers 429 to every submit, `release` sets started_at back to null and the loop ends as `gave_up`. Those loops counted for the '3 of the last 5 loops failed' warning before this ticket and no longer do, so a model that is always overloaded raises no warning. The comment says such loops 'never reached the model', but the request was sent and refused. The new test only covers a failed row without started_at, not this case. | Exclude by the result of the check instead: keep rows where check_result is null or not in ('refused', 'unreachable'). Otherwise say in the comment that loops given up after 429 are left out on purpose. |
| 3 | minor | apps/web/src/components/motion/consent-dialog.tsx:72 | The company list comes from MOTION_CONSENT, but the next sentences hard-code 'first OpenAI checks them, then fal and Google make the loop' and 'how long Google keeps your photo'. With changed companies the text contradicts itself: in the test with ['fal', 'Example Labs'] the dialog says the photo goes to those two and then names OpenAI and Google. The assertion that caught this (`not.toHaveTextContent(/Google/)` in create-loop.test.tsx, 'names the new companies after a change') was removed in this change. A later change of the companies could ship a wrong consent text with green tests. | Keep the roles next to the names, for example `checkedBy` and `madeBy` in MOTION_CONSENT, build the sentences from them and restore the assertion. Or drop the generic list and write the whole text as one constant tied to the version, with a test that fails when the companies change without it. |
| 4 | minor | apps/web/src/components/motion/report-loop.tsx:126 | If the author deletes the post while it is still in the reader's feed, `posts.reportPost` answers 404. `requestErrorMessage` shows 'Your report could not be sent. Please try again.', and every retry gives the same error. The backend's clear text 'This post no longer exists' is never shown. No component test covers a 404. | Use `isNotFound(report.error)` to show that the post no longer exists, and add a test that refuses `posts.reportPost` with 404. |
| 5 | minor | apps/web/src/components/users/edit-profile.tsx:67 | The form's `DialogFooter` (grey, rounded bottom corners, full width) now sits in the middle of the dialog, with the part 'Motion' below it. In docs/tickets/assets/T-B.8-settings-mobile-dark.png the dialog looks finished after 'Cancel', and 'Motion' looks like a stray block under it. The project asks for the look of a commercial product, and this is where a user has to find how to take the consent back. | Give the buttons of this form a plain row without the footer background and negative margins, or put the part 'Motion' above the footer while keeping it outside the form (for example with the submit button linked by its `form` attribute). |
| 6 | nit | apps/web/src/components/motion/consent-settings.tsx:49 | After the consent is taken back, the focus moves to the section, which has `outline-none` and no other focus style. A sighted keyboard user cannot see where the focus is. | Add a `focus-visible` ring to the section, as the other focusable elements have. |

High risk: yes — The change touches Motion cost control (the condition of `claim`, the reserved price after a refusal, the limit of attempts), authorization and consent rules (`withdrawConsent`, `reportPost`), and migration 0012, which adds columns and check constraints to the existing `animation` table. It also sends user photos and prompts to a new external company. The second review must be recorded before the merge.

Verdict: **APPROVE**. Findings (blocker / major / minor / nit): 0 / 0 / 5 / 1.

### Answers to round 1

1. Fixed: when the refusal is not stored and the loop is still `queued` or `processing`, the run ends with `checked_by_another`, so the queue keeps the job. Tested for both states, with a refusal and without an answer.
2. Fixed: `countFailures` leaves out the loops whose check is `refused` or `unreachable`, not those without `started_at`. Tested with a loop that was released and given up.
3. Fixed: `MOTION_CONSENT` also says who checks, who makes the loop and who keeps photos for an unknown time, and the dialog builds its sentences from that. The text is the same, so the version stays 2. The assertion is back: after a change the dialog names neither Google nor OpenAI.
4. Fixed: after a 404 the dialog says that the post no longer exists, so there is nothing to report. Tested.
5. Fixed: the buttons of the form are a plain row, so "Motion" reads as a part of the dialog. Only the look changes, so there is no test; seen in the browser at 390 px (dark) and 1280 px (light).
6. Fixed: the section has the usual `focus-visible` ring. Only the look changes, so there is no test; seen in the browser after taking the consent back with the keyboard, in both themes.

## Verification (round 2)

2027-01-01, on 12c24b9. `origin/main` has nothing that this branch does not have. This round repeats what the answers to review round 1 can affect: the worker, the consent text, "Report" and "Edit profile".

Verdict: **PASS**

### Commands

| Check | Result |
|---|---|
| `pnpm lint` | pass, 8 tasks (all from the Turbo cache, for the same files) |
| `pnpm check-types` | pass, 6 tasks (all from the Turbo cache) |
| `pnpm test` | pass: backend 1346, web 624, trpc 213, scripts 897 tests |
| `pnpm build` | pass, 4 tasks (3 from the Turbo cache) |
| `ACCEPTANCE_TICKETS=T-B.8 pnpm test:e2e`, in two parts at the same time | pass, 81 tests: `epic-b` 35 in the main checkout; `epic-11` 34, `motion.spec.ts` 8 and 4 temporary smoke tests in an extra worktree |
| `node scripts/ci/guards.mjs` | pass, 83 files, no violations. The warning of round 1 about `turbo.json` stays, to be explained in the PR |
| Scan of the diff | no secret, env file, disabled check or new handwritten `any`; no file with a code owner |
| `git diff origin/main...HEAD -- e2e/acceptance` | empty |

Not repeated, the results of round 1 stand: the migrations on an empty database and `db:generate` (no table or migration changed since), `scripts/check-dev.mjs` (A2.3; neither `turbo.json` nor a `package.json` changed since), and the e2e files of Epics 1 to 10 and 12, sign-in and ordinary posts (the fixes do not touch them). CI runs the e2e tests again.

### Answers to review round 1

| # | Result | Evidence |
|---|---|---|
| 1 | ✅ | `motion-safety.int.test.ts`, "stays in the queue when another worker let it through during the check", for `queued` and `processing`, refused and without an answer |
| 2 | ✅ | `loop-store.int.test.ts`, "counts a loop that was given up because the model took no request", and the count without loops that the check stopped |
| 3 | ✅ | `create-loop.test.tsx`, "names the new companies after a change, and agrees to that version" (neither Google nor OpenAI in the text); AB.37; the smoke test read the text of version 2 |
| 4 | ✅ | `report-loop.test.tsx`, "says that the post is gone when its author has deleted it meanwhile"; in the browser with a 404 of the real backend for an unknown post |
| 5 | ✅ | Screenshot 3, taken again; also seen at 1280 pixels in the light theme |
| 6 | ✅ | Smoke test with the keyboard, both themes: the section has the focus and a visible ring |

### Acceptance criteria

| # | Result | Evidence |
|---|---|---|
| 1, 2, 3, 5, 8, 10, 12, 13, 14 | ✅ | AB.26, AB.27, AB.29, AB.37, AB.38 and AB.39 passed again, and the component and integration tests named in round 1 |
| 4, 6, 7, 9, 11 | ✅ | the backend tests named in round 1, all in `pnpm test` |
| 15 | ✅ | criteria 1 to 9 |
| 16 | ✅ | the tests named in round 1, in `pnpm test` and `motion.spec.ts`. The loop higher than the window was not tried again in a real browser: `loop-player.tsx` has not changed since |
| 17 | ✅ | `epic-b.spec.ts`, AB.33 and AB.34 among them |

### Acceptance scenarios

| Scenario | Result | Evidence |
|---|---|---|
| AB.26, AB.27, AB.29, AB.37, AB.38, AB.39 | ✅ | `epic-b.spec.ts`; what a browser cannot see: the backend tests of criteria 4, 6, 9, 11 and 14 |
| AB.28 (no browser test) | ✅ | `motion-safety.int.test.ts`, criterion 7 |
| The scenarios of T-B.6 and T-B.7 | ✅ | `epic-b.spec.ts`, 29 tests; AB.16 and AB.31 by the backend tests named in round 1 |
| Epic 11 ("Edit profile" changed) | ✅ | `epic-11.spec.ts`, 34 tests |
| Epics 1 to 10 and 12, A2.3 | ✅ in round 1 | not repeated, see above |
| A2.2 | not due | no change of `docker-compose.yml` |

### UI smoke test

A temporary Playwright test (deleted) took the consent back with the keyboard, reported a loop (first with a 404, then with success) and opened the consent dialog, in the light theme at 1280 pixels and the dark one at 390. The browser console showed no error except the 404 that the test asked for. `docs/tickets/assets/T-B.8-settings-mobile-dark.png` is new; the other two screenshots are from round 1.

### Seen, not a reason to fail

- The real request to OpenAI is still unproven: no agent has a key.

## Review (round 2)

Headless reviewer with Read, Grep and Glob only.

Summary: Checked: the plan, the acceptance criteria, scenarios AB.26 to AB.29 and AB.37 to AB.39, the round 2 verification report, and the diff including the generated Drizzle snapshot. For the ticket file I read the file itself instead of its copy in the diff. I read in full: loop-runner, loop-store, use-create-post, use-loop, edit-profile and photo.ts, and looked at the new settings screenshot. Round 1 findings: the author rejected none, and all six fixes are in the code. 1. A refusal that cannot be stored while the loop is `queued` or `processing` now throws `checked_by_another`, so the queue keeps the job. It is tested for both states, with a refusal and without an answer. 2. `countFailures` now excludes by the result of the check, so loops given up after a busy model count again, with a test. 3. The consent text is built from `MOTION_CONSENT`, and the assertion that a changed list names neither Google nor OpenAI is back. 4. A 404 on a report has its own message and a test. 5. The form buttons are a plain row; the screenshot shows "Motion" as a part of the dialog. 6. The section has a `focus-visible` ring. I found no new defect in the behaviour. A paid request needs a claim, and a claim needs `allowed` or `not_needed`. An invalid answer of the check never means allowed. Attempts are counted under the lock of the user and in the agreed order. Withdrawing waits for that lock and uses only the session user. Reports are unique per user and post, with the right error codes. The migration only adds, and old rows with null satisfy its constraints. No file under e2e/acceptance is in the diff. The only finding is a nit about a comment. Not checked, because I could not run commands: tests, lint, types, build, guards, the migration on a database with data, axe, and the focus ring and other browser behaviour. For these I rely on the verification reports; round 2 did not repeat the migration run or the e2e files of Epics 1 to 10 and 12, so CI has to confirm those. I did not compare the OpenAI request and answer with the live documentation. No real request has been made yet, so the adapter stays unproven until the human's first real check in the runbook.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | nit | apps/backend/src/animations/worker/loop-store.ts:53 | The comment on `refuse` says "False when it is not queued any more". The update also requires `check_result is null`, so it returns false for a loop that is still `queued` but was let through by another worker. That is the case the round 1 fix in `LoopRunner.refuse` depends on, so a reader who trusts the comment could remove the `status === 'queued'` branch there as dead code. | Say "False when it is not queued any more, or when another check has already stored its result." |

High risk: yes — The change touches Motion cost control (the condition of `claim`, the reserved price set to 0 after a refusal, the limit of attempts), authorization and consent rules (`withdrawConsent`, `reportPost`), and migration 0012, which adds columns and check constraints to the existing `animation` table. It also sends user photos and prompts to a new external company. The second review must be recorded before the merge.

Verdict: **APPROVE**. Findings (blocker / major / minor / nit): 0 / 0 / 0 / 1.

## Second review

`/code-review high` on c2196b5, 2027-01-01. Three findings, all right and all fixed. Each fix began with failing tests.

1. **One click could use two attempts** (`use-loop.ts`). After a lost answer the page sent `create` again and relied on a 409, but the safety check can end a loop within a second or two. Fixed: before it sends `create` again, the page reads the list and takes a new loop of the same photo from there, whatever its status is. Without the list nothing is sent. So that an old loop is not taken for the new one, the newest loop is read before the first `create` when the photo was stored before; a photo uploaded by this click has a new key. An open loop with the same photo, style and prompt is still taken over, when an earlier click has started it. Tested: the loop failed before the connection came back (one `create`, its failure on screen), the request never arrived (a second `create`), the list cannot be read (no `create`), a failed loop of the same photo from another tab with a list that is old or was never read, and the next click after the page gave up.
2. **The wrong input could be blamed** (`openai-safety-check.ts`). `category_applied_input_types` says what a score applies to, not what was flagged. Fixed: the request with both still decides. When it refuses, there is a prompt, and a flagged category applies to the photo, too, the prompt and the photo are each checked alone, in parallel, one try of 5 seconds each. Only when exactly one is flagged, that one is blamed, otherwise both. A failure, a timeout or a stop of the worker leaves the refusal and its categories as they are. The fake answers in the tests now look like the documented ones, and the runbook has a real check of who is blamed.
3. **The end of a save could hide the question about the consent** (`edit-profile.tsx`, `consent-settings.tsx`). Fixed: "Take back consent" is disabled while the profile is being saved and while the dialog closes. Tested with a slow save that fails: disabled during it, usable after it.

Also fixed: the nit of review round 2, the comment on `refuse` in `loop-store.ts`.

Looked for the same mistakes nearby, nothing else to fix: an upload that is sent again only stores an unused file; all other requests that are repeated by themselves only read, or ask the free check again; "Try again" in the part "Motion" only reads, so the end of a save hides no result.

Not closed: a request that is still on its way while the page reads the list, and arrives and ends before the next `create`, can still count twice. That needs a key for each click that the server knows (suggested follow-up).

## Verification (round 3)

2027-01-01, on fe92b93. `origin/main` has nothing that this branch does not have. This round repeats what the fixes after the second review can affect: the adapter for OpenAI, starting a loop, and "Edit profile".

Verdict: **PASS**

### Commands

| Check | Result |
|---|---|
| `pnpm lint` | pass, 8 tasks (all from the Turbo cache, for the same files) |
| `pnpm check-types` | pass, 6 tasks (all from the Turbo cache) |
| `pnpm test` | pass: backend 1356, web 630, trpc 213, scripts 897 tests (all from the Turbo cache, for the same files) |
| `pnpm build` | pass, 4 tasks (2 from the Turbo cache) |
| `ACCEPTANCE_TICKETS=T-B.8 pnpm test:e2e tmp-verify motion.spec epic-b epic-11` | pass, 81 tests: `epic-b` 35, `epic-11` 34, `motion.spec.ts` 8 and 4 temporary smoke tests |
| `node scripts/ci/guards.mjs` | pass, 84 files, no violations. The warning about `turbo.json` stays, to be explained in the PR |
| Scan of the diff since round 2 | no secret, env file, disabled check or new `any` |
| `git diff origin/main...HEAD -- e2e/acceptance` | empty |

Not repeated, the results of round 1 stand: the migrations on an empty database and `db:generate` (no table or migration changed since), `scripts/check-dev.mjs` (A2.3; neither `turbo.json` nor a `package.json` changed since), and the e2e files of Epics 1 to 10 and 12, sign-in and ordinary posts (the fixes do not touch them). CI runs the e2e tests again.

### Fixes after the second review

| # | Result | Evidence |
|---|---|---|
| 1. One click, one attempt | ✅ | `create-loop.test.tsx`, "lost answers": "shows the failure of a loop that ended before the connection came back", "sends the request again when it never arrived", "sends nothing again before it could read the list, and finds the loop there", "does not take a failed loop from another tab for the new one …" (2), "finds on the next click the loop that an earlier click has started". In the browser with the real backend and worker: the answer was held back until the loop had failed, then lost; one `create`, one loop, and the message about the prompt |
| 2. Who is to blame | ✅, against a fake server only | `openai-safety-check.test.ts`, "the verdict": the prompt, the photo or both after each was checked alone, no extra request when only the text is concerned, and a refusal stays one after an error, a timeout or a stop; `motion-safety.int.test.ts`, "is refused also when the worker stops before the check has said who is to blame" |
| 3. Consent during a save | ✅ | `edit-profile.test.tsx`, "asks nothing about the consent while the save is on its way". In the browser: "Take back consent" is disabled during a slow save, works after the save has failed, and the typed bio stays |
| Nit of review round 2 | ✅ | the comment on `refuse` in `loop-store.ts` names both cases |

### Acceptance criteria

| # | Result | Evidence |
|---|---|---|
| 1, 2, 3, 5, 8, 10, 12, 13, 14 | ✅ | AB.26, AB.27, AB.29, AB.37, AB.38 and AB.39 passed again, and the component and integration tests named in round 1 |
| 4, 6, 7, 9, 11 | ✅ | the backend tests named in round 1, all in `pnpm test` |
| 15 | ✅ | criteria 1 to 9 |
| 16 | ✅ | the tests named in round 1, in `pnpm test` and `motion.spec.ts`. The loop higher than the window was tried in a real browser only in round 1: `loop-player.tsx` has not changed since |
| 17 | ✅ | `epic-b.spec.ts`, AB.33 and AB.34 among them |

### Acceptance scenarios

| Scenario | Result | Evidence |
|---|---|---|
| AB.26, AB.27, AB.29, AB.37, AB.38, AB.39 | ✅ | `epic-b.spec.ts`; what a browser cannot see: the backend tests of criteria 4, 6, 9, 11 and 14 |
| AB.28 (no browser test) | ✅ | `motion-safety.int.test.ts`, criterion 7 |
| The scenarios of T-B.6 and T-B.7 | ✅ | `epic-b.spec.ts`, 29 tests; AB.16 and AB.31 by the backend tests named in round 1 |
| Epic 11 ("Edit profile" changed) | ✅ | `epic-11.spec.ts`, 34 tests |
| Epics 1 to 10 and 12, A2.3 | ✅ in round 1 | not repeated, see above |
| A2.2 | not due | no change of `docker-compose.yml` |

### UI smoke test

A temporary Playwright test (deleted) did the two browser checks of fixes 1 and 3, in the light theme at 1280 pixels and the dark one at 390. The browser console showed no error except the connection that the test cut. No new screenshots: at rest, the pages look as in those of rounds 1 and 2.

### Seen, not a reason to fail

- The real request to OpenAI is still unproven, now also the extra requests about who is to blame: no agent has a key.

## Review (round 3)

Headless reviewer with Read, Grep and Glob only.

Summary: Checked: the plan, the acceptance criteria, the scenarios of T-B.8 in epic-b.md, ADR 0014 and 0015, the round 3 verification report, and the diff. I did not read the generated Drizzle snapshot in this round, and I read the ticket file itself instead of its copy in the diff. I read in full: loop-runner, loop-store, animations.service, use-loop, use-create-post, edit-profile, use-form-submit and api-errors, and looked at the settings screenshot. Earlier findings: the author rejected none. The six fixes of round 1 and the comment fix of round 2 are in the code. Fixes after the second review: 1. One click, one attempt: after a lost answer `create` is sent again only after the list was read and shows no new loop of this photo. For a photo that was stored before, the newest loop is read first, so an old failed loop is not taken for the new one. The tests cover the lost answer, the lost request, the unreadable list and the next click. The remaining gap (a request that arrives after the list was read, and ends before the next `create`) is written down with a suggested follow-up. It costs at most one extra attempt, or one extra paid loop if the first one also ended that fast, and the limits still hold. I accept that. 2. Who is to blame: the first request alone decides between allowed and refused. The two extra requests only choose the message, and a failure, a timeout or a stop of the worker leaves the refusal as it is. 3. "Take back consent" is disabled while the profile is saved and while the dialog closes, with a test for a slow save that fails. I found no new defect in the behaviour. Every paid request needs a claim, and a claim needs `allowed` or `not_needed`. An invalid answer never means allowed. Attempts are counted under the lock of the user and in the agreed order. Withdrawing uses only the session user and waits for the same lock. Reports are unique per user and post, with the right error codes. The migration only adds, and old rows with null satisfy its constraints. No file under e2e/acceptance is in the list of changed files. The only finding is a nit about a missing log line. Not checked, because I could not run commands: tests, lint, types, build, guards, the migration on a database with data, axe and the browser behaviour. For these I rely on the verification reports. Rounds 2 and 3 did not repeat the migration run, A2.3 or the e2e files of Epics 1 to 10 and 12, so CI has to confirm those e2e files. I did not compare the OpenAI request and answer with the live documentation. No real request has been made, so the adapter, now with its two extra requests, stays unproven until the human's first real check in the runbook.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | nit | apps/backend/src/animations/safety/openai-safety-check.ts:131 | The `catch` in `askWhoIsToBlame` drops the error of an extra request without a trace. If these requests keep failing (for example 429, because a refusal now costs three requests), every refusal with a prompt and a category that applies to photos becomes `photo_and_prompt_refused`, and users are told to change either one. The log and the row then look the same as when both or neither were flagged. The runbook's first real check names exactly these causes for a wrong `photo_and_prompt_refused`, but gives the human no way to tell them apart. | Log a warning with only the code of the `SafetyCheckError` (never the text of an answer) when one of the two extra requests fails, and name that line in the runbook. |

High risk: yes — The change touches Motion cost control (the condition of `claim`, the reserved price set to 0 after a refusal, the limit of attempts, the repeated `create`), authorization and consent rules (`withdrawConsent`, `reportPost`), and migration 0012, which adds columns and check constraints to the existing `animation` table. It also sends user photos and prompts to a new external company. The second review (`/code-review high`, three findings, all fixed) is recorded in the ticket.

Verdict: **APPROVE**. Findings (blocker / major / minor / nit): 0 / 0 / 0 / 1.

## Metrics
- Model: claude-opus-5-6
- Second review (`/security-review` or `/code-review`, high-risk tickets only): ran (/code-review high: 3 findings, all fixed)
- Started / shipped: 2026-12-31 / 2027-01-01 (PR open)
- Review rounds: 3
- Findings (blocker / major / minor / nit): 0 / 0 / 5 / 3 (5 minor and 1 nit in round 1 and 1 nit in round 2, all fixed; 1 nit in round 3, open: follow-up in T-B.11)
- Acceptance scenarios run (passed / total): 7 / 7 of this ticket (6 in the browser; AB.28 by an integration test). The scenarios of T-B.6 and T-B.7 and of Epics 1 to 12 passed, too
- CI runs until green: 1 so far (no red run; the green one is still to come)
- Rescue interventions (count, reasons): 1 (the agent ran Prettier on 12 merged migration snapshots by mistake, uncommitted; the guard does not let an agent put them back, so the human restored them)
- Learning interventions (count, what): 0

### Steps run by the driver
| Step | Result | Code | Model | Turns | Minutes | Output tokens | Cached tokens | Estimate, $ |
|---|---|---|---|---|---|---|---|---|
| plan | done | e3b0c44298fc | claude-opus-5-6 | 37 | 5.5 | 43574 | 1792559 | 3.05 |
| implement | failed | 431927bb0c21 | claude-opus-5-6 | 84 | 28.3 | 116838 | 7828951 | 7.41 |
| implement | done | 431927bb0c21 | claude-opus-5-6 | 15 | 6.7 | 6221 | 430078 | 0.73 |
| verify | PASS | 431927bb0c21 | claude-opus-5-6 | 31 | 20.9 | 15773 | 1248785 | 1.63 |
| review | APPROVE | 431927bb0c21 | claude-opus-5-6 | 36 | 1.7 | 11539 | 874847 | 2.16 |
| polish | done | 17265ea06d83 | claude-opus-5-6 | 26 | 4.3 | 12725 | 934119 | 1.36 |
| verify | PASS | 17265ea06d83 | claude-opus-5-6 | 28 | 13.4 | 12275 | 945653 | 1.13 |
| review | APPROVE | 17265ea06d83 | claude-opus-5-6 | 27 | 0.8 | 5612 | 681526 | 2 |
| verify | PASS | 2e5f319d6c0b | claude-opus-5-6 | 23 | 11.7 | 8985 | 885054 | 1.05 |
| review | APPROVE | 2e5f319d6c0b | claude-opus-5-6 | 28 | 1 | 6954 | 527456 | 2.07 |
| ship | done | 2e5f319d6c0b | claude-opus-5-6 | 18 | 1.6 | 10489 | 677222 | 1.2 |
