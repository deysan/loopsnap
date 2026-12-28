# Epic B — Motion: acceptance scenarios

Holdout set for Epic B (T-B.6 … T-B.9; the user sees nothing of T-B.1 … T-B.5 before that, and T-B.10 is infrastructure). Written from `docs/roadmap.md`, before any code of the epic; the course has no lessons about Motion. The agent that implements Epic B must not change this file; changes go through a `test/*` branch and the human's merge.

Scope: in the "Create new post" dialog a user turns the photo into a short loop: they choose a style or write a prompt, wait, look at the result, and share or discard it. The feed and the post dialog play the loop, and it can be downloaded as a GIF. Limits per user and for the whole app keep the cost under control, and photos and prompts are checked before anything is paid for. Out of scope: Motion in stories and profile pictures, animating a post that is already shared, sound, editing or trimming a loop, buying more loops, and tools for the person who reads the reports.

No Playwright spec yet: this file comes first, and `epic-b.spec.ts` follows on a `test/*` branch after the human has approved the scenarios. Until then nothing runs these scenarios in CI.

**Open questions.** The roadmap leaves some product decisions open. A line that depends on one of them ends with its number, like "(Q3)", and says what the recommended answer would mean. The questions and recommendations are at the end of this file. If the human answers differently, the marked lines change before the scenarios are approved.

Wording: as in Epics 5–12, the user acts in a browser on the web app at `http://localhost:3000`, with the backend, the worker and a migrated database running, and is signed in unless the scenario says otherwise. Quoted text is what the user sees or what assistive technology announces (the accessible name); letter case does not matter. "Mobile" is a 390 × 844 window, any other window is 1280 × 800. Messages are described by meaning, not by exact wording.

The Motion step: after a photo is chosen, the dialog has a button "Animate". It opens a step with a choice named "Style" ("Subtle motion", "Slow zoom", "Parallax", "Water and sky", "Custom prompt"), the number of loops the user has left today, and the buttons "Create loop" and "Use photo without motion". With "Custom prompt" there is also a text field "Prompt". While a loop is being made there is a button "Cancel"; when it is ready there are a preview, "Discard" and the usual "Caption" and "Share".

An animated post: a post whose photo is a loop. It has the label "AI-generated", the buttons "Pause loop" (while it plays) or "Play loop" (while it does not), "Download GIF" and, on somebody else's post, "Report".

The API scenarios are seen by a developer who sends plain HTTP requests through the web app. The routes are those of the roadmap: `animations.create`, `animations.get`, `animations.list` and `animations.cancel` under `/api/trpc/`. The status of a loop is `queued`, `processing`, `succeeded`, `failed` or `canceled`. The names of the other fields are fixed together with the spec.

## The fake provider

Every scenario runs with a fake animation provider and a fake safety check, on a machine without any provider key and without a connection to a provider. No scenario makes a paid call or depends on which provider T-B.1 chooses. The fakes return a real, tiny moving clip, so the rest of the way (files, preview, feed, GIF) is the real one.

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

One fixed test photo is refused by the fake safety check whatever the style is. With a real provider these words are ordinary text and have no effect.

The limits: the test run has a small limit per user and a global budget that the other tests cannot reach. The scenarios about the global budget (AB.17, AB.18) run against a second copy of the app with its own database and a small budget, because the fake reports a made-up price for each loop.

Test data: each scenario uses its own fresh accounts and its own posts with unique captions, so scenarios do not depend on each other or on order. A user who looks for a post of somebody else in the feed follows that user first (Epic 12).

Scenarios AB.16 and AB.28 are developer checks: a browser cannot make a day pass on the server or look into a log. Every other scenario gets a Playwright test.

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
- Then she sees the preview and can write a caption and share it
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
- When she creates one with the prompt `test:hang`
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
- When she makes loops, one after the other, until none is left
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
- Then exactly one of them starts, because a user has one loop in the making at a time (Q4); the others are refused with a client error (4xx) and a JSON error that says why, and no answer is a server error (5xx)
- When she has one loop left and does the same
- Then again exactly one starts
- When that loop is ready and she sends one more request
- Then the response status is 429 with a JSON error that says that today's limit is reached
- And her finished loops can still be read

### AB.16 The limits start again the next day
Tickets: T-B.6

- Given a developer with a local stack, a user who has reached the limit, and a global budget that is used up
- When the clock of the backend is one minute before midnight UTC (Q3)
- Then the user can start no loop, and the global budget is still used up
- When it passes midnight
- Then the user has all loops again, and the global budget is whole again
- (The backend tests show it with a fake clock.)

### AB.17 The global budget stops new loops for everybody
Tickets: T-B.7

- Given an app whose daily budget is enough for two loops; Bob has the Motion step open; and since then Grace and Alan have made one loop each
- When Ada, who has made none today, opens the Motion step
- Then she reads that no more loops can be made today, that this is not because of her own limit, and when it will work again (Q3)
- And "Create loop" is disabled, and she reads no amount of money
- When she shares her photo without motion
- Then it works as always
- When Bob clicks "Create loop"
- Then he reads the same message, his photo and caption are still there, and nothing counts for his limit
- And the loop that Alan made before can still be shared, plays in the feed and can be downloaded

### AB.18 The global budget holds when many ask at once
Tickets: T-B.6

- Given an app whose daily budget is enough for two loops, and five users who have made none
- When all five ask for a loop at the same moment
- Then exactly two loops are made, and the other three requests are refused with a client error (4xx) that says that the app's limit for today is reached
- And the refused requests do not count for the limits of those users
- When the app runs with a budget of zero
- Then no loop starts at all: this is the switch that turns Motion off
- (The price of a loop is set aside when it starts, not added when it is ready. A loop that failed but was paid for counts for the budget, although it does not count for the user (Q2).)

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
- When she makes loops from a tall, a wide and a very small photo
- Then each video has the shape (width to height) of its photo and is not stretched, and the limits of size and length hold

### AB.25 Motion works with the keyboard, a screen reader and a small screen
Tickets: T-B.7

- Given Ada has chosen a photo in the dialog
- When she uses only the keyboard to open the Motion step, choose a style with the arrow keys and start the loop
- Then the start and the end are each announced once, not every few seconds
- And when the loop is ready the focus is still inside the dialog, and she can share the loop with the keyboard
- And an automated accessibility scan (axe) reports no violations of impact "serious" or "critical" on the Motion step, the progress, the preview, the error message, and the feed with a loop, in the light and in the dark theme
- And on mobile each of these fits the screen, and the page does not scroll sideways

## Safety

### AB.26 A photo or prompt that is not allowed is refused before anything is paid
Tickets: T-B.8

- Given Ada is in the Motion step
- When she clicks "Create loop" with the prompt `test:refuse`
- Then a message is announced (an alert) that says that the prompt breaks the rules, not that something is broken, and that she can change it
- And there is no "Try again" for the same prompt, her text is still in the field, and she has as many loops left as before (Q2)
- When she changes the prompt and clicks "Create loop"
- Then she gets a loop as usual
- When she uses the photo that the fake check refuses, with a style
- Then the message says that it is the photo that cannot be animated
- When she uses another photo with the prompt `test:check-down`
- Then no loop is made, she reads that it does not work at the moment and that she can try again, and it does not count for her limit (Q8)
- And whenever the check refuses or is down, the provider is never asked and the global budget does not change

### AB.27 Too many attempts are slowed down
Tickets: T-B.8

- Given Ada sends request after request that the safety check refuses, which do not count for her daily limit
- When she has sent more than 10 within 10 minutes (Q1)
- Then further requests are refused with status 429 and a message that asks her to wait
- And Alan is not affected, and Ada can still share photos

### AB.28 Every check and every price is on record
Tickets: T-B.8

- Given a developer with a local stack, and a user with one finished, one failed and one refused loop
- When the developer looks at the records of these loops
- Then each has its status and its times, the result of the safety check, and what it cost (nothing for the refused one)
- And the sum of today's prices is what the global budget counts
- And the logs contain no key, no session cookie and no email address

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
- And the suggestion does not count for her loops of today
- When she has written her own text and asks for a suggestion
- Then her text is not lost: she is asked first, or can bring it back
- When the helper does not work
- Then an error message is announced (an alert), her text is unchanged, and she can create the loop
- (T-B.9 is optional. If it is not built, this scenario is dropped.)

---

## Open questions for the human

The scenarios above follow the recommendations.

| | Question | Recommendation | Why, and the alternative | Scenarios |
|---|---|---|---|---|
| Q1 | How many loops per user per day, what global budget per day, and how many attempts in a short time? | 3 loops, $2, and 10 attempts in 10 minutes. All three are settings | At the roadmap's price of about $0.07 per second, a 3-second loop costs about $0.21, so $2 is about 9 loops a day and at most about $60 a month. To be checked again with the real prices of T-B.1 | AB.14, AB.27 |
| Q2 | What counts for the user's limit? | A finished loop counts, also when discarded. A failed or refused one does not. A canceled one counts once the provider has started. The global budget counts everything that was paid for | The user should not pay for our faults, but "make and discard" must not be a way around the limit. Alternative: every attempt counts, which is simpler and stricter | AB.4, AB.6–AB.9, AB.18, AB.26 |
| Q3 | When does a day start? | At midnight UTC, for both limits; the page shows the time in the user's own time zone | One rule that is easy to explain and to test. Alternative: a rolling 24 hours, which is fairer but harder to explain | AB.14, AB.16, AB.17 |
| Q4 | What happens to a loop when the user closes the dialog, and may a user make several at once? | It goes on, and the "Create new post" dialog shows it when it is opened again. One at a time. A finished loop that is not shared is deleted after 24 hours | The loop is already paid for. Alternatives: closing cancels it (simple, but wastes money), or a separate page "My loops" with several at once (more to build) | AB.5, AB.15 |
| Q5 | Who may download the GIF, and is it marked as AI-made? | Every signed-in user who can see the post. The file name says "ai-generated"; there is no visible mark on the picture | The roadmap puts the button in the feed. Alternatives: only the author; or a small visible mark, which stays with the file when it is passed on but changes the user's picture | AB.23 |
| Q6 | How long may a prompt be, and can others read it? | 200 characters; only the author can read it | The roadmap says "short". A prompt can hold private things. Alternative: show it on the post, so that others learn from it | AB.2 |
| Q7 | Do loops play only in view, can everybody pause them, and does the profile grid move? | Yes, yes, and no: the grid shows still pictures with a sign | Saves data and battery. A pause button is also what WCAG 2.2.2 asks for when something moves by itself for more than 5 seconds. The roadmap names none of the three | AB.19, AB.20 |
| Q8 | What if the safety check itself is down? | No loop is made until it works again | Otherwise unchecked content reaches a paid provider and the feed. Alternative: let it through and check later | AB.26 |
| Q9 | What does a report do? | It is saved with a reason, once per user and post, only on animated posts, and hides nothing by itself. The human reads the reports in the database | The roadmap plans no admin role and no admin page. Alternatives: hide a post after a number of reports (can be abused), or a plain mail link (nothing to build, nothing on record) | AB.29 |

Not decided here, because it is technical or belongs to the spike: the provider, the queue, how the seam of the loop is hidden, and whether the page asks for the status or is told. Whether the seam is really invisible and the motion looks good is for human eyes: a fake clip cannot show it, so it belongs to the demo at the epic gate.

## Older scenarios

No approved scenario changes in this PR. Posts with a plain photo behave as before, so the scenarios of Epics 6, 7, 11 and 12 about creating, showing and saving posts keep their meaning. When the spec is written, its new button names have to be compared with the locators of the older specs.
