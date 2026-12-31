# T-B.7 — UI

Status: shipped
Lane: full
Branch: feat/T-B.7-ui
PR: https://github.com/deysan/loopsnap/pull/162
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
None: beyond the course.

## Plan

### Goal

A user turns the photo of a new post into a short loop: choose a style, wait, look at it, share or discard it. Everybody who sees the post can watch the loop, pause it and download it as a GIF, and always knows that it is AI-generated.

### Scope / Out of scope

In:

- the Motion step, the consent dialog, the progress, the preview and the question before a discard, all in the "Create new post" dialog;
- finding the open loop again after a reload, and sharing an ordinary photo beside it;
- the loop in the feed, in the post dialog and (as a still picture) in the grid; "Download GIF"; the label "AI-generated";
- one new field in the API answer of a loop, `imageKey`.

Out:

- "Report", the safety check, the limit of 10 attempts, taking the consent back: T-B.8. A suggested prompt: T-B.9.
- A message outside the dialog when a loop is ready while the dialog is closed. No scenario asks for it; suggested follow-up.
- Pausing the loops of the feed while a dialog lies on top of it: suggested follow-up.
- The showcase clips: made by the human after this ticket.

### Design

Paths are in `apps/web/src/` unless they say otherwise. No ADR: nothing here is hard to undo. No migration, no new package, no new setting.

#### API

`animationSchema` gets `imageKey: imageKeySchema`, the storage key of the photo, filled in `toAnimation` from `source_image`. Without it a page that was loaded again has only the address of the photo, and could neither start another loop from it nor share it as an ordinary post. The web app must not cut the key out of the address, because T-14.1 changes the addresses. It is the user's own upload, and only the author gets this answer. `posts.*` does not change.

#### The dialog

`CreatePostDialog` keeps the photo form, and gets three more views. The state lives outside the popup, as today, so closing the dialog loses nothing.

```mermaid
stateDiagram-v2
  [*] --> photo
  photo --> motion: Animate
  motion --> photo: Use photo without motion
  motion --> making: Create loop
  making --> motion: canceled, failed or refused
  making --> preview: ready
  preview --> motion: discarded
  preview --> [*]: shared
  preview --> photo: no longer kept
  making --> photo: New photo
  preview --> photo: New photo
  photo --> making: Show loop
  motion --> making: Show loop
  making --> photo: Show other photo
  preview --> photo: Show other photo
```

"Show other photo" goes to the step at which that draft was left: photo or motion.

| View | What is in it |
|---|---|
| photo | today's form, and "Animate" when a photo is chosen. With an open loop: a line that a loop is being made or is ready, and "Show loop" |
| motion | small photo, "Style", "Prompt" (only with "Custom prompt"), loops left, a notice or an error, "Use photo without motion", "Create loop" |
| making | photo with a spinner, "This can take about a minute. You can close this window meanwhile.", "Cancel", "New photo" |
| preview | the loop with "AI-generated" and "Pause loop" / "Play loop", "Kept for 24 hours, until <day, time>", "Caption", "Discard", "New photo", "Share" |

**Two drafts.** A draft is `{ photo, caption, preset, prompt }`. One belongs to the photo and motion views, the other to the loop. "Create loop" gives the draft to the loop; cancel, failure and discard give it back. "New photo" always starts with an empty draft, as the scenario says (AB.32), so what was typed into an earlier second draft is dropped.

*Changed while coding:* the two drafts are two places, and a loop keeps the draft it was made from. "Gives back" only means that this draft is on screen again. Nothing is copied, so a cancel or failure cannot lose or overwrite anything.

*Changed after review round 1:* each draft has its own step (photo or motion). A loop that failed, was closed or was canceled while the user was at the other draft is announced there until they go back to its draft ("Show loop", or "Show photo" when only the photo is left) or start another loop.

*Changed after review round 2:* as long as the draft that is not on screen holds something and no other button leads to it, the status line offers "Show other photo", also beside a loop. Only "New photo" still drops an earlier second draft, as AB.32 wants it. After a share, the next opening shows the other draft if it holds something. A loop that the page did not know (another tab) gets an empty draft; when both hold something, a dialog asks before the one that is not on screen is dropped.

**The photo is uploaded once.** `draft.photo` is a `File`, or `{ key, url }` after it was uploaded. "Create loop" uploads the file and puts `{ key, url }` into the draft at once, so "Try again" and an ordinary share after that do not upload it again, and no `blob:` address has to outlive its form. `createPostFormSchema` accepts both kinds.

**Which loop is open.** When the dialog opens, it asks `animations.list` (never on page load, so the dashboard has no new request). If the first entry is being made, or succeeded and is not closed, the dialog shows it. Until the first answer is there it shows the ordinary form. When the answer comes and the user has already chosen a photo or typed, the view stays and only the line with "Show loop" appears. A view is switched like this once per opening. After a reload the loop's draft is made from the answer: `imageKey`, `image`, `preset`, `prompt`, and an empty caption.

**One status line for screen readers.** One `role="status"` stands in the dialog in every view and holds one of: nothing, "Your loop is being made.", "Your loop is ready.". It is visible text, not hidden. Everything else (the minute, the 24 hours, queued or processing) is outside it, so a poll never announces anything (AB.25).

**Focus.** Changing the view removes the button that was used. The content of the dialog is one `div tabIndex={-1}` that stays; when a view changes and the focus is lost (on `body`), it takes the focus, as `PostFeed` does.

**No accidental click.** "Create loop" is disabled at once, and a ref stops a second start before React has rendered. The second click of a double click lands on the making view: there "Cancel" is disabled until `create` has answered, and it is not placed where "Create loop" was, on a small and on a large window.

**The styles** are native radio buttons (`<input type="radio">` in a `role="radiogroup"` named "Style"), in our own small component. The browser then gives us Tab to one style, arrow keys to the others, and skipping disabled ones. Each label is the name first, then a short description; an unavailable one says "Not available" in the label. The first choice is "Slow zoom": it always works and sends the photo nowhere. **The style that is chosen stays enabled when it becomes unavailable** (Bob in AB.17 and AB.35): a disabled chosen radio can make the whole group unreachable with the keyboard. "Create loop" is disabled then.

**The prompt**: `maxLength` 200, the text "Up to 200 characters", and "Create loop" is disabled while it is blank, like "Share" today. It stays in the draft when another style is chosen, but is only sent with "Custom prompt".

#### What the user is told (`lib/motion/messages.ts`, pure functions with unit tests)

The notice comes from `animations.limits`. After a refusal of `create`, `limits` is read again and the same function decides, so Bob reads the same as Ada; when it has nothing to say, the message of the server is shown. The refusal is a `role="alert"` and takes the place of the notice until the style or the prompt changes, so that the text is there once.

| State, in this order | Text must say | "Create loop" |
|---|---|---|
| `isAvailable: false` | Motion is not available at the moment | disabled, all styles unavailable |
| another open loop | one loop at a time; button "Show loop" | disabled |
| `loopsLeft: 0` | no loops left today, and when they come back | disabled |
| `falStyles: 'switched_off'` | the three styles are not available at the moment, and this is not because of your own limit | free styles only |
| `falStyles: 'budget_used_up'` | the app has reached its limit for the three styles today, this is not your own limit, and when they work again | free styles only |
| `limits` not loaded yet / failed | nothing / an error with "Try again" | disabled |

- Loops left: "2 of 3 loops left today", "No loops left today".
- Never: an amount of money, the word "budget", a status code, the name of a setting, "provider".
- Times are in the user's own zone, with weekday, because midnight UTC can be tomorrow for them: `formatMoment` in `lib/format.ts`, locale `en` like the rest. It is only used in what the browser renders after a click, so the server never formats one.
- `refusalMessage(error)` in `lib/api-errors.ts` gives the server's text for 409, 412, 428 and 429. 400 keeps the general text (its message is JSON of Zod), 401 the text about the session, and an answer without a status the offline text.

A failed loop: "The loop could not be made. It did not count for today's limit." as an alert in the motion view, and the main button is called "Try again" until the style or the prompt changes. If the user is looking at a second photo at that moment, the view stays, and the line there says it, with "Show loop".

#### Consent

"Create loop" with a fal style and `hasConsent: false` opens the consent dialog before anything is sent, also before the upload. It names the companies from `MOTION_CONSENT.companies`, and has the checkbox "I am 18 or older" (native, never ticked for the user), "Agree" (disabled until it is ticked) and "Not now". "Agree" calls `animations.consent` with the version of `MOTION_CONSENT`, and then starts the loop without another click.

- An error stays in the dialog as an alert, and "Agree" can be clicked again: the call can be repeated safely.
- 409 means that the text of this page is out of date: the server's message says to load the page again.
- 428 from `create` (the companies changed while the page was open) opens the dialog, too.
- The list of fal styles in the web app is one constant in `lib/motion/styles.ts`. The server decides: if the two ever differ, 428 opens the dialog anyway.
- It is not a `<form>`: React events of a portal reach the form behind it.

#### Requests and cache (`components/motion/use-loop.ts`, `use-motion-limits.ts`)

| Step | Request | Afterwards |
|---|---|---|
| start | upload if needed, `animations.create` | write the loop into the caches of `get` and `list`, `limits` again |
| follow | `animations.get` every 2 s while the dialog is open, until a final status | at the end `limits` again |
| cancel | `animations.cancel` | write the answer. It can be `succeeded` (too late): then show the preview. `limits` again |
| discard | `animations.discard` | write the answer, `limits` again |
| share | `posts.create { animationId, caption }` | the post on top of the feed as for a photo (one shared function, taken out of `CreatePost`), and the loop closed as `shared` in both caches |

- Writing a loop into the caches always cancels running requests for them first: an older answer would bring a closed loop back.
- `limits` has `staleTime: 0` and is read whenever the motion view opens, so it cannot show the number of an earlier loop. A running request for it is canceled before it is read again.
- Polling goes on after an error. No connection only leaves the last known state on screen, and React Query reads at once when it is back. 401 goes to `/login` (exists). 404 means that the loop is gone: back to the photo.

**Lost answers**:

- **create**: when it fails without a clear refusal (no status or 5xx) or with 409, read `list`. An open loop with our `imageKey` is the one we asked for: show it. Another one: "one loop at a time" and "Show loop".
  *Changed while coding* (found by AB.10): when the connection is lost before the request has reached the server, there is no loop to find. So without any answer the page reads the list and then asks again, five times, every 2 seconds. The server makes one loop at a time, so this cannot make two. A loop with our photo that the page did not know counts as ours in every status.
- **share**: after any failure read the loop. `closedReason: 'shared'` means that the post exists: close the dialog and read the feed again. `expired` or `discarded`: go to the photo view with photo and caption, and an alert that the loop is no longer kept. Otherwise keep the preview and the caption, and show the error.
- **cancel**: the next poll tells what happened. **discard**: can be repeated.

#### Watching (`components/motion/loop-player.tsx`)

Used by the feed (`object-cover` in the square), the post dialog and the preview (`object-contain`). A `<video muted loop playsInline preload="none" poster>`, one button, no browser controls.

- **No `autoPlay` attribute**, although the roadmap names it: it ignores reduced motion and starts videos nobody sees. The player calls `play()` when at least half of the picture is in view (`IntersectionObserver`), and `pause()` when it is not.
- What the user wants is `auto`, `play` or `pause`. "Pause loop" sets `pause` and stays through scrolling. In `auto` the loop plays only without "reduce motion". When that setting is switched on, everything stops and `play` goes back to `auto`; with it, leaving the view does the same.
- The button follows the events of the video (`play`, `pause`), not our wish, so a browser that refuses to start the video shows "Play loop". It is one button whose name changes, so it keeps the focus.
- If the video cannot be loaded, the poster stays; "Play loop" loads it again.
- The frame has its size before the video is there, so the page does not jump.
- `usePrefersReducedMotion` is a small hook on `matchMedia` with `useSyncExternalStore`. Spinners in these views stop with `motion-reduce:animate-none`.

The label "AI-generated" and "Download GIF" stand under the picture, not on it. The grid shows `animation.poster` through `next/image`, a small icon, and "AI-generated loop" in the name of the tile; the name of an ordinary photo does not change.

**Download GIF** (`components/motion/download-gif-button.tsx`): `fetch`, check status and type, then a link with `download` on a `blob:` address. A plain link would open or save an error page when the file is missing. The name is `loopsnap-ai-generated-<last 8 characters of the post id>.gif`, the same everywhere. A failure is an alert, and the button works again.

### Tasks

- [x] `imageKey` in `animationSchema` and `toAnimation`, with the unit tests of both and the HTTP test of `animations.get`; `trpc:generate`; `makeLoop` in `src/test/loops.ts` for the web tests.
- [x] `LoopPlayer` and `usePrefersReducedMotion`, with unit tests; extend the fake `IntersectionObserver` in `src/test/scroll.ts` so that a test can move one element in and out of view.
- [x] `DownloadGifButton` with unit tests.
- [x] The loop in `PostCard`, `PostDialog` and `PostsGrid`, with unit tests for a loop and for an ordinary photo.
- [x] `lib/motion/` (styles, messages), `formatMoment` and `refusalMessage`, with unit tests, one of them in the time zone Asia/Kathmandu.
- [x] `use-loop.ts` and `use-motion-limits.ts`, and the function that puts a new post on top of the feed taken out of `CreatePost`; with the cache tests of the test plan.
- [x] The motion view: style picker, prompt, loops left, notices, "Try again"; with unit tests.
- [x] `ConsentDialog` with unit tests, one of them with changed companies.
- [x] A general `ConfirmDialog` taken out of `DeleteCommentDialog`, which then uses it; the making view and the preview with "Discard", with unit tests.
- [x] Put the views together in `CreatePostDialog` and `CreatePost`: two drafts, the photo uploaded once, the open loop after opening, "New photo" and "Show loop", focus, the status line, the loop that is no longer kept; with unit tests. The existing tests of the dialog stay as they are, apart from the new request in their small backend.
- [x] `e2e/tests/motion.spec.ts` against the mock provider: upload, animate, share, the video plays in the feed; a double click on "Create loop" in a 390 and a 1280 pixel window makes one loop that is not canceled; a lost answer to `animations.create` and to `posts.create` (the request reaches the server, the page gets an error).
- [x] Docs: `docs/architecture.md` (the flow of the dialog, the player, line 20), `README.md` ("In progress"), and a note under T-14.1 in `docs/roadmap.md`: "Download GIF" reads the file with `fetch`, so files on another domain need CORS. Then an early run of the scenarios with `ACCEPTANCE_TICKETS=T-B.7`, and fixes for what it finds.

### Test plan

Nothing paid: the mock provider only.

**Unit (Vitest, jsdom)**. jsdom plays no video, so the tests replace `play()` and `pause()` and send the events.

- Player: in view, out of view, back; paused by the user, then scrolled; `play()` refused; the setting on from the start and switched on while playing; error, then "Play loop"; two players do not influence each other.
- GIF: name, wrong status, wrong type, no connection, then success; a double click loads once.
- Messages: each row of the table above, their order, and that no text has a word from "Never".
- Motion view: prompt blank, only spaces, 200 and 201 characters; the chosen style becomes unavailable and stays reachable; a prompt is not sent with another style.
- Consent: not asked for a free style; "Not now" and Escape send nothing; error, then success; 409; 428 from `create`; `hasConsent: false` after the companies changed, although the user agreed before.
- Drafts: caption, photo, style and prompt after cancel, failure, refusal and discard; "Try again" and an ordinary share after an upload do not upload again; "New photo" is empty and the loop keeps its caption.
- A loop that is no longer kept (AB.31): the preview is open, the share gets 409, `get` says `expired`: alert, caption still there, no post, and a new loop can be started.

**Client cache, slow answers** (held while the user goes on):

- `create`: closing and opening the dialog meanwhile shows the progress, and a second click sends nothing.
- `list` at the opening: the user chooses a photo first, and the form stays. A `list` that was read before the share and answers after it does not bring the loop back.
- `get`: an answer from before the cancel, the discard or the share does not bring the loop back.
- `limits`: one that was on its way when the loop started does not show the old number.
- `cancel` that answers `succeeded`: the preview.
- share: the button is disabled and the dialog cannot be closed; a feed request that was running does not remove the new post.

**Client cache, lost answers**: `create`, share, `cancel`, `discard` and `consent`, each as in "Lost answers" above; and share when the read after it fails, too: the error is shown, and the next try ends well.

**What can clear a "stale" mark before the list is read again**:

- `limits`: a second change (start, then cancel) while the first reading runs; and opening the motion view again.
- `animations.list`: it is read at every opening; a change between two openings writes the loop itself, so it does not depend on the mark.
- the feed: loading another page after a share, while the refresh runs, keeps the new post on top. The profile and the saved list keep the tests they have.

**Backend**: the mapper and `animations.get` with `imageKey`; a photo of a discarded loop can be shared with it.

**e2e**: `e2e/tests/motion.spec.ts` (tasks) and the scenarios below. The full suite is run in `verify-change`.

### Acceptance criteria

1. A user can choose a style, make a loop, look at it and share it; the post is on top of the feed without a reload, and still there after one.
2. Motion is optional: without it, sharing a photo works as before, and the existing scenarios of the dialog (Epics 6, 9 to 12) stay green.
3. The motion view shows the five styles, the loops left today, and which styles cannot be used and why, without technical details or money.
4. No photo and no prompt of a fal style leaves the browser before the user has agreed; "Slow zoom" and "Parallax" never ask.
5. The wait is shown at once, says that it can take about a minute, can be canceled, and survives closing the dialog, a reload and a lost connection.
6. The preview says until when the loop is kept. A discard asks first.
7. Nothing the user typed is lost by a cancel, a refusal, a failure, a discard or an expired loop.
8. A double click or a lost answer never makes two loops or two posts, and never leaves the user without the one that was made.
9. An ordinary photo can be shared while a loop is being made or waits.
10. Loops play without sound in the feed and in the post dialog, only in view, and stop by "Pause loop" or "reduce motion". The grid stands still.
11. A loop that cannot play is still a picture, and the page does not jump.
12. "Download GIF" saves a GIF whose name says that it is AI-generated, or shows an error. Every loop has the label "AI-generated"; an ordinary photo has neither.
13. Everything works with the keyboard and a screen reader, fits a window of 390 pixels, and has no serious axe finding in both themes.
14. No paid request was made, and no file with a code owner changed.

**Epic B scenarios that this ticket makes pass** (`epic-b.spec.ts` and `helpers/motion.ts`):

| Scenario | "Then" lines and exact checks | Criterion or test |
|---|---|---|
| AB.1 | five styles; `3 … left`; a `role=status` with "being made" and the button "Cancel"; "Share" absent or disabled; preview with "Discard", "AI-generated", the caption, a moving video; not in the feed before; first post after; no page load; the next opening is empty | 1, 5 |
| AB.2 | no "Prompt" with the other styles; "200" is visible; blank: disabled; nothing longer is sent; one `create`; the prompt is not in Alan's page nor in `posts.findAll` | 3, 4 |
| AB.3 | ordinary posts without label, "Play loop" and "Download GIF"; back to photo and caption; still 3 left | 2 |
| AB.4 | "minute"; "Create loop" absent or disabled; after the cancel style, prompt and "2 left", without a reload; nothing 15 s later | 5, 7 |
| AB.5 | the page can be used; progress after a reload; "24 hours" and the time in the user's zone, 12 or 24 hours; one loop used | 5, 6 |
| AB.6 | question named "Discard …" with a button that starts with "No", "Cancel" or "Keep" ("Keep loop") and one that starts with "Discard"; back to the motion view; not offered after a reload | 6, 7 |
| AB.31 (no browser test) | the preview is open and the loop is no longer kept | 7: component test. The backend part is done (T-B.6) |
| AB.32 | "New photo": empty form, "being made"; "one loop" and a disabled "Create loop"; "Show loop"; the same `expiresAt` after a reload; the order of the posts | 9 |
| AB.33 | not asked for a free style; "fal" and "Google"; not ticked; "Not now" and Escape; asked again; error as an alert; goes on by itself; not again after signing in; Alan is asked | 4 |
| AB.7 | alert with "did not count", without `provider`, `fal`, codes; style and prompt still there; "Try again" with Enter; 2 left | 7 |
| AB.8 | the second failure shows the alert and "Try again" again; 3 left in the same view; the photo can be shared | 2, 7 |
| AB.10 | offline for 4 s; the same loop; a failed share keeps preview and caption; one post | 5, 8 |
| AB.11 | double clicks with answers that take a second: one loop, one post | 8 |
| AB.12 | 401 and foreign loops (done in T-B.6); the session ends while waiting: `/login` within 20 s | 5, by the poll |
| AB.14 | the number goes down; at 0 a text with "limit" or "no loops left", the time of midnight UTC in the user's zone, "Create loop" disabled, also after a reload | 3 |
| AB.17 | fal styles disabled, arrows skip them; one text with "limit", "not … your" and the time, without money or "budget"; Bob's alert says the same and keeps his prompt; budget 0: "not available", "Create loop" disabled for every style | 3, 7 |
| AB.35 | as AB.17 with "not available" and "your own limit", without a number that looks like a status code; no loop for Bob; Grace shares hers; after the switch is on again all five can be chosen | 3, 7 |
| AB.19 | plays by itself, muted, repeats, at 390 and 1280 pixels; stops out of view, plays again; a pause stays; name, caption, heart, comments, "Save" | 10 |
| AB.20 | nothing plays in the grid; the name of the tile has "loop" or "AI-generated", that of the photo has not; plays in the dialog, also from "Saved" | 10, 12 |
| AB.21 | no broken `<img>`; the poster is a loaded picture at least half as wide as the post; the height changes by at most 1 pixel; `play()` refused: "Play loop" | 11 |
| AB.22 | still in feed, dialog and preview; Enter plays one, the focus stays on the button; no running animation in the progress; switched on while playing | 10, 13 |
| AB.23 | name `ai…generated….gif`, the same in feed and dialog, by keyboard, too; no page load; an error is an alert and saves nothing. The file itself is from T-B.5 | 12 |
| AB.24 | the video in the page is not stretched (`object-fit` is not `fill`); size, length, shape and private data are from T-B.5 | 10 |
| AB.25 | Tab and arrows; one announcement of the start and one with "ready"; focus in the dialog; axe in both themes on six views; 390 pixels without sideways scrolling | 13 |

**Left to later tickets**: AB.26, AB.27 and AB.29 (T-B.8), AB.30 (T-B.9). "Report" on somebody else's loop is T-B.8.

### Risks

- **The size of the dialog's state** is the main risk: four views, two drafts and a server that changes by itself. The rules above are in hooks with tests of their own; `CreatePostDialog` only chooses the view.
- **Real waits differ from the mock**: about a minute instead of seconds. Nothing depends on the length, but only the showcase clips show it for real.
- **Videos cost data** on mobile. `preload="none"` and playing only in view keep it to what is watched.
- **Going back**: revert the PR. `ANIMATION_DAILY_BUDGET_USD=0` stops new loops without a deploy; loops that were shared go on playing, and after a revert they show the uploaded photo.

### Deviations from course

None: the course has no Motion.

## Blocked

**AB.4 read the list of loops too early (solved by #163).** It is the only failure in the first CI run of #162 (52992867727): 281 tests passed, AB.4 failed on both tries with "the loop was started" (`epic-b.spec.ts:393`).

- **Why**: after `expectMaking` the scenario reads `animations.list` once. The dialog says "being made" at the click, before `animations.create` has been answered, so the loop may not exist yet. From the traces of the CI run, all on 2026-12-31 at 15:56 UTC:

  | Try | `animations.create` | `animations.list` of the scenario |
  |---|---|---|
  | 1 | sent at 24.051 s, no answer before the end of the test | sent at 24.037 s, answered after 5.3 ms |
  | 2 | sent at 26.765 s, answered 200 after 19.3 ms | sent at 26.771 s, answered after 6.3 ms |

- **It is not only a matter of the order**: the follow-up of the implement step said that AB.4 passes in the order of the full suite. That was wrong. In CI it ran after AB.1 to AB.3 and failed twice.
- **The app does what the scenario asks**: "at once the dialog shows progress, and assistive technology announces that the loop is being made" (`epic-b.md`, AB.4). Until the server has answered, "Cancel" is there but disabled. To say "being made" only after the answer would make the test pass, but it would go against "at once", and with a slow connection the user would wait without this message. So the app was not changed.
- **What the human must do**: have the scenario repaired on a `test/*` branch (`write-acceptance`) and merge it. Suggested, not run: put this line before `const [loop] = await readLoops(ada.request);` in AB.4 (`epic-b.spec.ts:392`):

  ```ts
  await expect.poll(async () => (await readLoops(ada.request)).length).toBe(1);
  ```

  The other scenarios of this ticket that call `expectMaking` do not have this fault: they wait for the preview, or for a later step, before they read the list.

  Then merge `main` into this branch, set the status back to `shipped` here and in `docs/progress.md`, push, and go on with the ticket driver. Running CI again without the repair is no fix: the test would stay flaky.
- **Fixed by #163** with the line above. With this UI, AB.4 alone then passed 3 of 3 runs, each with fresh servers.

**A web test ran into its time limit (solved on this branch).** The second CI run of #162 (52996040407) stopped at `create-loop.test.tsx`, "goes from the photo to a shared loop on top of the feed": more than 5000 ms on a busy runner, after 4823 ms in the run before. Nothing else failed in that run, but it ended before the browser tests. This file now has a limit of 20 seconds; no test or expectation changed.

**AB.21 could not pass as it was written (solved by #161).** All tasks are done; this is the only open point. 22 of the 23 scenarios of this ticket pass.

- **What fails**: the last part, "a browser that lets a video start only while it handles a click" (`epic-b.spec.ts:1285`, `expectStill`). The parts before it (the video cannot be loaded, the video comes late) pass.
- **Why**: the fake browser refuses `play()` unless `navigator.userActivation.isActive`. Playwright runs its own calls in the page as a user gesture (`userGesture` in `playwright-core`), so this is always true. Measured with a page that only did `goto('/login')`: inactive at 51 ms, active from 86 ms on, before the test had done anything. So the fake never refuses, the loop plays as AB.19 wants it, and the scenario expects it to stand still. An app that passes both would have to detect the test.
- **The app does the right thing**: `e2e/tests/motion.spec.ts`, "a browser that starts a video only for a click…", has a fake that looks at the click event itself. There `play()` is refused, the picture and "Play loop" are shown, and a click starts the loop. It checks the preview in the dialog, which uses the same `LoopPlayer` as the feed.
- **What the human must do**: have the scenario repaired on a `test/*` branch (`write-acceptance`) and merge it. Suggested: in the `addInitScript` of AB.21, replace both uses of `navigator.userActivation.isActive` by a variable that is true only during a click:

  ```ts
  let isInClick = false;
  window.addEventListener('click', () => (isInClick = true), { capture: true });
  window.addEventListener('click', () => (isInClick = false));
  ```

  Then merge `main` into this branch, set `Status: verifying`, and go on.
- **Fixed by #161**, not with the patch above: the "play" event fires after the click handler has ended, so a flag that is true only during the click would also pause the loop that the user has just started. The fake now allows `play()` within 1 second after a trusted click and remembers the videos it allowed.

### Results so far

- Web unit tests: 578 passed. Backend: the mapper and the HTTP tests of `animations.*` passed. `check-types` for all packages and `lint` for web and e2e passed. The full suite has not been run: that is `verify-change`.
- Scenarios of T-B.7: 22 passed, AB.21 failed. They were run in parts: AB.10, AB.17, AB.25 and AB.35 failed in the first run and passed later. AB.17 and AB.35 start the **built** web app, so run `pnpm build` first; without it they hang until their time limit of 6 minutes.
- Found by the scenarios and fixed: AB.10 (see "Lost answers"), and in AB.25 too little contrast in the chosen style.

### Follow-ups

- **`ECONNRESET` in the proxy of Next.js**: one run of AB.10 failed at the sign-up with a 500, "Failed to proxy … read ECONNRESET", after some idle seconds. Probably the backend closes an idle connection at the moment when Next.js uses it again; not checked. Not from this ticket, but a user could meet it, too.
- **AB.4 had a race**: it stopped the first CI run and is fixed by #163 (see "Blocked").
- A message outside the dialog when a loop is ready, and pausing the feed under a dialog (see "Out").

## For the human
<!-- only for `· you build` tickets: the parts the human writes, their files and tests, and pointers -->

## Review (round 1)
<!-- review-change: findings table · verdict -->

## Verification (round 1)

2026-12-31, on 3bedfe8. `main` has nothing that this branch does not have.

Verdict: **FAIL**

No fault was found in the app: every check that exists passes. But one check that AB.33 needs was never written, although its task is ticked.

### To fix

1. **The consent dialog after a change of the companies has no test** (AB.33, "as long as the companies are the same"). `e2e/acceptance/checked-elsewhere.md` gives this part to "a component test. Due in T-B.7", the test plan names it, and the task "`ConsentDialog` with unit tests, one of them with changed companies" is ticked. No web test changes `MOTION_CONSENT`: all of them see `fal and Google` and version 1. Needed: a test with other companies and version 2 and `hasConsent: false`. The dialog names the new companies, nothing is sent before "Agree", and "Agree" sends version 2. From reading `consent-dialog.tsx` it should pass: names and version both come from the constant. The backend half is proven (`motion-consent.int.test.ts`, "asks again when the companies change").
2. **Smaller, from the test plan**: "`get`: an answer from before the cancel, the discard or the share does not bring the loop back" is tested for the cancel only. Add the discard and the share, or write down why no such answer can be on its way (polling ends when the loop is ready).

### Commands

| Check | Result |
|---|---|
| `pnpm lint` | pass, 8 tasks |
| `pnpm check-types` | pass, 6 tasks (5 from the Turbo cache) |
| `pnpm test` | **failed at first**: web 578, trpc 198 and scripts 897 passed; backend 1213 of 1214. See below |
| `pnpm --filter backend test --project integration test/motion-limits.int.test.ts`, after the fix | pass, 40 tests. The rest of the backend suite was not run again: only this test file changed |
| `pnpm build` | pass, 4 tasks (3 from the Turbo cache) |
| Migrations on an empty database | not due: no change of the schema or a migration |
| `ACCEPTANCE_TICKETS=T-B.7 pnpm test:e2e`, in two parts | pass: `epic-b` 29 in the main checkout; all other files 254 in an extra worktree (31 of our own e2e tests, 2 temporary smoke tests, 221 scenarios of Epics 1–12) |
| `node scripts/ci/guards.mjs` | pass, 64 files, no violations |
| Scan of the diff | no secret, env file, transcript, disabled check or new `any`; no file with a code owner; no change in `e2e/acceptance` |

**The failed test was wrong, not the code.** `motion-limits.int.test.ts`, "is stored with its price and its job, and shown without them", compares the whole answer, and did not know `imageKey`, which this ticket adds on purpose. The field was added to the expected answer in a commit of its own (3bedfe8). The comparison is as strict as before.

### Acceptance criteria

| # | Result | Evidence |
|---|---|---|
| 1 | ✅ | AB.1; `motion.spec.ts`, "a photo becomes a loop that plays in the feed" |
| 2 | ✅ | AB.3, AB.8; all scenarios of Epics 6 and 9 to 12 |
| 3 | ✅ | AB.2, AB.14, AB.17, AB.35; `messages.test.ts`, "never mentions what only developers know" |
| 4 | ✅ | AB.33 in the browser; `create-loop.test.tsx`, "is asked before anything is sent…" (no upload, no `create`). The change of the companies is open, see "To fix" |
| 5 | ✅ | AB.4, AB.5, AB.10 |
| 6 | ✅ | AB.5, AB.6 |
| 7 | ✅ | AB.4, AB.6, AB.7, AB.17; `create-loop.test.tsx`, "keeps photo and caption when the loop is no longer kept" |
| 8 | ✅ | AB.10, AB.11; `motion.spec.ts`, the double clicks at 390 and 1280 pixels and "a lost answer makes neither…" |
| 9 | ✅ | AB.32 |
| 10 | ✅ | AB.19, AB.20, AB.22 |
| 11 | ✅ | AB.21 |
| 12 | ✅ | AB.23, AB.3; `download-gif-button.test.tsx` |
| 13 | ✅ | AB.25 |
| 14 | ✅ | every e2e run uses the mock provider (`scripts/e2e-stack.mjs`); no path of `CODEOWNERS` in the diff |

### Acceptance scenarios

| Scenario | Result | Evidence |
|---|---|---|
| AB.1 | ✅ | `epic-b.spec.ts` |
| AB.2 | ✅ | `epic-b.spec.ts` |
| AB.3 | ✅ | `epic-b.spec.ts` |
| AB.4 | ✅ | `epic-b.spec.ts` |
| AB.5 | ✅ | `epic-b.spec.ts` |
| AB.6 | ✅ | `epic-b.spec.ts` |
| AB.7 | ✅ | `epic-b.spec.ts` |
| AB.8 | ✅ | `epic-b.spec.ts` |
| AB.10 | ✅ | `epic-b.spec.ts` |
| AB.11 | ✅ | `epic-b.spec.ts` |
| AB.12 | ✅ | `epic-b.spec.ts` |
| AB.14 | ✅ | `epic-b.spec.ts` |
| AB.17 | ✅ | `epic-b.spec.ts` |
| AB.19 | ✅ | `epic-b.spec.ts` |
| AB.20 | ✅ | `epic-b.spec.ts` |
| AB.21 | ✅ | `epic-b.spec.ts`, with the repair of #161 |
| AB.22 | ✅ | `epic-b.spec.ts` |
| AB.23 | ✅ | `epic-b.spec.ts` |
| AB.24 | ✅ | `epic-b.spec.ts` |
| AB.25 | ✅ | `epic-b.spec.ts` |
| AB.31 | ✅ | no browser test. `create-loop.test.tsx`, "keeps photo and caption when the loop is no longer kept"; `animations.cleanup.int.test.ts` and `share-loop.int.test.ts` for the backend |
| AB.32 | ✅ | `epic-b.spec.ts` |
| AB.33 | ❌ | the browser test passes; the component test for changed companies is missing |
| AB.35 | ✅ | `epic-b.spec.ts` |
| AB.9, AB.13, AB.15, AB.18, AB.34, AB.36 (T-B.6) | ✅ | `epic-b.spec.ts` |
| AB.16 (T-B.6) | ✅ | `motion-limits.int.test.ts`, "midnight UTC", with a fake clock |
| Epics 1–12, 221 scenario tests | ✅ | `epic-1.spec.ts` to `epic-12.spec.ts` |
| A2.2, A2.3 | not due | no change of `docker-compose.yml`, a `dev` script or `turbo.json` |

### UI smoke test

A temporary Playwright test (deleted) went from the photo over the style, the consent, the progress and the preview to the feed, at 1280 pixels in the light theme and at 390 pixels in the dark one. No console error or warning, no answer of 400 or above, no sideways scrolling. The mock makes the same clip from every photo.

- `docs/tickets/assets/T-B.7-styles-desktop.png`
- `docs/tickets/assets/T-B.7-preview-mobile-dark.png`
- `docs/tickets/assets/T-B.7-feed-desktop.png`

### Fixes after round 1

Both findings were right. Only tests changed, no code of the app, so the browser tests were not run again in this step.

1. **Changed companies**: `create-loop.test.tsx`, "names the new companies after a change, and agrees to that version". It runs the whole dialog with other companies, version 2 and `hasConsent: false`: the new names are shown, nothing is sent before "Agree" (no consent, no upload, no `create`), and "Agree" sends version 2.
2. **Old answers of `get`**: "ignores a poll from before the discard" and "… the share". Such an answer can be on its way: the dialog is closed during a poll, the loop gets ready, and the dialog is opened again, so the list already shows the preview.

Checked that the tests can fail: with a fixed version and fixed names in `consent-dialog.tsx` the first one fails, and with a `laterOf` that always takes the answer of `get` the other two fail. Web: 581 unit tests, `lint` and `check-types` pass.

## Verification (round 2)

2026-12-31, on 166fbc8. `origin/main` has nothing that this branch does not have.

Verdict: **PASS**

Since round 1 (3bedfe8) only a test, its fake server and documents changed (`git diff --stat 3bedfe8..HEAD`), no code of the app. So this round ran what the fix can affect. The browser, backend and scripts tests were **not run again**: their results are those of round 1, for the same app code.

### The findings of round 1

| Finding | Result | Evidence |
|---|---|---|
| 1. Changed companies (AB.33) | ✅ | `create-loop.test.tsx`, "names the new companies after a change, and agrees to that version". It fails with a fixed version and with fixed names in `consent-dialog.tsx` |
| 2. An old answer of `get` after a discard or a share | ✅ | "ignores a poll from before the discard" and "… the share". Both fail when `use-loop.ts` always takes the answer of `get` |

The faults were put in one at a time and taken out again. A fourth one, no cancelling of running requests in `write`, was found by "ignores a list from before the share".

### Commands

| Check | Result |
|---|---|
| `pnpm lint` | pass |
| `pnpm check-types` | pass, 6 tasks (5 from the Turbo cache) |
| `pnpm turbo run test --filter=web` | pass, 49 files, 581 tests (from the Turbo cache, for the same files) |
| `vitest run create-loop.test.tsx`, without the cache | pass, 45 tests |
| `pnpm build` | pass, 4 tasks (3 from the Turbo cache) |
| `node scripts/ci/guards.mjs` | pass, 68 files, no violations |
| Migrations on an empty database | not due: no change of the schema or a migration |
| Scan of the changes since round 1 | no disabled check, no new `any` |
| `git diff origin/main...HEAD -- e2e/acceptance` | empty |

### Acceptance criteria and scenarios

- Criterion 4 ✅: the open part, the change of the companies, is now covered (finding 1).
- AB.33 ✅: the browser test passed in round 1, and the component test that `checked-elsewhere.md` asks for exists and passes.
- Criteria 1 to 3 and 5 to 14, and all other scenarios: ✅ as in round 1. A2.2 and A2.3 are not due.
- UI smoke test: not repeated, the screenshots of round 1 show the same app code.

## Review (round 1)

Headless reviewer with Read, Grep and Glob only.

Summary: I read the whole diff, the ticket with both verification rounds, and the changed or related files where I needed context (`use-create-post.ts`, `use-photo-picker.ts`, `use-form-submit.ts`, `upload-image.ts`, the uses of `source_image` in the backend, and AB.1, AB.7, AB.8, AB.31, AB.32 and part of AB.33 in `epic-b.md`). Checked by reading, without a finding: consent before upload and create, retries and lost answers of create, share, cancel and discard, old answers against the two caches, resetting the limits, the player with reduced motion and a refused `play()`, the GIF download, the shared code for a new post in the feed, the extracted `ConfirmDialog`, the `imageKey` contract and the tests for it. The list of changed files has nothing under `e2e/acceptance` and no copied course material. The one major finding is lost user input after a failed loop, when the style of a second photo is changed. It is a one-line fix plus a test. The minor findings are in the same state logic of the two drafts and are cheap to fix along with it. Not checked, because I could not run commands: unit, integration and browser tests, lint, types, build and guards (I rely on the verification report; its browser and backend results are from round 1, for the same app code). I found the failures above by following the code and did not reproduce them. I also could not check the real focus behaviour of Base UI, contrast and layout at 390 pixels, video playback in real browsers, whether `trpc:generate` leaves the generated router unchanged, or loops from the real provider.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | major | apps/web/src/components/posts/use-create-post.ts:161 | Changing the style or prompt of the second draft makes the draft of a failed loop unreachable, so the user loses its photo, caption and prompt. This breaks acceptance criterion 7. Steps: start loop A (caption and prompt typed), click "New photo", choose a second photo, click "Animate". A fails, and the line shows LOOP_FAILED with "Show loop". Now pick any style for the second photo. `change()` runs `if (failed) setChangedAfter(failed.id)` without checking `isAtOwn`, so `failed` becomes undefined and `failedElsewhere` with it. The alert and "Show loop" disappear. A is not open, so `otherLoop` does not offer it either, and nothing else sets `current` back to A's place. "Back" only clears the second draft, and a later "New photo" clears A's draft. The existing test 'that fails while the user is at another photo is announced there' stays in the photo view and never changes a style, so it does not catch this. | Dismiss the failure only for the draft it belongs to: `if (failed && isAtOwn) setChangedAfter(failed.id)`. Add a component test: the loop fails while the second photo is in the Motion step, change the style there, then expect the alert and "Show loop" to be still there and to lead back to the first photo, prompt and caption. |
| 2 | minor | apps/web/src/components/posts/use-create-post.ts:107 | When a waiting loop turns out to be expired (or discarded in another tab) at the next opening, and the user was last at the other draft, the LOOP_GONE message is not shown where the user is. (a) Second draft empty: `onOpenChange` calls `switchTo(loops.latest)`, which moves to the loop's draft with step `motion`. `refresh` still has the old `isAtOwn === false` in its closure, so it skips `setStep('photo')`. The preview turns into the Motion step without a word, because MotionView does not render the form's root error. (b) Second draft not empty: the error is set on the draft that is not on screen, "Show loop" disappears because the loop is closed, and that draft with its caption can no longer be reached. The test 'that has expired while the dialog was closed' covers only the case where the loop's draft is current. | In the not-shared branch, decide from the current state and not from the closure. For (a), always go to the photo view when the loop's draft is on screen after `switchTo`. For (b), keep a way back to that draft, for example by treating an own loop that expired or was discarded elsewhere like `failedElsewhere`, with the LOOP_GONE text and a button. Add a test for each case. |
| 3 | minor | apps/web/src/components/posts/use-create-post.ts:181 | `failedElsewhere` ignores `isStarting`. If loop A failed while the user was at the second photo, and the user then clicks "Create loop" for that photo, A stays the latest loop until `create` has answered (up to about ten seconds of retries when offline). During that time the making view shows "Your loop is being made." next to the alert "The loop could not be made" and a "Show loop" button. Clicking it moves `current` to A's draft while the start goes on for the other place, so the user ends in A's Motion step and not at the loop they have just started. | Offer it only in the photo and motion views, as `otherLoop` does through `elsewhere`: `failedElsewhere: elsewhere && failed && !isAtOwn ? failed : undefined`. |
| 4 | minor | apps/web/src/components/posts/create-post-dialog.tsx:52 | The effect that rescues the focus depends only on `[view, isBusy]`. "Show loop" for a failed loop, clicked in the Motion step of the second photo, goes from `motion` to `motion`: the draft changes and the clicked button is removed, but `view` does not change, so the effect does not run. Unless Base UI's focus trap steps in, a keyboard user is left with the focus on `body`, against the plan's focus rule. | Add something that changes with the draft to the dependencies, for example the current place returned by `useCreatePost`, and test the focus after "Show loop" from the Motion step. |

High risk: no — No change to auth, authorization, upload checks, migrations, infrastructure or the server's quota and budget code. The only API change is `imageKey`, the key of the user's own upload, returned by procedures that answer only for the user of the session. The web app now repeats `animations.create` by itself after a lost answer, but the server still allows one open loop at a time and still enforces consent, daily limit and budget.

Verdict: **CHANGES REQUESTED**. Findings (blocker / major / minor / nit): 0 / 1 / 3 / 0.

### Fixes after review round 1

All four findings were right.

| # | Fix | Test in `create-loop.test.tsx`, "the open loop" |
|---|---|---|
| 1 | A change of the style or prompt dismisses the failure only at the draft it belongs to | "that failed stays reachable when the style of the other photo changes" |
| 2 | Each draft has its own step, so no answer depends on an old closure. A loop that expired, was discarded or was canceled elsewhere is announced at the other draft, with "Show photo". The canceled one was not in the finding, but lost its draft in the same way | "that has expired is announced also after the other photo was shared"; "that expired beside a second photo leads back to its own"; "that was canceled in another tab beside …" |
| 3 | A loop that ended is offered only in the photo and motion views | "that failed is not offered while the other photo becomes a loop" |
| 4 | The effect for the focus also depends on the draft on screen | the test of finding 1, after "Show loop" |

Each fault was put back one at a time, and the test named here failed.

**Found by the scenarios: AB.22 failed once.** With "reduce motion", "Cancel" and "New photo" faded in when `create` had answered, and the scenario counts everything that runs at that moment. They no longer fade then (`making-view.tsx`). `motion.spec.ts`, "with reduced motion the buttons do not fade in…", holds the answer back, and fails without the fix. AB.22 passed 5 of 5 times after it.

**Run in this step**: web unit tests, `check-types` and `lint` for web and e2e, and the guards. All 29 tests of `epic-b` with `ACCEPTANCE_TICKETS=T-B.7`, and `motion.spec.ts`, in parts, in the main checkout and in an extra worktree (removed). They passed, except AB.22 (above) and AB.4 when it came first (see "Follow-ups"). The parts other than `motion.spec.ts`, AB.4, AB.11, AB.22 and AB.25 ran before the change in `making-view.tsx`. The full suite is for `verify-change`.

**A choice for the reviewer**: when the user reads that the first loop failed, and then starts a loop from the second photo, the message goes away, and with it the way back to the first draft. The dialog holds two drafts and one loop, and "Show loop" was offered until then.

## Verification (round 3)

2026-12-31, on f2e4df6. `origin/main` has nothing that this branch does not have.

Verdict: **PASS**

Since round 2 the state of the two drafts and the progress view changed (the fixes after review round 1), so the browser tests were run again in full. The backend, `packages/trpc` and `scripts/` did not change since round 1, so their unit and integration tests were **not run again**.

### Commands

| Check | Result |
|---|---|
| `pnpm lint` | pass, 8 tasks (from the Turbo cache, for the same files) |
| `pnpm check-types` | pass, 6 tasks (from the Turbo cache, for the same files) |
| `pnpm turbo run test --filter=web --force` | pass, 49 files, 587 tests |
| `pnpm build` | pass, 4 tasks (3 from the Turbo cache) |
| `ACCEPTANCE_TICKETS=T-B.7 pnpm test:e2e`, in two parts at the same time | pass: `epic-b` 29 in the main checkout; all other files 255 in an extra worktree (32 of our own e2e tests, 2 temporary smoke tests, 221 scenarios of Epics 1–12). None failed or skipped |
| Migrations on an empty database | not due: no change of the schema or a migration |
| `node scripts/ci/guards.mjs` | pass, 68 files, no violations |
| Scan of the changes since round 2 | no secret, env file, transcript, disabled check or new `any` |
| `git diff origin/main...HEAD -- e2e/acceptance` | empty |

### The findings of review round 1

For findings 1 to 3 the fault was put back in the extra worktree, one at a time, and the named test failed.

| # | Result | Evidence in `create-loop.test.tsx`, "the open loop" |
|---|---|---|
| 1 | ✅ | "that failed stays reachable when the style of the other photo changes" |
| 2 | ✅ | "that expired beside a second photo leads back to its own" and "that was canceled in another tab beside …" failed with the fault; "that has expired is announced also after the other photo was shared" passes. In the browser: the smoke test below |
| 3 | ✅ | "that failed is not offered while the other photo becomes a loop" |
| 4 | ✅ | the focus check in the test of finding 1 passes; the fault was not put back in this step |
| AB.22, the fading buttons | ✅ | AB.22, and `motion.spec.ts`, "with reduced motion the buttons do not fade in when the loop has started" |

### Acceptance criteria

| # | Result | Evidence |
|---|---|---|
| 1 | ✅ | AB.1; `motion.spec.ts`, "a photo becomes a loop that plays in the feed" |
| 2 | ✅ | AB.3, AB.8; all scenarios of Epics 6 and 9 to 12 |
| 3 | ✅ | AB.2, AB.14, AB.17, AB.35; `messages.test.ts` |
| 4 | ✅ | AB.33; `create-loop.test.tsx`, "is asked before anything is sent…" and "names the new companies after a change…" |
| 5 | ✅ | AB.4, AB.5, AB.10 |
| 6 | ✅ | AB.5, AB.6 |
| 7 | ✅ | AB.4, AB.6, AB.7, AB.17; the tests of findings 1 and 2 above |
| 8 | ✅ | AB.10, AB.11; `motion.spec.ts`, the double clicks at 390 and 1280 pixels and "a lost answer makes neither…" |
| 9 | ✅ | AB.32 |
| 10 | ✅ | AB.19, AB.20, AB.22 |
| 11 | ✅ | AB.21 |
| 12 | ✅ | AB.23, AB.3; `download-gif-button.test.tsx` |
| 13 | ✅ | AB.25 |
| 14 | ✅ | every e2e run uses the mock provider; the guards report no violation, and no path of `CODEOWNERS` is in the diff |

### Acceptance scenarios

| Scenario | Result | Evidence |
|---|---|---|
| AB.1 to AB.8, AB.10, AB.11, AB.12, AB.14, AB.17, AB.19 to AB.25, AB.32, AB.33, AB.35 | ✅ each | `epic-b.spec.ts`, this round |
| AB.31 (no browser test) | ✅ | `create-loop.test.tsx`, "keeps photo and caption when the loop is no longer kept", this round. The backend tests are from round 1 |
| AB.33, changed companies | ✅ | component test, see criterion 4 |
| AB.9, AB.13, AB.15, AB.18, AB.34, AB.36 (T-B.6) | ✅ each | `epic-b.spec.ts`, this round |
| AB.16 (T-B.6) | ✅ | `motion-limits.int.test.ts`, "midnight UTC", from round 1 |
| Epics 1–12, 221 scenario tests | ✅ | `epic-1.spec.ts` to `epic-12.spec.ts`, this round |
| A2.2, A2.3 | not due | no change of `docker-compose.yml`, a `dev` script or `turbo.json` |

### UI smoke test

A temporary Playwright test (deleted) at 1280 pixels in the light theme and at 390 pixels in the dark one: a loop is made, a second photo is chosen beside it, and the loop is discarded from outside while the dialog is closed. The next opening says that the loop is no longer kept, keeps the second draft, and "Show photo" leads back to the first photo and caption. A new loop from it is shared and plays in the feed. No console error or warning, no answer of 400 or above, no sideways scrolling. The screenshots of round 1 are still valid for the views they show; no new one was saved.

## Review (round 2)

Headless reviewer with Read, Grep and Glob only.

Summary: I read the diff, except its copy of the ticket file, which I read directly, plus the verification of round 3 and the related form and photo hooks, the tRPC provider and AB.32 in epic-b.md. Round 1: all four findings are fixed in the code, and each has a test. (1) A style change dismisses a failure only at its own draft. (2) Each draft has its own step, and a loop that expired or was canceled elsewhere is announced with "Show photo". (3) An ended loop is offered only in the photo and motion views. (4) The focus effect also depends on the place. The author rejected none. On the author's open question: I accept that the message about a failed first loop goes away once the user starts a loop from the second photo, because the way back was on screen until then. New: one major finding, the opposite direction of round 1's finding 1. The second draft becomes unreachable after "Show loop" and then cancel, discard or share. I found it by following the state code and did not reproduce it. Checked by reading, without a finding: consent before upload and create, retries and lost answers, old answers against the caches, resetting the limits, the player with reduced motion and a refused play(), the GIF download, the shared code for a new post in the feed, the extracted ConfirmDialog, the imageKey contract, and the new e2e tests. The list of changed files has nothing under e2e/acceptance, and I saw no copied course material. Not checked, because I could not run commands: unit, integration and browser tests, lint, types, build and guards. For those I rely on the verification report; its backend results are from round 1, and it says the backend has not changed since. I also could not check real focus behaviour in Base UI, contrast and layout at 390 pixels, video playback in real browsers, whether trpc:generate leaves the generated router unchanged, or loops from the real provider.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | major | apps/web/src/components/posts/use-create-post.ts:81 | A second draft is lost when the user does what the app tells them to do, which breaks acceptance criterion 7. Steps: a loop is being made or waits (draft A). The user clicks "New photo", chooses a photo, types a caption, clicks "Animate" and types a prompt (draft B). The step says "You can have one loop at a time. Share, discard or cancel the other one first." and offers "Show loop". `show()` sets `current` to A. The user then cancels, discards or shares the loop. After a cancel or discard, `isAtOwn` is true, so `endedElsewhere` is undefined, and `otherLoop` is undefined because no loop is open. After a share, the next opening clears A and stays at A. Nothing on screen leads back to B: the only action that goes there is `newPhoto`, which first calls `drafts[place].clear()`. B still holds the photo, caption and prompt in memory, but they can never be reached. The same happens when a loop from another tab is found: the user's own draft is in place 0, `create` is refused with "one loop at a time", and "Show loop" followed by "Cancel" leaves them at the other loop's photo. The existing test "says that another loop is open when that one is not ours, and shows it" ends exactly there and only checks the style of the foreign loop. The plan's note that an earlier second draft is dropped covers a click on "New photo", which AB.32 requires to be empty. It does not cover a cancel, discard or share of the loop. | When no loop is open and the draft that is not on screen is not empty, offer a way back to it, for example a "Show other photo" button in the status line that only sets `current`. After a shared loop, go to the other draft at the next opening if it is not empty. "New photo" can stay as it is. Add component tests: second photo with caption and prompt, "Show loop", then cancel, discard and share, and each time the second draft can be reached with everything typed. Extend the test with the loop from another tab in the same way. |
| 2 | minor | apps/web/src/components/posts/use-create-post.ts:85 | `show()` for a loop that the page did not know calls `drafts[otherPlace(current)].fillFrom(target)` without checking whether that draft holds something. Example: loop A failed while the user is at the second photo, and the line offers the way back to A. Meanwhile a loop was started in another tab. `create` for the second photo is refused, the new loop becomes `latest`, and "Show loop" overwrites the photo, caption and prompt of draft A and replaces `own`. It needs two tabs, so it is rare, but the loss is silent. | Fill the other place only when `drafts[place].isEmpty()`. Otherwise keep the typed draft, for example by showing a foreign loop without giving it one of the two drafts, or by asking first. If this is accepted as a limit of two drafts, write it into the plan next to "Two drafts". |

High risk: no — No change to auth, authorization, upload checks, migrations, infrastructure or the server's quota and budget code. The only API change is `imageKey`, the key of the user's own upload, in answers that only the author of the loop gets. The web app repeats `animations.create` after a lost answer, but the server still allows one open loop at a time and still enforces consent, the daily limit and the budget.

Verdict: **CHANGES REQUESTED**. Findings (blocker / major / minor / nit): 0 / 1 / 1 / 0.

### Fixes after review round 2

Both findings were right.

| # | Fix | Test in `create-loop.test.tsx` |
|---|---|---|
| 1 | "Show other photo" leads to the draft that is not on screen, with its step, photo, caption, style and prompt. After a shared loop the dialog opens with that draft | "leads back to the second photo after "Show loop" and cancel / discard / share / nothing"; "says that another loop is open when that one is not ours, and shows it" now goes back to the user's own photo |
| 2 | A loop from another tab takes an empty draft, also the one on screen. When both hold something, a dialog asks first ("Drop your other photo?") | "asks before a loop from another tab takes the place of a photo"; "from another tab does not take the place of a photo while the form is empty" |

- **More than the finding asked for**: the button is also there while the loop on screen is still open. Otherwise the only way back from "Show loop" would be to end the loop.
- **Found while fixing**: after a cancel or discard, the other draft would have announced "The loop is no longer kept", although the user had just ended it. The end of a loop is now announced only if the user has not seen it. The first test above covers it.
- "Show loop" and "Show other photo" are disabled while a post is shared, because its draft has to stay on screen until then. Test: "keeps the draft on screen while a photo is shared".
- This also settles the choice from round 1: the first draft can still be reached after a loop was started from the second one.

Put back one at a time, the overwriting of finding 2 and the wrong announcement each made the named tests fail.

**Run in this step**, on 6f760fb: all web unit tests (594), `check-types` and `lint` for web; all 29 tests of `epic-b` with `ACCEPTANCE_TICKETS=T-B.7`; `motion.spec.ts` and `create-post.spec.ts` (17) in an extra worktree (removed). All passed. A temporary browser test at 390 pixels (deleted) shared a loop beside a second photo and then that photo: no sideways scrolling in the preview, nothing in the console. The scenarios of the other epics and the backend tests were not run: that is for `verify-change`.

## Verification (round 4)

2026-12-31, on 23efb83. `origin/main` has nothing that this branch does not have.

Verdict: **PASS**

Since round 3 only the state of the two drafts, the status line and one new question changed (the fixes after review round 2, all in `apps/web`). So the web tests and all browser tests were run again. `apps/backend`, `packages/` and `scripts/` did not change since round 1, so their unit and integration tests were **not run again**; CI runs them on the PR.

### Commands

| Check | Result |
|---|---|
| `pnpm lint` | pass, 8 tasks (from the Turbo cache, for the same files) |
| `pnpm check-types` | pass, 6 tasks (from the Turbo cache, for the same files) |
| `pnpm turbo run test --filter=web --force` | pass, 49 files, 594 tests |
| `pnpm build` | pass, 4 tasks (from the Turbo cache, for the same files) |
| `ACCEPTANCE_TICKETS=T-B.7 pnpm test:e2e`, in three parts | pass: `epic-b` 20 in the main checkout and 9 in an extra worktree; all other files 255 in that worktree (32 of our own e2e tests, 2 temporary smoke tests, 221 scenarios of Epics 1–12). None failed or skipped |
| Migrations on an empty database | not due: no change of the schema or a migration |
| `node scripts/ci/guards.mjs` | pass, 68 files, no violations |
| Scan of the changes since round 3 | no secret, env file, transcript, disabled check or new `any` |
| `git diff origin/main...HEAD -- e2e/acceptance` | empty |

The first start of the `epic-b` part in the main checkout stopped before any test: this sandbox has no root env file, and the example values were not loaded. With them it ran.

### The findings of review round 2

Each fault was put back in the extra worktree, one at a time, and the named tests failed.

| # | Fault put back | Tests in `create-loop.test.tsx` that failed |
|---|---|---|
| 1 | no "Show other photo" | 6, among them "leads back to the second photo after "Show loop" and cancel / discard / nothing" |
| 1 | after a share the dialog does not open with the other draft | "leads back to the second photo after "Show loop" and share" |
| 2 | a loop from another tab overwrites a draft without asking | "asks before a loop from another tab takes the place of a photo" |

Both findings are ✅ fixed. In the browser: the smoke test below.

### Acceptance criteria

| # | Result | Evidence |
|---|---|---|
| 1 | ✅ | AB.1; `motion.spec.ts`, "a photo becomes a loop that plays in the feed" |
| 2 | ✅ | AB.3, AB.8; all scenarios of Epics 6 and 9 to 12 |
| 3 | ✅ | AB.2, AB.14, AB.17, AB.35; `messages.test.ts` |
| 4 | ✅ | AB.33; `create-loop.test.tsx`, "is asked before anything is sent…" and "names the new companies after a change…" |
| 5 | ✅ | AB.4, AB.5, AB.10 |
| 6 | ✅ | AB.5, AB.6 |
| 7 | ✅ | AB.4, AB.6, AB.7, AB.17; the tests of findings 1 and 2 above; the smoke test |
| 8 | ✅ | AB.10, AB.11; `motion.spec.ts`, the double clicks at 390 and 1280 pixels and "a lost answer makes neither…" |
| 9 | ✅ | AB.32; the smoke test |
| 10 | ✅ | AB.19, AB.20, AB.22 |
| 11 | ✅ | AB.21 |
| 12 | ✅ | AB.23, AB.3; `download-gif-button.test.tsx` |
| 13 | ✅ | AB.25. It does not open the new question "Drop your other photo?"; that is the shared `ConfirmDialog`, which was looked at in the smoke test, without an axe run |
| 14 | ✅ | every e2e run uses the mock provider; the guards report no violation |

### Acceptance scenarios

| Scenario | Result | Evidence |
|---|---|---|
| AB.1 to AB.8, AB.10, AB.11, AB.12, AB.14, AB.17, AB.19 to AB.25, AB.32, AB.33, AB.35 | ✅ each | `epic-b.spec.ts`, this round |
| AB.31 (no browser test) | ✅ | `create-loop.test.tsx`, "keeps photo and caption when the loop is no longer kept", this round. The backend tests are from round 1 |
| AB.33, changed companies | ✅ | component test, see criterion 4 |
| AB.9, AB.13, AB.15, AB.18, AB.34, AB.36 (T-B.6) | ✅ each | `epic-b.spec.ts`, this round |
| AB.16 (T-B.6) | ✅ | `motion-limits.int.test.ts`, "midnight UTC", from round 1 |
| Epics 1–12, 221 scenario tests | ✅ | `epic-1.spec.ts` to `epic-12.spec.ts`, this round |
| A2.2, A2.3 | not due | no change of `docker-compose.yml`, a `dev` script or `turbo.json` |

### UI smoke test

A temporary Playwright test (deleted) at 1280 pixels in the light theme and at 390 pixels in the dark one, with two real tabs. The page holds two photos with captions while another tab ends the loop and makes a new one. "Show loop" then asks "Drop your other photo?". After "Drop photo", "Show other photo" and "Show loop" lead back and forth, and the prompt is still there. The loop is shared and plays in the feed, the next opening shows the second photo with its caption, and that photo is shared, too. No sideways scrolling. The console had one entry, the browser's own line for the expected 409 ("one loop at a time").

Screenshot: `docs/tickets/assets/T-B.7-drop-photo-mobile-dark.png`. Those of round 1 are still valid for the views they show.

## Review (round 3)

Headless reviewer with Read, Grep and Glob only.

Summary: I read the code, test and documentation parts of the diff, the ticket with all earlier rounds, the verification of round 4, and related files (form submit, photo picker, query client, home page, `cancel` and `discard` in the backend service, AB.1, AB.19 to AB.20 and AB.31 to AB.32). Round 2: both findings are fixed in the code and have tests. 1. "Show other photo" leads to the draft that is not on screen, and after a shared loop the dialog opens with that draft. 2. A loop from another tab takes an empty draft, or asks before it replaces one. The author rejected no finding. The round 1 fixes are still in place. I accept that "New photo" drops an earlier second draft: AB.32 asks for an empty form, and the plan says so. New: three minor findings, none of which loses user input. They can be fixed now or listed as follow-ups. I found them by reading the code and did not reproduce them. Checked by reading, without a finding: consent before upload and create, retries and lost answers, old answers against the caches, resetting the limits, late answers against the state of the two drafts, reduced motion and a refused `play()`, the GIF download, the shared code for a new post in the feed, the extracted ConfirmDialog, the `imageKey` contract, and the e2e tests. The list of changed files has nothing under `e2e/acceptance`, and I saw no copied course material. Not checked, because I could not run commands: unit, integration and browser tests, lint, types, build and guards. For those I rely on the verification report; its backend results are from round 1, and it says the backend has not changed since. I also could not check the real focus behaviour of Base UI, contrast and layout at 390 pixels, an axe run on the new question "Drop your other photo?" (the report says there was none), video playback in real browsers, whether `trpc:generate` leaves the generated router unchanged, or loops from the real provider.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | minor | apps/web/src/components/posts/use-create-post.ts:210 | With two typed drafts and an open loop from another tab, the draft that is not on screen has no way back to it. `hasOtherDraft` is false whenever `otherLoop` is set, on the assumption (see the comment above it) that a loop button leads there. A loop the page did not know belongs to neither draft, so "Show loop" only opens "Drop your other photo?". The user has to decide about dropping a photo they cannot look at. They reach it again only after sharing or clearing the draft on screen, or after the foreign loop ends. Nothing is lost silently, and it needs two tabs. The existing test "asks before a loop from another tab takes the place of a photo" goes back to the first photo only after that loop is over. | Hide the button only when the open loop is the one that belongs to the other draft, for example `!(otherLoop && otherLoop.id === own?.id)` instead of `!otherLoop`. `LoopStatus` can already show both buttons. In that test, click "Show other photo" after "Keep photo" while the foreign loop is still open. |
| 2 | minor | apps/web/src/components/posts/use-create-post.ts:191 | A loop that expires while its preview is open can disappear without a word. For a loop made on this page, the list cache still says `queued`, so the `animations.get` query in use-loop.ts stays enabled with `staleTime: 0`. React Query then reads it again when the window gets the focus (refetchOnWindowFocus is not switched off in query-client.ts). If the user returns to the tab after the 24 hours, the answer is `expired`, `loop` becomes undefined, and the preview turns into the Motion step. `endedElsewhere` needs `!isAtOwn`, and only `refresh` (at an opening) and a failed share set LOOP_GONE, so no message is shown. The same happens when the loop was discarded in another tab. Photo and caption are kept, and AB.31 itself (clicking "Share") works. | Announce the end of the own loop also when its draft is on screen and the user did not end it here: go to the photo step with LOOP_GONE, as `refresh` does. Add a component test that expires the loop while the preview is open and then fires a `visibilitychange`. |
| 3 | minor | apps/web/src/components/motion/loop-player.tsx:54 | On a phone in landscape, no loop in the feed starts by itself. The feed is one column below 1024 pixels, and the picture is a square as wide as the page minus 32 pixels. At 844 x 390 that is a square of 812 pixels, of which at most 390 / 812 = 48 % can be in view, even without the sticky bar. `intersectionRatio >= 0.5` is therefore never true, although the loop fills the screen. "Play loop" still works. The tests use a width of 390 and 1280 pixels, so they do not see it. | Also count a loop as in view when it fills at least half of the height of the viewport (`entry.intersectionRect.height` against `entry.rootBounds?.height`), with a few more thresholds so that the observer reports it. Add a unit test for a picture that is taller than the window. |

High risk: no — No change to auth, authorization, upload checks, migrations, infrastructure or the server's quota and budget code. The only API change is `imageKey`, the key of the user's own upload, in answers that only the author of the loop gets. The web app repeats `animations.create` after a lost answer, but the server still allows one open loop at a time and enforces consent, the daily limit and the budget.

Verdict: **APPROVE**. Findings (blocker / major / minor / nit): 0 / 0 / 3 / 0.

## Metrics
- Model: claude-opus-5-6
- Second review (`/security-review` or `/code-review`, high-risk tickets only): not needed
- Started / shipped: 2026-12-31 / 2026-12-31 (PR open)
- Review rounds: 3
- Findings (blocker / major / minor / nit): 0 / 2 / 7 / 0 (1 major and 3 minor in round 1, 1 major and 1 minor in round 2, all fixed; 3 minor in round 3, open: follow-ups in T-B.8)
- Acceptance scenarios run (passed / total): 24 / 24 of this ticket (23 in the browser; AB.31 by component and integration tests). The 221 scenario tests of Epics 1–12 passed, too
- CI runs until green: 3 so far (two were red: the race in AB.4, then the time limit of a web test; the third is still to come). Three cancelled runs do not count
- Rescue interventions (count, reasons): 2 (the repair of scenario AB.21, #161: its fake browser never refused to play; the repair of scenario AB.4, #163: it read the list of loops too early)
- Learning interventions (count, what): 0

### Steps run by the driver
| Step | Result | Code | Model | Turns | Minutes | Output tokens | Cached tokens | Estimate, $ |
|---|---|---|---|---|---|---|---|---|
| plan | done | e3b0c44298fc | claude-opus-5-6 | 27 | 5.2 | 34985 | 1119621 | 2.53 |
| implement | blocked | d09db3adaede | claude-opus-5-6 | 53 | 39 | 122790 | 8349684 | 6.67 |
| verify | FAIL | 4329962fabfc | claude-opus-5-6 | 32 | 19.6 | 16182 | 1278546 | 1.45 |
| implement | done | ff16e3d335bc | claude-opus-5-6 | 13 | 2.7 | 6146 | 479348 | 0.75 |
| verify | PASS | ff16e3d335bc | claude-opus-5-6 | 12 | 2.3 | 4377 | 341028 | 0.59 |
| review | CHANGES REQUESTED | ff16e3d335bc | claude-opus-5-6 | 18 | 2 | 13178 | 444324 | 1.75 |
| implement | done | b9db4be3c3b5 | claude-opus-5-6 | 37 | 20.1 | 26830 | 1965703 | 1.98 |
| verify | PASS | b9db4be3c3b5 | claude-opus-5-6 | 22 | 17.9 | 9013 | 683748 | 0.88 |
| review | CHANGES REQUESTED | b9db4be3c3b5 | claude-opus-5-6 | 22 | 1.4 | 8808 | 603071 | 1.54 |
| implement | done | 3e635e9a91ed | claude-opus-5-6 | 30 | 12.1 | 21726 | 1572183 | 1.67 |
| verify | PASS | 3e635e9a91ed | claude-opus-5-6 | 25 | 18.4 | 11763 | 883152 | 1.1 |
| review | APPROVE | 3e635e9a91ed | claude-opus-5-6 | 35 | 1.8 | 11862 | 843960 | 1.82 |
| ship | done | 3e635e9a91ed | claude-opus-5-6 | 26 | 2.1 | 11940 | 1155947 | 1.36 |
| fix-ci | blocked | 3e635e9a91ed | claude-opus-5-6 | 14 | 1.5 | 6432 | 466327 | 0.71 |
