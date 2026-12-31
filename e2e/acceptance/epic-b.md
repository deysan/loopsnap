# Epic B — Motion: acceptance scenarios

Holdout set for Epic B (T-B.6 … T-B.9; the user sees nothing of T-B.1 … T-B.5 before that, and T-B.10 is infrastructure). Written from `docs/roadmap.md`, before any code of the epic; the course has no lessons about Motion. The agent that implements Epic B must not change this file; changes go through a `test/*` branch and the human's merge.

Scope: in the "Create new post" dialog a user turns the photo into a short loop: they choose a style or write a prompt, wait, look at the result, and share or discard it. The feed and the post dialog play the loop, and it can be downloaded as a GIF. Limits per user and for the whole app keep the cost under control, and photos and prompts are checked before anything is paid for. Out of scope: Motion in stories and profile pictures, animating a post that is already shared, sound, editing or trimming a loop, buying more loops, and tools for the person who reads the reports.

The tests are in `epic-b.spec.ts`. CI runs those of a ticket once it is shipped. What a browser cannot check is in [`checked-elsewhere.md`](checked-elsewhere.md).

**Product decisions.** The roadmap left some product questions open. The human decided them in the review of this file (2026-12-28), after the provider spike T-B.1 (2026-12-29) and before T-B.8 (2026-12-31); a line that depends on one of them ends with its number, like "(Q3)". The table with the decisions is at the end of this file.

Wording: as in Epics 5–12, the user acts in a browser on the web app at `http://localhost:3000`, with the backend, the worker and a migrated database running, and is signed in unless the scenario says otherwise. Quoted text is what the user sees or what assistive technology announces (the accessible name); letter case does not matter. "Mobile" is a 390 × 844 window, any other window is 1280 × 800. Messages are described by meaning, not by exact wording.

The Motion step: after a photo is chosen, the dialog has a button "Animate". It opens a step with a choice named "Style" ("Subtle motion", "Slow zoom", "Parallax", "Water and sky", "Custom prompt"), the number of loops the user has left today, and the buttons "Create loop" and "Use photo without motion". With "Custom prompt" there is also a text field "Prompt". While a loop is being made there is a button "Cancel"; when it is ready there are a preview, "Discard" and the usual "Caption" and "Share".

The fal styles: "Subtle motion", "Water and sky" and "Custom prompt" are made by a model at fal, a company outside our app, and the photo goes to fal and Google ([ADR 0011](../../docs/adr/0011-motion-video-provider.md)). From T-B.8 on, OpenAI first checks the photo and the prompt (Q13). "Slow zoom" and "Parallax" are made on our own machine and cost nothing. They are not checked and need no consent (Q10, Q13), and they go on working when fal is down (Q11) and when the global budget is used up (Q1). "Parallax" shows the photo as a card with a thin light edge that tilts in front of a blurred copy of itself (Q12).

Consent (Q10): before the first loop with a fal style, "Create loop" opens a dialog with the checkbox "I am 18 or older" and the buttons "Agree" and "Not now". It names every company that gets the photo: fal and Google, whichever model at fal is used, and from T-B.8 on also OpenAI. If the companies change, the user is asked again before the next loop that sends a photo; so T-B.8 asks everybody again. From T-B.8 on the dialog also has the line "I have the right to use the photos I animate, and the people in them agree." The user says this with "Agree"; it is not a second checkbox. In every scenario except AB.33 to AB.39, the users have agreed before.

Taking the consent back (Q14, from T-B.8 on): the settings of the user's own profile have a part named "Motion", in the dialog "Edit profile" or behind the button "Settings" (or "Options"). While the user has agreed, it has the button "Take back consent", which asks for a confirmation in a dialog whose name contains "take back".

One loop at a time (Q4): a user has at most one loop that is being made or waits to be shared. While there is one, the "Create new post" dialog opens with it and also has a button "New photo", which leads to the usual empty form for an ordinary photo; there, "Show loop" leads back. The next loop can be started when this one is shared, discarded, canceled, failed or deleted after 24 hours.

An animated post: a post whose photo is a loop. It has the label "AI-generated", the buttons "Pause loop" (while it plays) or "Play loop" (while it does not), "Download GIF" and, on somebody else's post, "Report".

The API scenarios are seen by a developer who sends plain HTTP requests through the web app. The routes are those of the roadmap: `animations.create`, `animations.get`, `animations.list` and `animations.cancel` under `/api/trpc/`. The status of a loop is `queued`, `processing`, `succeeded`, `failed` or `canceled`. T-B.8 adds `animations.withdrawConsent`, which takes the consent back. The names of the other fields are fixed together with the spec: they are at the top of `helpers/motion.ts`.

## What counts as an attempt

An attempt is a request for a loop, with any style, that none of the reasons below refuses. Whatever comes out of it, it stays an attempt: refused by the safety check, check not reachable, failed, canceled or finished. "Slow zoom" and "Parallax" are not checked, but they count, too (Q1). "Try again" is a new attempt; a retry that the app makes by itself is not.

A request that is refused earlier is not an attempt. These reasons come before the safety check, also when many requests come at the same moment. If several are true, the user is told the first one in this order:

1. no session
2. wrong input
3. all of Motion is switched off: a global budget of zero (Q1)
4. a fal style while the fal styles are switched off (Q11)
5. a fal style without the consent (Q10)
6. a loop that is already being made or waits to be shared (Q4)
7. no loops left today
8. too many attempts
9. a fal style when the global budget is used up (Q1); this is last, because the price of the loop is set aside here

Numbers 4, 5 and 9 never stop "Slow zoom" and "Parallax"; the others do. Sharing a photo and asking for a suggested prompt (AB.30) are not attempts either.

A user has 10 attempts in 10 minutes (Q1). This is a second limit next to the loops per day: it stops a user who sends requests that never count for the day (Q2).

## The fake provider

Every scenario runs with a fake animation provider and a fake safety check, on a machine without any provider key and without a connection to a provider. No scenario makes a paid call or depends on which model at fal is used. The consent and the switch for the fal styles work with the fakes exactly as with the real provider. The fakes return a real, tiny moving clip, so the rest of the way (files, preview, feed, GIF) is the real one.

The fakes do what a word in the prompt tells them, so that a browser test can cause each case:

| Word in the prompt | What the fake does |
|---|---|
| none, or any style | The loop is ready within a few seconds |
| `test:slow` | It takes about 10 seconds |
| `test:fail` | The provider fails for good, every time |
| `test:fail-once` | The provider fails for good on the user's first request with this prompt, and works on the next one |
| `test:hiccup` | The provider has a short fault that goes away when it is asked again |
| `test:hang` | The provider never answers; the time limit of the test run is short, but longer than `test:slow` needs |
| `test:refuse` | The safety check refuses the request |
| `test:check-down` | The safety check cannot be reached |

One fixed test photo is refused by the fake safety check with every fal style. "Slow zoom" and "Parallax" are not checked, so they animate it. With a real provider these words are ordinary text and have no effect.

The fakes are quicker than the real provider: a loop with a fal style really takes about a minute (33 to 61 seconds in T-B.1). The time limit after which a loop fails (AB.9) is a setting, and outside the test run it must leave room for that.

The limits: the test run has 3 loops per user per day, 10 attempts in 10 minutes, and a global budget that the other tests cannot reach. The scenarios about the global budget (AB.17, AB.18) run against a second copy of the app with its own database and a small budget or a budget of zero, because the fake reports a made-up price for each loop with a fal style. "Slow zoom" and "Parallax" cost nothing, so the loops that use up the budget there have a fal style. The scenarios about the switch for the fal styles (AB.35, AB.36) use a second copy in the same way.

Test data: each scenario uses its own fresh accounts and its own posts with unique captions, so scenarios do not depend on each other or on order. A user who looks for a post of somebody else in the feed follows that user first (Epic 12).

Scenarios AB.16, AB.28 and AB.31 are developer checks: a browser cannot make a day pass on the server or look into a log. Every other scenario gets a Playwright test.

---

## Making a loop

### AB.1 A user animates a photo with a style and shares it
Tickets: T-B.7

- Given Ada has chosen a photo in the "Create new post" dialog and written a caption
- When she clicks "Animate"
- Then she sees the five styles, and how many loops she has left today
- When she chooses "Slow zoom" and clicks "Create loop"
- Then the dialog says that the loop is being made, and nothing can be shared yet
- And when it is ready, without a page reload, she sees a moving preview, labelled "AI-generated", and her caption is still there
- And no post of hers is in the feed yet
- When she clicks "Share"
- Then the dialog closes, and without a page reload her post is at the top of the feed as an animated post, with her caption
- And it is the same after a reload
- When she opens the dialog again
- Then it is empty

### AB.2 A user writes their own prompt
Tickets: T-B.7

- Given Ada is in the Motion step
- Then there is no "Prompt" field while one of the other styles is chosen
- When she chooses "Custom prompt"
- Then the field "Prompt" appears, and it says how long a prompt may be
- When the prompt is empty or has only spaces
- Then "Create loop" is disabled, or clicking it shows an error at the field and nothing is started
- When she writes more than 200 characters (Q6)
- Then she is told that the prompt is too long, or the field takes no more, and no longer prompt is ever sent
- When she writes "The leaves move in the wind" and clicks "Create loop"
- Then she gets a preview that she can share, as in AB.1
- And after she has shared it, Alan, who follows her, finds the prompt nowhere on the post (Q6)

### AB.3 Motion is a choice, not a duty
Tickets: T-B.7

- Given Ada has chosen a photo and written a caption
- When she clicks "Share" without opening the Motion step
- Then she has an ordinary post with a photo: no "AI-generated", no "Play loop" and no "Download GIF"
- When she starts another post, opens the Motion step and clicks "Use photo without motion"
- Then she is back at her photo and caption and can share them as an ordinary post
- And the number of loops she has left today has not changed

### AB.4 The user sees that the app is working, and can cancel
Tickets: T-B.7

- Given Ada has clicked "Create loop" with the prompt `test:slow`
- Then at once the dialog shows progress, and assistive technology announces that the loop is being made
- And she reads that it can take about a minute
- And "Create loop" cannot be clicked a second time
- When the provider has started and she clicks "Cancel"
- Then without a page reload she is back at the Motion step with her photo, style, prompt and caption, and can start again
- And the canceled loop counts for today's limit (Q2)
- And it does not appear later, neither in the dialog nor in the feed

### AB.5 Closing the dialog or the page does not lose the loop
Tickets: T-B.7

- Given Ada has clicked "Create loop" with the prompt `test:slow`
- When she closes the dialog
- Then she can use the rest of the app, and nothing is posted (Q4)
- When she reloads the page and opens the "Create new post" dialog before the loop is ready
- Then it shows the progress of the same loop (Q4)
- When it is ready
- Then she sees the preview, and reads that the loop is kept for 24 hours and until when, in her own time zone (Q4)
- And she can write a caption and share it
- And she has used one loop of today's limit, not two

### AB.6 A user discards a loop
Tickets: T-B.7

- Given Ada has a preview of a finished loop
- When she clicks "Discard"
- Then a question asks her to confirm, because the loop cannot be brought back
- When she says no
- Then the preview is still there
- When she clicks "Discard" again and says yes
- Then she is back at the Motion step with her photo and caption
- And after a reload the dialog does not offer the loop any more
- And she has no post, and the discarded loop still counts for today's limit (Q2)

### AB.31 A loop that is not shared is deleted after 24 hours
Tickets: T-B.7

- Given a developer with a local stack, Ada with a loop that has been ready for 23 hours and 59 minutes and is not shared, and Grace with a loop that she shared two days ago
- When the scheduled cleanup runs
- Then Ada's loop is still there: the dialog shows it, and its files load
- When 24 hours have passed since the loop was ready, even before the cleanup runs
- Then the dialog does not offer the loop any more, and it cannot be shared
- And when Ada still has the preview open and clicks "Share", she reads that the loop is no longer kept, her caption is still there, and she has no post
- And she can start a new loop
- When the cleanup runs
- Then the video, the GIF and the still picture of the loop are gone from the storage, and their addresses answer 404
- And the record of what the loop cost is still there, so the limits and the budget of that day do not change
- And Grace's post still plays, and its GIF can be downloaded
- And the photo that Ada uploaded is not deleted while a loop that is being made or waits needs it, or while a post, a story or a profile picture uses it
- When the cleanup runs again
- Then nothing changes and no error is logged
- (The backend tests show it with a fake clock. The files of a discarded loop (AB.6) are deleted in the same way, without waiting for 24 hours.)

### AB.32 An ordinary photo can be shared while a loop is being made or waits
Tickets: T-B.7

- Given Ada has clicked "Create loop" with the prompt `test:slow`, and has closed the dialog
- When she opens the dialog again and clicks "New photo"
- Then she sees the usual empty form, and reads that a loop is being made
- When she chooses another photo, writes a caption and clicks "Share"
- Then the feed has an ordinary post with this photo and this caption, and the loop is not canceled
- When she chooses one more photo in the same way and clicks "Animate"
- Then she reads that she can have one loop at a time (Q4), and "Create loop" is disabled
- When she clicks "Show loop"
- Then she sees the loop with its own photo, or its preview if it is ready by now
- When the loop is ready and waits, and she shares another ordinary photo through "New photo"
- Then the loop still waits, also after a reload, with the same time until which it is kept
- When she shares the loop
- Then the feed has her two ordinary posts and the animated one, each with its own caption
- And she has used one loop of today's limit

## Consent before a photo leaves the app

### AB.33 The first loop with a fal style needs the user's consent
Tickets: T-B.7

- Given Ada has never agreed, and has chosen a photo and written a caption
- When she makes a loop with "Slow zoom"
- Then nobody asks for her consent, and she gets a preview, which she shares (Q10)
- When she starts another post, writes a caption, chooses "Custom prompt", writes a prompt and clicks "Create loop"
- Then a dialog says, before anything is sent, that her photo goes to fal and Google, and names every company that gets it
- And it asks her to confirm that she is 18 or older, and to agree; the checkbox "I am 18 or older" is not ticked for her
- When she clicks "Not now", or closes the dialog with Escape
- Then she is back at the Motion step with her photo, style, prompt and caption; no loop was started, and she has as many loops left as before
- And she can still make a loop with "Slow zoom" or "Parallax", or share the photo without motion
- When she clicks "Create loop" again
- Then the dialog is there again
- When she has not ticked "I am 18 or older"
- Then "Agree" is disabled, or clicking it shows an error at the checkbox and nothing is started
- When she ticks it and clicks "Agree", and the server answers with an error
- Then an error message is announced (an alert), no loop was started, and she can try again
- When the server works again and she agrees
- Then the loop is made without another click on "Create loop", and she can share it
- When she makes a loop with another fal style, also after a reload or after signing out and in again
- Then she is not asked again, as long as the companies are the same (Q10)
- And Alan, who has not agreed, is asked before his own first loop with a fal style, also in the same browser

### AB.34 The API refuses a fal style without consent
Tickets: T-B.6

- Given Ada has never agreed, and a developer sends requests with her session
- When the developer creates a loop with each of the fal styles
- Then each request is refused with a client error (4xx, but not 401) and a JSON error that says that the consent is missing
- And neither the photo nor the prompt was handed over to the safety check or to the provider, and nothing counts for her limit, her attempts or the global budget
- When the developer creates a loop with "Slow zoom" or "Parallax"
- Then it is made
- When the developer sends the consent without the confirmation that she is 18 or older
- Then it is refused with a client error, and a fal style is still refused
- When the developer sends the consent without a session cookie
- Then the response status is 401 with a JSON error
- When Alan sends a consent and adds Ada's user id to the request
- Then the request is refused with a client error, or the consent is his own; Ada still has none
- When Ada agrees
- Then a loop with a fal style is made, and the date of her consent is stored together with the version of the text that she agreed to
- And later loops change neither the date nor the version
- When the companies that get the photo change, and with them the text and its version
- Then her next request for a fal style is refused as if she had never agreed, and nothing is handed over; "Slow zoom" and "Parallax" are still made
- And a consent to the old version, from a dialog that was open before the change, is refused
- When she agrees to the new text
- Then a loop with a fal style is made, and the new version is stored with its own date
- (The backend tests show the stored date and version, the change of the companies, and what was handed over.)

### AB.37 The consent names OpenAI and the rights to the photo
Tickets: T-B.8

- Given Ada has never agreed to the text of T-B.8
- When she clicks "Create loop" with a fal style
- Then the dialog names fal, Google and OpenAI, and says that OpenAI checks the photo and the prompt (Q10, Q13)
- And it has the line "I have the right to use the photos I animate, and the people in them agree."
- And its only checkbox is "I am 18 or older", which is not ticked for her
- And an automated accessibility scan (axe) of the dialog reports no violations of impact "serious" or "critical", in the light and in the dark theme, and on mobile it fits the screen
- When she ticks it and clicks "Agree"
- Then the loop is made, and she can share it
- When a developer sends a consent to the text of T-B.7, which did not name OpenAI
- Then it is refused with a client error, and a fal style is still refused
- When Alan, who agreed to the text of T-B.7, asks for a loop with a fal style
- Then he is asked again, and nothing is handed over to OpenAI, fal or Google before he agrees
- (The backend tests show the last step.)

### AB.38 A user takes the consent back
Tickets: T-B.8

- Given Ada has agreed, has shared a loop with a fal style, and another one is being made
- When Alan opens her profile page
- Then he sees no part "Motion" there
- When she opens the part "Motion" in the settings of her own profile and clicks "Take back consent"
- Then a question asks her to confirm, and says honestly that photos that were already sent cannot be called back (Q14)
- When she says no
- Then nothing has changed
- When she says yes, and the server answers with an error
- Then an error message is announced (an alert), and she still has her consent
- When the server works again and she says yes
- Then "Take back consent" is gone, also after a reload
- And the loop that she shared still plays in the feed, and the one that was being made gets ready, and she can share it (Q14)
- When she clicks "Create loop" with a fal style
- Then the consent dialog is there again, and "I am 18 or older" is not ticked
- When she agrees again
- Then the loop is made
- And the part "Motion" and the question pass the same accessibility scan as in AB.37, and fit the screen on mobile

### AB.39 The API takes the consent back only for its own user
Tickets: T-B.8

- Given Ada and Alan have agreed, and a developer sends requests with their sessions
- When the developer takes a consent back without a session cookie
- Then the response status is 401 with a JSON error
- When Alan takes a consent back and adds Ada's user id to the request
- Then the request is refused with a client error, or it is his own consent that is gone; Ada can still start a loop with a fal style
- When Ada takes hers back while this loop is being made
- Then the loop ends as `succeeded`, and she can share it
- And a new request for each of the fal styles is refused as in AB.34, and nothing is handed over; "Slow zoom" is still made
- When she takes it back once more
- Then there is no server error (5xx), and nothing changes
- When she agrees again
- Then a loop with a fal style is made

## When it does not work

### AB.7 A failed loop says so and can be tried again
Tickets: T-B.7

- Given Ada has written a caption and clicked "Create loop" with the prompt `test:fail-once`
- Then an error message is announced (an alert): the loop could not be made, and it did not count for today's limit (Q2)
- And the message has no technical details: no name of a provider, no error code, no stack trace
- And her photo, style, prompt and caption are still there
- When she moves the focus to "Try again" and presses Enter
- Then a new loop is made from the same photo and prompt, and she can share it
- And she has used exactly one loop of today's limit

### AB.8 After a failure the photo can still be shared
Tickets: T-B.7

- Given Ada has clicked "Create loop" with the prompt `test:fail`, and has read the error message
- When she clicks "Try again"
- Then she reads the error message again, and still has all her loops left for today (Q2)
- When she clicks "Use photo without motion" and "Share"
- Then the feed has her post as an ordinary photo

### AB.9 Short faults of the provider are not the user's problem
Tickets: T-B.6

- When Ada creates a loop with the prompt `test:hiccup`
- Then it ends as `succeeded` without a second request from her, and it counts once for her limit
- When she has shared it and creates one with the prompt `test:hang`
- Then it does not stay `processing` for ever: after the time limit it is `failed`, and does not count for her limit (Q2)
- And after that she can create the next loop as usual

### AB.10 A lost connection does not lose the loop
Tickets: T-B.7

- Given Ada is waiting for a loop with the prompt `test:slow`
- When the connection breaks for a few seconds and comes back
- Then without a page reload she gets the preview of the same loop
- And it counts once for today's limit
- When she clicks "Share" and the server answers with an error
- Then an error message is announced (an alert), the dialog stays open with the preview and the caption, and she has no post
- When the server works again and she clicks "Share"
- Then she has exactly one post with that loop

### AB.11 A double click never makes or posts two
Tickets: T-B.7

- Given Ada is in the Motion step, on a slow connection
- When she double-clicks "Create loop"
- Then one loop is made, and it counts once for today's limit
- When she double-clicks "Share" on the preview
- Then she has exactly one post, also after a reload

### AB.35 When fal is down, "Slow zoom" and "Parallax" still work
Tickets: T-B.7

- Given Grace has a finished loop with a fal style that she has not shared, Bob has the Motion step open with "Custom prompt" and a prompt, and then a person switches the fal styles off with a setting (Q11)
- When Ada, who has never agreed, opens the Motion step
- Then she still sees all five styles; "Subtle motion", "Water and sky" and "Custom prompt" are marked as not available and cannot be chosen, also with the keyboard, and a screen reader says so
- And she reads that they do not work at the moment, and that this is not because of her own limit; the text has no technical details
- When she chooses "Slow zoom" and clicks "Create loop"
- Then she gets a preview and can share it, as in AB.1, and is not asked for her consent
- When she does the same with another photo and "Parallax"
- Then she gets a preview and can share it, too, and is not asked for her consent
- When Bob clicks "Create loop"
- Then he reads that this style is not available at the moment; no loop was started, and nothing counts for his limit
- And he does not get a loop with another style instead (Q11)
- And his photo, prompt and caption are still there, and he can choose "Slow zoom" or "Parallax", or share the photo without motion
- And Grace can still share her loop, and it plays in the feed
- When the fal styles are switched on again and Ada reloads the page
- Then she can choose all five styles

### AB.36 The API refuses the fal styles while they are switched off
Tickets: T-B.6

- Given an app whose fal styles are switched off with a setting, whose global budget is not used up, and Ada, who has agreed before
- When a developer with her session creates a loop with each of the fal styles
- Then each request is refused with a JSON error that says that the style is not available at the moment, and the response status is not 500
- And nothing was handed over to the safety check or to the provider, and nothing counts for her limit, her attempts or the global budget
- When the developer creates a loop with "Slow zoom" and, after it was shared, one with "Parallax"
- Then both end as `succeeded`
- (This is not the budget of zero in AB.18, which stops every loop, "Slow zoom" and "Parallax" included.)

## Who may do what

### AB.12 Loops need a session, and belong to one user
Tickets: T-B.7

- Given Grace has a finished loop that she has not shared, and a developer has no session cookie
- When the developer creates, reads, lists or cancels loops
- Then each response status is 401 with a JSON error
- When Alan, who is signed in, reads or cancels Grace's loop, or shares it as a post of his own
- Then each request is refused with a client error (4xx, but not 401), and the answer to reading it is the same as for a loop that does not exist
- And his own list of loops is empty, and her loop is unchanged
- When Alan creates a loop and adds Grace's user id to the request
- Then the request is refused with a client error, or the loop is his own and counts for his limit
- When Alan's session ends while his dialog is waiting for a loop
- Then he ends on `/login`

### AB.13 A loop needs a photo that the user uploaded
Tickets: T-B.6

- Given Grace uploaded a photo, and Alan is signed in
- When Alan creates a loop from the stored name of Grace's photo, from a name that no upload has, or from an address on another website
- Then each request is refused with a client error (4xx, but not 401)
- When he sends a style that does not exist, no style and no prompt, or a prompt that is longer than allowed
- Then the response status is 400 with a JSON error
- And no loop was started, and nothing counts for his limit

## Limits and cost

### AB.14 A user has a limited number of loops per day
Tickets: T-B.7

- Given Ada opens the Motion step for the first time today
- Then she reads how many loops she has left (Q1)
- When she makes loops, one after the other, and shares or discards each, until none is left
- Then the number goes down by one each time
- And after the last one she reads that she has reached today's limit and when she can make loops again (Q3), and "Create loop" is disabled
- And it is the same after a reload
- When she shares a photo without motion
- Then it works as always
- And Alan still has all his loops: the limit is per user

### AB.15 The limit per user cannot be tricked
Tickets: T-B.6

- Given Ada has all her loops left today
- When she sends ten requests for different loops, each with `test:slow` in the prompt, at the same moment
- Then exactly one of them starts, because a user has one loop at a time (Q4); the others are refused with a client error (4xx) and a JSON error that says why, and no answer is a server error (5xx)
- And only the one that started is an attempt, so the nine others do not use up her 10 attempts
- When that loop is ready but not shared, and she sends one more request
- Then it is refused in the same way
- When she has shared or discarded her loops, has one loop left today and sends ten requests at once again
- Then again exactly one starts
- When she has shared that loop and sends one more request
- Then the response status is 429 with a JSON error that says that today's limit is reached
- And the loops she has shared can still be read

### AB.16 The limits start again the next day
Tickets: T-B.6

- Given a developer with a local stack, a user who has reached the limit, and a global budget that is used up
- When the clock of the backend is one minute before midnight UTC (Q3)
- Then the user can start no loop, also not with "Slow zoom" or "Parallax", and the global budget is still used up
- When it passes midnight
- Then the user has all loops again, and the global budget is whole again
- (The backend tests show it with a fake clock.)

### AB.17 When the global budget is used up, "Slow zoom" and "Parallax" still work
Tickets: T-B.7

- Given an app whose daily budget is enough for two loops with a fal style; Bob has the Motion step open with "Custom prompt" and a prompt; and since then Grace and Alan have made one loop with a fal style each
- When Ada, who has made none today, opens the Motion step
- Then "Subtle motion", "Water and sky" and "Custom prompt" are marked as not available and cannot be chosen, also with the keyboard, and a screen reader says so
- And she reads that the app has reached its limit for these styles today, that this is not because of her own limit, and when they work again (Q3); she reads no amount of money
- When she chooses "Slow zoom" and clicks "Create loop"
- Then she gets a preview and can share it, as in AB.1 (Q1)
- And it counts for her own limit: she has one loop less left today
- When she does the same with another photo and "Parallax"
- Then she gets a preview and can share it, too, and has again one loop less left today
- When she shares another photo without motion
- Then it works as always
- When Bob clicks "Create loop"
- Then he reads the same message as Ada; no loop was started, and nothing counts for his limit
- And his photo, prompt and caption are still there, and he can choose "Slow zoom" or "Parallax"
- And the loop that Alan made before can still be shared, plays in the feed and can be downloaded
- When the app runs with a budget of zero, and Ada opens the Motion step
- Then she reads that Motion is not available at the moment, "Create loop" is disabled for every style, also for "Slow zoom" and "Parallax", and she can still share her photo without motion

### AB.18 The global budget holds when many ask at once
Tickets: T-B.6

- Given an app whose daily budget is enough for two loops with a fal style, and five users who have made none
- When all five ask for a loop with a fal style at the same moment
- Then exactly two loops are made, and the other three requests are refused with a client error (4xx) that says that the app's limit for today is reached
- And the refused requests do not count for the limits of those users
- When one of the three refused users asks for a loop with "Slow zoom"
- Then it ends as `succeeded`, counts as one of the 3 loops of this user, and does not change the global budget
- When the same user has shared it and asks for a loop with "Parallax"
- Then it ends as `succeeded`, counts as one of the 3 loops, too, and does not change the global budget
- When the same user has shared that one and asks for a fal style again
- Then it is still refused in the same way
- When the app runs with a budget of zero
- Then no loop starts at all, also not with "Slow zoom" or "Parallax": this is the switch that turns all of Motion off
- And each request is refused with a JSON error that says that Motion is not available at the moment, and the response status is not 500
- (The price of a loop is set aside when it starts, not added when it is ready. A loop that failed but was paid for counts for the budget, although it does not count for the user (Q2). While the bill is not known, the highest price stays set aside; when a result is lost, that is for good.)

## Watching and downloading

### AB.19 The feed plays loops by itself, without sound
Tickets: T-B.7

- Given Grace has shared photos and, as the newest post, a loop, and Alan follows her
- When he opens `/` and the loop is in view
- Then it plays by itself, without sound, in its place in the feed and not in full screen, also on mobile
- And it starts again at its end without a click, for as long as he watches
- And it has the label "AI-generated", her name, the caption, and likes, comments and "Save" like every post
- When he scrolls until it is out of view
- Then it stops playing, and it plays again when he scrolls back (Q7)
- When he clicks "Pause loop"
- Then the picture stands still, the button is "Play loop", and it stays paused when he scrolls away and back (Q7)

### AB.20 The loop plays in the post dialog, and stands still in the grid
Tickets: T-B.7

- Given Grace has one loop and one photo, and Alan is on her profile page
- Then the grid shows both as still pictures, and he can tell which one is a loop, also with a screen reader (Q7)
- When he opens the loop
- Then it plays in the dialog, without sound, with the label "AI-generated", "Pause loop" and "Download GIF"
- When he saves the post and opens it from "Saved" on his own profile
- Then it plays there in the same way

### AB.21 A loop that cannot play is still a picture
Tickets: T-B.7

- Given Grace has shared a loop, and Alan follows her
- When he opens `/` on a connection on which the video does not load
- Then he sees the still picture of the loop with the caption, no broken picture and no empty box, and the other posts work
- When his browser does not allow videos to start by themselves
- Then he sees the still picture and "Play loop", and clicking it plays the loop
- And when the video loads late, the page does not jump: the post keeps its height

### AB.22 Reduced motion: nothing moves unless the user asks
Tickets: T-B.7

- Given Grace has shared two loops, and Alan, who follows her, has "reduce motion" switched on in his system
- When he opens `/`
- Then he sees the still pictures of the loops, each with the button "Play loop", and nothing moves, also after he scrolls away and back
- When he moves the focus to "Play loop" on one of them and presses Enter
- Then this loop plays, its button is "Pause loop", and the other one stands still
- When he presses Enter again
- Then the picture stands still
- And it is the same in the post dialog, and in the preview when he makes a loop himself
- And the progress of a loop in the making is shown without a moving animation, and he can still read that the app is working
- When he switches "reduce motion" on only while loops are already playing
- Then they stop without a page reload

### AB.23 The GIF can be downloaded
Tickets: T-B.7

- Given Grace has shared a loop, and Alan follows her
- When he clicks "Download GIF" in the feed (Q5)
- Then his browser saves a file whose name ends in `.gif` and says that it is AI-generated (Q5), and he stays on the page
- And the file is a real GIF with more than one picture, repeats for ever, is at most 480 pixels wide and smaller than 8 MB
- And every picture of the GIF has the same small mark "AI" in a corner (Q5), which can be read on a light and on a dark photo and does not cover the middle of the picture
- And the video and the still picture in the feed have no such mark: there the label "AI-generated" stands on the post, not in the picture (Q5)
- When he does the same in the post dialog with the keyboard
- Then he gets the same file
- When the file cannot be loaded
- Then an error message is announced (an alert), no broken file is saved, and he can try again
- And an ordinary photo has no "Download GIF"

### AB.24 The files are small, silent and carry no private data
Tickets: T-B.7

- Given Ada makes a loop from a JPEG photo whose EXIF data holds a GPS position, with a prompt of her own, and shares it
- Then the video that the page plays is an MP4 of 2 to 4 seconds, smaller than 2 MB, and has no sound track
- And neither the video, nor the still picture, nor the GIF holds the GPS position, her prompt or her email address
- When three other users make loops from a tall, a wide and a very small photo
- Then each video has the shape (width to height) of its photo and is not stretched, and the limits of size and length hold

### AB.25 Motion works with the keyboard, a screen reader and a small screen
Tickets: T-B.7

- Given Ada has chosen a photo in the dialog
- When she uses only the keyboard to open the Motion step, choose a style with the arrow keys and start the loop
- Then the start and the end are each announced once, not every few seconds
- And when the loop is ready the focus is still inside the dialog, and she can share the loop with the keyboard
- And an automated accessibility scan (axe) reports no violations of impact "serious" or "critical" on the Motion step, the consent dialog, the progress, the preview, the error message, and the feed with a loop, in the light and in the dark theme
- And on mobile each of these fits the screen, and the page does not scroll sideways

## Safety

### AB.26 A photo or prompt that is not allowed is refused before anything is paid
Tickets: T-B.8

- Given Ada is in the Motion step
- When she clicks "Create loop" with the prompt `test:refuse`
- Then a message is announced (an alert) that says that the prompt breaks the rules, not that something is broken, and that she can change it
- And there is no "Try again" for the same prompt, her text is still in the field, and she has as many loops left as before (Q2)
- When she changes the prompt and clicks "Create loop"
- Then she gets a loop as usual, and shares it
- When she uses the photo that the fake check refuses, with "Water and sky"
- Then the message says that it is the photo that cannot be animated, and she has as many loops left as before
- When she chooses "Slow zoom" for the same photo
- Then she gets a loop and can share it: this style is not checked, because the photo stays with us (Q13)
- When she uses another photo with the prompt `test:check-down`
- Then no loop is made, she reads that it does not work at the moment and that she can try again, and it does not count for her limit (Q8)
- And whenever the check refuses or is down, the provider is never asked and the global budget does not change
- And while the check is down, "Slow zoom" and "Parallax" are still made

### AB.27 Too many attempts are slowed down
Tickets: T-B.8

- Given Ada has made 10 attempts within 10 minutes, one after the other: two finished loops with "Slow zoom", one request while the check was down and seven that it refused; she has one loop left today
- When she sends one more, with a prompt that is allowed
- Then it is refused with status 429 and a message that asks her to wait and says for how long, not that today's limit is reached
- And it is the same for "Slow zoom": the limit is for every style (Q1)
- And neither was handed over to the safety check; they are not attempts themselves and do not make the wait longer
- And in the dialog her photo, prompt and caption are still there, and she can still share the photo without motion
- And Alan is not affected
- When 10 minutes have passed since her first attempt
- Then she can create a loop
- (The backend tests show the last step with a fake clock.)

### AB.28 Every check and every price is on record
Tickets: T-B.8

- Given a developer with a local stack, and a user with a finished, a failed and a refused loop with a fal style, one for which the check was down, and a finished one with "Slow zoom"
- When the developer looks at the records of these loops
- Then each has its status and its times, the result of the safety check, and what it cost: the bill or, while no bill is known, the highest price that was set aside, and which of the two it is (nothing for the refused one, the one without a check and "Slow zoom")
- And the result of the check says which of these it was: allowed, refused, not reachable, or not checked because the style is made on our own machine
- And the sum of today's prices is what the global budget counts
- And the logs contain no key, no session cookie, no email address, no prompt and no photo

### AB.29 A user reports a loop
Tickets: T-B.8

- Given Grace has shared a loop and a photo, and Alan follows her
- When he clicks "Report" on the loop
- Then a dialog asks for a reason and lets him cancel
- When he chooses a reason and sends it, and the server answers with an error
- Then an error message is announced, and nothing says that the report was received
- When the server works again and he sends it
- Then he reads that the report was received, and the post is still there (Q9)
- When he reports the same loop again
- Then he reads that he has already reported it, and there is still one report (Q9)
- And Grace is not told who reported it, and sees no "Report" on her own post
- And her photo has no "Report" (Q9)
- When a developer without a session cookie sends a report
- Then the response status is 401 with a JSON error

## The prompt helper (optional)

### AB.30 The app suggests a prompt
Tickets: T-B.9

- Given Ada is in the Motion step with "Custom prompt" (with a fake helper, without a paid call)
- When she clicks "Suggest a prompt"
- Then the field has a short suggestion that she can change, and nothing is started before she clicks "Create loop"
- And the suggestion does not count for her loops of today and is not an attempt
- When she has written her own text and asks for a suggestion
- Then her text is not lost: she is asked first, or can bring it back
- When the helper does not work
- Then an error message is announced (an alert), her text is unchanged, and she can create the loop
- (T-B.9 is optional. If it is not built, this scenario is dropped.)

---

## Product decisions

Q1 to Q9 were decided by the human in the review of this file, 2026-12-28. After T-B.1, on 2026-12-29, the human lowered the global budget in Q1, let "Slow zoom" go on without it, and decided Q10 and Q11. On the same day, after a comparison of free test clips, the human decided Q12 and that "Parallax" is treated exactly like "Slow zoom". On 2026-12-31, before T-B.8, the human decided Q13 to Q15 and changed Q1 (what counts as an attempt), Q8 and Q10 to match.

| | Question | Decision | Why | Scenarios |
|---|---|---|---|---|
| Q1 | How many loops per user per day, what global budget per day, and how many attempts in a short time? | 3 loops, $1, and 10 attempts in 10 minutes. All three are settings. The attempts count for every style, also the free ones. When the budget is used up, only the fal styles stop: "Slow zoom" and "Parallax" go on, and count for the user's 3 loops. A budget of zero is the switch that turns all of Motion off, "Slow zoom" and "Parallax" included | A loop with Omni was billed at about $0.26 in T-B.1, so $1 is about 3 loops a day and at most about $30 a month. One user who makes all 3 loops uses up the fal styles of that day for everybody; that is acceptable for a portfolio. "Slow zoom" and "Parallax" cost nothing, so there is no reason to stop them | AB.14, AB.15, AB.17, AB.18, AB.27 |
| Q2 | What counts for the user's daily limit? | A finished loop counts, whatever its style, also when it is discarded or deleted after 24 hours. A failed or refused one does not. A canceled one counts once the provider has started. The global budget counts everything that was paid for, and the highest price of a loop while its bill is not known. Attempts are counted separately, see "What counts as an attempt" | The user should not pay for our faults, but "make and discard" must not be a way around the limit | AB.4, AB.6–AB.9, AB.18, AB.26 |
| Q3 | When does a day start? | At midnight UTC, for both limits; the page shows the time in the user's own time zone | One rule that is easy to explain and to test | AB.14, AB.16, AB.17 |
| Q4 | What happens to a loop when the user closes the dialog, and may a user have several at once? | It goes on, and the "Create new post" dialog shows it when it is opened again. One at a time, and a loop that waits to be shared counts as one. It is kept for 24 hours after it is ready, the user is told until when, and then it is deleted with its files. Meanwhile ordinary photos can be shared as always | The loop is already paid for, and one at a time keeps the dialog simple | AB.5, AB.15, AB.31, AB.32 |
| Q5 | Who may download the GIF, and is it marked as AI-made? | Every signed-in user who can see the post. The GIF has a small visible mark "AI", and its file name says "ai-generated". The video in the feed has no mark in the picture | The GIF leaves the app without the label of the post, so it carries its own. In the feed the label is enough | AB.23 |
| Q6 | How long may a prompt be, and can others read it? | 200 characters; only the author can read it | The roadmap says "short". A prompt can hold private things | AB.2 |
| Q7 | Do loops play only in view, can everybody pause them, and does the profile grid move? | Yes, yes, and no: the grid shows still pictures with a sign | Saves data and battery. A pause button is also what WCAG 2.2.2 asks for when something moves by itself for more than 5 seconds | AB.19, AB.20 |
| Q8 | What if the safety check itself is down? | No loop with a fal style is made until it works again. "Slow zoom" and "Parallax" are not checked, so they go on | Otherwise unchecked content reaches a paid provider and the feed | AB.26 |
| Q9 | What does a report do? | It is saved with a reason, once per user and post, only on animated posts, and hides nothing by itself. The human reads the reports in the database | The roadmap plans no admin role and no admin page | AB.29 |
| Q10 | What does a user agree to before a photo leaves the app? | Before the first loop with a fal style, a dialog names every company that gets the photo: always fal and Google, also when the model does not run at Google, and from T-B.8 on OpenAI, so everybody is asked again. The user confirms with a checkbox that they are 18 or older. The line "I have the right to use the photos I animate, and the people in them agree." belongs to "Agree" and has no checkbox of its own. Without it nothing is sent, and the API refuses, too. It is asked once per user, and the date is stored with the version of the text. If the companies change, the user is asked again before the next loop that sends a photo. "Slow zoom" and "Parallax" need no consent | fal wants users to be 18 or older, and Google has rules on age, too. A consent is only for the companies that the user has read about. fal forbids deepfakes that impersonate somebody without consent, and photos of other people are normal in a social app | AB.33, AB.34, AB.37 |
| Q11 | What happens when fal is down? | A person switches the fal styles off with a setting. They are shown as not available, the API refuses them, and "Slow zoom" and "Parallax" keep working. No style is replaced by another one | The other model runs at fal, too, so it does not help. A user who asked for moving water should not get a zoom | AB.35, AB.36 |
| Q12 | What is "Parallax", and who makes it? | The photo as a card that tilts in front of a large blurred copy of itself; the two move against each other. A thin light edge keeps the card visible on dark photos. It is made on our own machine | It looks clearly different from "Slow zoom", costs nothing, and nothing inside the photo bends. The other free try guessed the depth of the photo and bent cups and buildings | AB.17, AB.18, AB.33–AB.36 |
| Q13 | What is checked before a loop is made, and by whom? | The moderation API of OpenAI (`omni-moderation-latest`) checks the photo and the prompt before every loop with a fal style. "Slow zoom" and "Parallax" are not checked. Known gaps: in a photo it does not look for sexual content with minors, hate, harassment or illicit content; it knows these only in text. Photos suspected to show child abuse must not be sent to it | It is free, and OpenAI's documentation says that it keeps nothing and does not train on it. With the two free styles the photo stays with us, and ordinary posts are not checked either | AB.26, AB.28, AB.37 |
| Q14 | How does a user take the consent back? | In the part "Motion" in the settings of their own profile, with a confirmation. Afterwards the fal styles ask for the consent again. Loops that are being made, wait or are shared stay. The question says that photos already sent cannot be called back | A consent must be as easy to take back as to give. We cannot delete a photo at another company, so we say so | AB.38, AB.39 |
| Q15 | Who may use the app? | Only people who are 18 or older, in the whole app. Sign-up has a checkbox "I am 18 or older", not ticked, and the API refuses a sign-up without it (T-B.11, before real users). Accounts from before need no confirmation, because there are no real users yet | Google forbids apps that people under 18 are likely to use. This lowers the risk; nobody has confirmed that it is enough for Google | A1.18, A1.19, A3.16 |

Not decided here, because it is technical: the model at fal (ADR 0011), the queue, how the seam of the loop is hidden, and whether the page asks for the status or is told. Whether the seam is really invisible and the motion looks good is for human eyes: a fake clip cannot show it, so it belongs to the demo at the epic gate.

## Open points

A scenario that depends on one of these is added or changed on a `test/*` branch once it is decided.

- **T-B.9**: if the prompt helper sends the photo to another company, the same question comes up for "Suggest a prompt" (AB.30).

## Older scenarios

T-B.11 adds a checkbox to the sign-up: see the notes in `epic-1.md`, `epic-3.md` and `epic-4.md`. Otherwise no approved scenario of an older epic changes. Posts with a plain photo behave as before, so the scenarios of Epics 6, 7, 11 and 12 about creating, showing and saving posts keep their meaning. When the spec is written, its new button names have to be compared with the locators of the older specs.
