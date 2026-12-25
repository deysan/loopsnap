# Epic 10 — Stories: acceptance scenarios

Holdout set for Epic 10 (T-10.1, T-10.2, T-10.3, T-10.4). Written from the course (lessons 054–059) and `docs/roadmap.md`, before any code of the epic. The agent that implements Epic 10 must not change this file or `epic-10.spec.ts`; changes go through a `test/*` branch and the human's merge.

Amendment (after Epic 10 shipped, product decision of the human): the slideshow pauses only while the photo is held, no longer while the mouse rests on it, and the viewer closes after the last story instead of starting again. A10.16–A10.20 change and belong to T-10.4. A10.14 and A10.15 expect the same as before; their tests now hold the photo during the checks, so that the viewer cannot close too early.

Scope: a signed-in user adds photos to their story, and everybody can watch them for 24 hours. First (T-10.1) the stories API, then (T-10.2) the stories row with real data and the upload dialog, then (T-10.3) the viewer that plays the stories of one user as a slideshow. Deleting a story, marking stories as seen, going on to the next user's stories, text or video in stories, and links from a story to a profile (Epic 11) are out of scope. The row shows the stories of all users; only followed users come in Epic 12.

Wording: as in Epics 5–9, the user acts in a browser on the web app at `http://localhost:3000`, with the backend and a migrated database running, and is signed in unless the scenario says otherwise. Quoted text is what the user sees or what assistive technology announces (the accessible name); letter case does not matter. "Mobile" is a 390 × 844 window, any other window is 1280 × 800. The API scenarios (A10.1–A10.5) are seen by a developer who sends plain HTTP requests through the web app. The names are the course's, in the style of `comments.create`:

- `POST /api/trpc/stories.create` with a JSON body of `image` (the stored name that the upload endpoint answered with) adds a story;
- `GET /api/trpc/stories.getStories` lists the active stories in groups, one group per user, each with `userId`, `username`, `avatar` and `stories`; each story has `id`, `image`, `createdAt` and `expiresAt`.

The stories row: the list named "Stories" from Epic 5. Its first entry is "Your story" (Epic 7), with a button "Add to your story". When the user has active stories, the entry also has a button whose name contains "Your story" (for example "View your story"), which opens them. The entry of another user has a button whose name contains that user's name.

The viewer: a dialog whose name contains "story" or "stories" (for example "Grace's story"). It has the user's picture and name, the photo, one progress bar per story, and the buttons "Next", "Previous" and "Close" (they may say more, like "Next story"). It stands in the middle of a 1280 × 800 window and leaves the corners of the window free. A progress bar is announced as one, with a value: full for the stories before the current one, empty for those after it.

Amendment (Epic 12 acceptance PR): from T-12.1 the stories are only those of followed users and the user themselves. In A10.2, A10.3, A10.7, A10.9, A10.12 and A10.15–A10.20 the users who look for stories of somebody else follow that user first (in A10.3 and A10.7 both follow each other). What they expect does not change.

Amendment (T-12.4 acceptance PR): from T-12.4 the viewer goes on to the next user of the row, and closes only after the last story of the last user (A12.29–A12.35 in `epic-12.md`). In A10.16–A10.20 Grace is the only user in Alan's row who has stories, so the viewer still closes after her last one. What the scenarios of this file expect does not change.

Test data: each scenario uses its own fresh accounts and photos, so scenarios do not depend on each other, on order, or on stories that other tests add to the same database.

Scenario A10.6 is a developer check with no Playwright test: a browser cannot make 24 hours pass on the server. Every other scenario has a test in `epic-10.spec.ts`.

---

## The stories API

### A10.1 Stories need a session
Tickets: T-10.1

- Given Grace has a story and has uploaded one more photo, and a developer has no session cookie
- When the developer lists the stories, or adds a story with the photo
- Then each response status is 401 with a JSON error
- And Grace still has exactly one story

### A10.2 A story is saved for 24 hours
Tickets: T-10.1

- Given Grace is signed in and has no stories
- Then the list has no group for her
- When she uploads a photo and adds it as a story
- Then both she and Alan, another signed-in user, find a group with her id and name and exactly one story, with that photo
- And the story expires 24 hours after it was created
- And the list does not contain her email address

### A10.3 Stories are grouped by user
Tickets: T-10.1

- When Grace adds a story, and then Alan adds one
- Then each of them has exactly one group in the list, and Alan's comes before Grace's, because the user with the newest story comes first
- When Grace adds another story
- Then each of them still has exactly one group
- And Grace's group has her two stories in the order she added them, and Alan's has his one
- And now Grace's group comes before Alan's
- (The course names an order but never applies one. Inside a group, the slideshow tells the story from its beginning.)

### A10.4 A story needs a photo that the user uploaded
Tickets: T-10.1

- Given Grace uploaded a photo, and Alan is signed in
- When Alan adds a story with the stored name of Grace's photo
- Then the request is refused with a client error (4xx, but not 401: Alan is signed in)
- When he adds a story with a name that no upload has, or an address on another website
- Then the request is refused with a client error in the same way
- When he adds a story with an empty name, a name that is not a text, or none
- Then the response status is 400 with a JSON error
- And Alan has no stories
- (The course accepts any text. Posts and profile pictures already have this rule, see A7.5 and A7.16.)

### A10.5 A user cannot choose the owner or the lifetime of a story
Tickets: T-10.1

- Given Grace and Alan are signed in
- When Grace adds a story and puts Alan's user id and an expiry date in a year into the request
- Then the request is refused with a client error (4xx) and nothing is saved, or the story is Grace's own and expires after 24 hours
- And Alan has no stories

### A10.6 An expired story disappears, and its file is cleaned up
Tickets: T-10.1

- Given a developer with a local stack, and a user with five stories; the first and the second have photos of their own, the photo of the third is also the photo of one of the user's posts, the photo of the fourth is also the user's profile picture, and the fifth has the same photo as the second
- When the developer moves the expiry of every story except the second into the past, directly in the database
- Then at once, before any cleanup has run, the list has only the second story
- When the scheduled cleanup runs
- Then the four expired stories are gone from the database, and the second is still there
- And the file of the first story is gone from the uploads, and its address answers 404
- And the post's photo and the profile picture still load, and so does the photo of the second story, which the expired fifth story shared
- When the cleanup runs again
- Then nothing changes and no error is logged
- (The backend tests show the same with a fake clock, as the roadmap asks.)

## The stories row and the upload

### A10.7 The row shows the users who have stories
Tickets: T-10.2

- Given Grace has a profile picture and two stories, and Alan has none
- When Alan opens `/`
- Then the first entry of the row is "Your story", with an "Add to your story" button
- And Grace has exactly one entry, with her name and her profile picture
- When Grace opens `/`
- Then her own stories are under "Your story" only: no other entry has her name
- And Alan has no entry

### A10.8 Choosing a photo for a story shows a preview that can be removed
Tickets: T-10.2

- Given a signed-in user on `/`
- When they click "Add to your story"
- Then a dialog with that name opens, with a drop area that invites them to drag a photo and a "Select from computer" button; nothing can be shared yet ("Share to story" is missing or disabled)
- When they pick a plain text file
- Then no preview appears and still nothing can be shared
- When they pick a PNG photo
- Then the dialog shows a preview of it in place of the drop area, and "Share to story" is enabled
- When they use the remove button on the preview
- Then the drop area is back and nothing can be shared
- When they drag a JPEG photo onto the drop area
- Then the preview shows again
- When they click "Back"
- Then the drop area is back
- When they pick a photo, press Escape, and open the dialog again
- Then the dialog holds no chosen photo, and the user has no story

### A10.9 A shared story reaches the other users
Tickets: T-10.2

- Given Grace and Alan, and a third user, Bob
- When Grace chooses a photo in the dialog and clicks "Share to story"
- Then the dialog closes without a page reload, and she has one story with that photo
- When Alan shares a story after her, and Bob opens `/`
- Then Bob sees "Your story" first, and later in the row Alan before Grace
- When Grace shares a second story, and Bob reloads the page
- Then Bob sees Grace before Alan, and each of them once

### A10.10 A story that cannot be shared is not lost
Tickets: T-10.2

- Given a signed-in user with the dialog open
- When they pick a file named `photo.png` that is not really an image, and share it (or the dialog refuses the file at once)
- Then an error message is announced in the dialog (an alert) and the dialog stays open
- When they pick a good photo
- Then the error message is gone
- When they share it but the connection breaks during the upload
- Then an error message is announced, and the dialog stays open with the photo
- When they share it again, the upload works, and the server fails to save the story
- Then again an error message is announced, and the dialog stays open with the photo
- And until now the user has no story
- When everything works again and they share it once more
- Then the dialog closes and they have exactly one story
- (The course only writes the error to the browser's console.)

### A10.11 A double click never shares twice
Tickets: T-10.2

- Given a signed-in user with a photo in the dialog, on a slow connection
- When they double-click "Share to story"
- Then the dialog closes, and once everything has been answered, the photo was uploaded once and the user has exactly one story

### A10.12 Sharing after the session has ended leads to the login page
Tickets: T-10.2

- Given a user with a photo in the dialog, whose session ended meanwhile (for example, they signed out in another tab)
- When they click "Share to story"
- Then they end on `/login`, and no story is saved

### A10.13 The story dialog is accessible and fits a small screen
Tickets: T-10.2

- Given a signed-in user on `/`
- When they move the focus to "Add to your story" and press Enter
- Then the dialog opens and the focus is inside it
- And an automated accessibility scan (axe) of the page reports no violations of impact "serious" or "critical", without and with a chosen photo, in the light and in the dark theme
- When they press Escape
- Then the dialog closes, the focus is back on "Add to your story", and the same scan of the page reports no such violations
- And on mobile the button can be reached too, the dialog fits the screen, and the page does not scroll sideways

## The story viewer

### A10.14 A user watches the story they have just shared
Tickets: T-10.3

- Given a signed-in user without stories on `/`
- Then "Your story" offers nothing to open: only "Add to your story" is there (a button for viewing may be there if it is disabled)
- When they share a photo and then open "Your story", without a page reload
- Then the viewer opens with that photo, which loads, with their name, and with one progress bar
- When they click "Close"
- Then the viewer closes
- When they open it again and press Escape
- Then the viewer closes too
- And on mobile the viewer fits the screen

### A10.15 Every entry opens the stories of its own user
Tickets: T-10.3

- Given Grace, who has a profile picture, adds a story, then Alan adds one, and then Bob
- When Alan opens `/` and clicks Grace's entry
- Then the viewer shows Grace's photo, her name and her profile picture
- When he closes it and clicks Bob's entry
- Then the viewer shows Bob's photo and his name
- When he closes it and opens "Your story"
- Then the viewer shows his own photo and his name
- (In the course, "Your story" opens whichever group the server sent first.)

### A10.16 The user moves through the stories by hand
Tickets: T-10.4

- Given Grace has three stories, and Alan opens them
- Then he sees the first photo and three progress bars, and there is no "Previous" button (or it is disabled)
- When he clicks "Next"
- Then he sees the second photo; the first bar is full and the third is empty
- When he clicks "Previous"
- Then he sees the first photo again, and the second and the third bar are empty
- When he clicks "Next" twice
- Then he has seen the second photo and is at the third
- When he clicks "Next" on this last story
- Then the viewer closes at once, and the focus is back on Grace's entry
- When he opens the viewer again
- Then it starts with the first photo
- When he goes to the second photo, closes the viewer and opens it again
- Then it starts with the first photo

### A10.17 The stories play by themselves, then the viewer closes
Tickets: T-10.4

- Given Grace has two stories, and Alan opens them and leaves the mouse outside the viewer
- Then the first progress bar visibly fills
- And after about 5 seconds, without a click, the second photo is there and the first bar is full
- And after about 5 more seconds the viewer closes by itself, and the focus is back on Grace's entry
- (The course starts again from the first story after the last one.)

### A10.18 The slideshow waits only while the photo is held
Tickets: T-10.4

- Given Grace has three stories, and Alan opens them
- When he rests the mouse on the photo without pressing a button
- Then the slideshow goes on, and the second photo comes
- When he presses the primary mouse button on the photo, moves the mouse out of the viewer and keeps the button down for longer than a story lasts
- Then the second photo is still there, and its progress bar does not move
- When he releases the button there, outside the photo
- Then the slideshow goes on, and the third photo comes
- When he holds the button down on the photo for longer than a story lasts
- Then the third photo is still there, and its progress bar does not move
- When he releases the button on the photo
- Then the slideshow goes on, and the viewer closes after this last story
- When he opens the stories again and holds a finger on the photo for longer than a story lasts
- Then the first photo is still there, and its progress bar does not move
- When he lifts the finger
- Then the slideshow goes on, and the second photo comes
- (Beyond the course; the roadmap asks for pausing on hover or hold, and the human chose hold only.)

### A10.19 The viewer closes after a single story
Tickets: T-10.4

- Given Grace has one story, and Alan opens it and leaves the mouse outside the viewer
- Then he sees the photo and one progress bar
- And after about 5 seconds the viewer closes by itself, and the focus is back on Grace's entry
- When he opens it again
- Then he sees the photo again, and its progress bar is moving

### A10.20 The viewer works with the keyboard and a screen reader
Tickets: T-10.4

- Given Grace has two stories, and Alan is on `/`
- When he moves the focus to her entry and presses Enter
- Then the viewer opens with the first photo, takes the focus and is announced with a name
- When he presses the right arrow key
- Then he sees the second photo
- When he presses the left arrow key
- Then he sees the first photo again
- When he goes to the second photo, the last one, and presses the right arrow key once more
- Then the viewer closes at once, and the focus is back on Grace's entry
- When he presses Enter again
- Then the viewer opens with the first photo
- And an automated accessibility scan (axe) of the page with the viewer open reports no violations of impact "serious" or "critical", in the light and in the dark theme
- When he presses Escape
- Then the viewer closes, and the focus is back on Grace's entry
