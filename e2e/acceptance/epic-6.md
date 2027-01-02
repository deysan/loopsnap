# Epic 6 — tRPC and posts: acceptance scenarios

Holdout set for Epic 6 (T-6.1 … T-6.6). Written from the course (lessons 026–037) and `docs/roadmap.md`, before any code of the epic. The agent that implements Epic 6 must not change this file or `epic-6.spec.ts`; changes go through a `test/*` branch and the human's merge.

Scope: a signed-in user creates a post. A button on the dashboard opens a "Create new post" dialog; the user picks or drops a photo, sees a preview, writes a caption and shares it. The photo goes to an image upload endpoint of the backend, the post is saved, and the feed on `/` now shows real posts from the database, newest first, instead of the placeholder posts of Epic 5. Likes, comments and profile pictures are still out of scope: a new post has 0 likes and no comments, and its author is shown with a default picture. Stories and suggestions stay placeholder data.

Wording: as in Epic 5, the user acts in a browser on the web app at `http://localhost:3000`, with the backend and a migrated database running, and is signed in unless the scenario says otherwise. Quoted text is what the user sees or what assistive technology announces (the accessible name); letter case does not matter. "Desktop" is a 1280 × 800 window, "mobile" a 390 × 844 window. The upload scenarios (A6.2–A6.7) are seen as in Epic 3 by a developer who sends plain HTTP requests: `POST /api/upload/image` through the web app (the browser only talks to port 3000), with the file in a form field named `image`, as the course and the roadmap name them. Response bodies and messages are described by meaning, not by exact wording. Where the course and the roadmap differ, the roadmap wins.

Amendment (Epic 12 acceptance PR): from T-12.1 the feed shows the posts of only followed users and the user themselves. In A6.13 the two users follow each other, and in A6.21 the other user follows the author first.

Amendment (2027-01-02, for T-6.7, product decision of the human): the caption of a post is optional, for a photo and for a loop, as on Instagram. The course requires it; this is a deliberate deviation. A6.16 "A blank caption cannot be shared" is withdrawn and its number is not used again. A6.22–A6.24 take its place and belong to T-6.7. A6.8 and A6.9 no longer expect "Share" to be disabled only because the caption is empty. Posts that have a caption look as before (A6.12, A6.17, A6.21), and a comment still needs text (A9.3, A9.7).

Test data: each scenario uses its own fresh account and a unique caption, so scenarios do not depend on each other, on order, or on posts that other tests create in the same database. "The feed" means the posts on `/`; since other tests may add posts at the same time, "newest first" is checked between the scenario's own posts and the posts that existed before.

Scenario A6.1 is a developer check with no Playwright test (a spec cannot reset the database). Every other scenario has a test in `epic-6.spec.ts`.

---

### A6.1 Migrations create the posts table on a fresh database
Tickets: T-6.1

- Given a developer who reset the database (`docker compose down -v`, then `docker compose up -d --wait`)
- When they run `pnpm --filter backend db:migrate`
- Then the command succeeds and the database holds a table for posts next to the auth tables of Epic 3
- And a post cannot exist without an existing author: inserting a post for a user id that does not exist fails
- When they run `pnpm --filter backend db:generate`
- Then it reports no schema changes and `git status` shows no new files

### A6.2 A signed-in user can upload an image
Tickets: T-6.4

- Given a signed-in user
- When they upload a real PNG, JPEG, WebP or GIF image of a few kilobytes
- Then each upload succeeds (a 2xx status) and the JSON answer tells where the stored image is (a file name or an address)

### A6.3 Uploading needs a session
Tickets: T-6.4

- Given a developer without a session cookie
- When they upload a real PNG image
- Then the response status is 401, as for every private route (A3.2)

### A6.4 A file that is not really an image is refused
Tickets: T-6.4

- Given a signed-in user
- When they upload a plain text file named `photo.jpg` and sent as a JPEG
- Then the response status is 400 with a short JSON error that says the file is not an accepted image, and no stack trace
- And the same happens for an SVG drawing (it can carry scripts) and for an empty file named `photo.png`
- And the backend still answers `GET /api/health` with 200 afterwards

### A6.5 A file over the size limit is refused
Tickets: T-6.4

- Given a signed-in user
- When they upload a real PNG image larger than 5 MB
- Then the response is a client error (400 or 413) whose message says the file is too large
- And it is not a 500

### A6.6 An upload without a file is refused
Tickets: T-6.4

- Given a signed-in user
- When they send the upload form without any file in it
- Then the response status is 400 with a short JSON error that says no file was given

### A6.7 An image with absurd pixel dimensions is refused safely
Tickets: T-6.4

- Given a signed-in user
- When they upload a small PNG file that claims to be 30 000 × 30 000 pixels
- Then the response is a client error (4xx, but neither 401 nor 404), not a 500 and not a timeout
- And the backend still answers `GET /api/health` with 200 afterwards

### A6.8 The dashboard has a button that opens the "Create new post" dialog
Tickets: T-6.5

- Given a signed-in user on `/` on desktop
- Then they see a "Create post" button (it may also be called "New post" or "Create new post") without scrolling
- When they click it
- Then a dialog named "Create new post" opens, with a drop area that invites them to drag a photo, a "Select from computer" button, a "Caption" field, and "Back" and "Share" buttons
- And the "Caption" field, "Back" and "Share" are visible before any photo is chosen (the course shows them only after a photo is picked; showing the whole form from the start lets the user see every step at once and gives "Share" a visible disabled state to explain)
- And "Share" is disabled while there is no photo, also when there is a caption
- When they press Escape
- Then the dialog closes
- And on mobile the same button is in view, the dialog fits the screen, and the page does not scroll sideways

### A6.9 Choosing a photo shows a preview that can be removed
Tickets: T-6.5

- Given a signed-in user with the "Create new post" dialog open
- When they use "Select from computer" and pick a PNG photo
- Then the dialog shows a preview of that photo in place of the drop area
- When they type a caption
- Then "Share" is enabled
- When they use the remove button on the preview
- Then the preview is gone, the drop area is back, and "Share" is disabled again
- When they pick a photo again, type a caption and press "Back"
- Then both the photo and the caption are cleared
- (Amended for T-6.7: "Share" had to be disabled until there was a caption. With a photo alone it is enabled from T-6.7 on, see A6.22.)

### A6.10 Dragging a photo onto the dialog shows a preview
Tickets: T-6.5

- Given a signed-in user with the "Create new post" dialog open
- When they drag a JPEG photo from their computer and drop it onto the drop area
- Then the dialog shows a preview of that photo, as in A6.9

### A6.11 A file that is not an image is not taken as the photo
Tickets: T-6.5

- Given a signed-in user with the "Create new post" dialog open
- When they pick a plain text file
- Then no preview appears and "Share" stays disabled even after they type a caption (a message saying only images are accepted may appear)

### A6.12 A new post appears at the top of the feed
Tickets: T-6.6

- Given a signed-in user on `/`
- When they create a post with a photo and a unique caption and press "Share"
- Then the dialog closes and, without a page reload, their post appears in the feed above every post that was there before (posts other users add at the same moment may sit above it too)
- And the post shows the photo (it loads), the author's name followed by the caption, "0 likes", and that it was posted just now (for example "just now" or "1 minute ago")
- And it shows no "View all 0 comments" line
- When they open the dialog again
- Then it is empty: no photo and no caption from the last post

### A6.13 Posts are saved, and users who follow each other see them newest first
Tickets: T-6.6

- Given users A and B, who follow each other; A creates a post, and then B creates one in another browser
- When each of them reloads `/`
- Then both see both posts, with B's post above A's
- And A's post is still there after the reload, with its photo and caption

### A6.14 A post cannot be shared twice by a double click
Tickets: T-6.6

- Given a signed-in user with a photo and a caption in the dialog, on a slow connection
- When they press "Share" twice in a row
- Then while the post is being shared, "Share" is disabled
- And after the dialog closes, exactly one post with that caption is in the feed, also after a reload

### A6.15 Upload errors are shown in the dialog
Tickets: T-6.6

- Given a signed-in user with the dialog open
- When they pick a file named `photo.png` that is not really an image, type a caption and press "Share" (or the dialog refuses the file at once)
- Then an error message is announced in the dialog (an alert), the dialog stays open, and the caption they typed is still there
- And no post with that caption appears in the feed, also after a reload
- When they pick a real photo larger than 5 MB instead (and press "Share" if it is enabled)
- Then the error message says the file is too large

### A6.17 A caption is shown as plain text
Tickets: T-6.6

- Given a signed-in user
- When they create a post whose caption is `<b>Bold?</b> <i>no</i> & "quotes"`
- Then the post in the feed shows exactly those characters, angle brackets included, and no bold or italic text

### A6.18 A shared photo carries no location data
Tickets: T-6.6

- Given a signed-in user and a JPEG photo whose EXIF data holds a GPS position (as phones write it)
- When they create a post with that photo
- Then the photo in the feed loads, and the stored image that the page loads it from (the original, not a resized copy) contains no EXIF data and no GPS position

### A6.19 A session cookie that is not valid leads to the sign-in page
Tickets: T-6.6

- Given a browser that holds a made-up value in the session cookie (expired, revoked or forged), so the page protection of Epic 4 lets it through
- When it opens `/`
- Then it ends on `/login` instead of a broken or empty feed

### A6.20 The create-post dialog is accessible
Tickets: T-6.5

- Given a signed-in user on `/`
- When they move the focus to the "Create post" button and press Enter
- Then the dialog opens and the focus is inside it
- And an automated accessibility scan (axe) of the page with the dialog open reports no violations of impact "serious" or "critical"
- When they press Escape
- Then the dialog closes and the focus is back on the "Create post" button

### A6.21 A post shows its real author
Tickets: T-6.6

- Given a user who signed up as `Grace <random>` creates a post
- Then the post in the feed shows `Grace <random>` as its author, above the photo and before the caption
- And another signed-in user who follows them sees the same author name on that post
- (Amended by the Epic 7 acceptance PR: the ticket was T-7.2, which now ships before T-6.6. The scenario needs the dialog and the real feed, so it must pass after T-6.6.)

### A6.22 A photo can be shared without a caption
Tickets: T-6.7

- Given Ada has shared a photo with a caption, and has chosen another photo in the "Create new post" dialog
- When she leaves the caption empty
- Then "Share" is enabled
- When she clicks it
- Then the dialog closes without an error, and without a page reload the new post is at the top of the feed
- And the post shows her name above the photo, the photo (it loads), "0 likes" and that it was posted just now
- And there is nothing in the place of the caption: her name does not stand under the photo, and there is no empty line, so the post is less high than the one with a caption
- And a screen reader announces the photo with a name that makes sense without a caption (for example "Photo by Ada"): it says that it is a photo or a post, and has no "undefined", no empty quotes and no colon or comma with nothing after it
- When she shares a third photo whose caption holds only spaces
- Then it is shared and shown in the same way, without a caption
- And all of this is the same after a reload, and for Alan, who follows her

### A6.23 A loop can be shared without a caption
Tickets: T-6.7

- Given Ada has made a loop with "Slow zoom" from a photo, without writing a caption at any step
- Then "Share" is enabled under the preview
- When she clicks it
- Then the dialog closes without an error, and without a page reload the loop is at the top of the feed, with the label "AI-generated" and everything else that belongs to a loop
- And there is nothing in the place of the caption, as in A6.22
- When she makes another loop and shares it with a caption of only spaces
- Then it is shared and shown in the same way
- And it is the same after a reload

### A6.24 A post without a caption works on the profile, in the post dialog and under "Saved"
Tickets: T-6.7

- Given Grace has shared a photo with an empty caption and a loop with a caption of only spaces, and Alan is on her profile page
- Then the grid shows both, and their photos load
- And a screen reader announces each of them with a name that makes sense without a caption, as in A6.22, and he can still tell which one is the loop
- And an automated accessibility scan (axe) of the page reports no violations of impact "serious" or "critical"
- When he opens the photo
- Then the dialog shows the photo, Grace's name once, "0 likes" and "No comments yet", and nothing in the place of the caption
- And the scan of the page with the dialog open reports no such violations either
- When he likes the post, writes a comment and saves it
- Then all three work as for every other post
- When he opens the loop
- Then the dialog shows it as a loop, with Grace's name once and nothing in the place of the caption
- When he opens the tab "Saved" on his own profile
- Then the photo is there with a name that makes sense, and it opens in the same way

---

## Changes to Epic 5 scenarios

T-6.6 replaces the placeholder feed with real posts, which have no comments until Epic 9 and no profile pictures until Epic 7. Two approved Epic 5 scenarios assumed placeholder data, so this PR changes them (see `epic-5.md`, A5.10 and A5.11, and `epic-5.spec.ts`):

- A5.2, A5.10, A5.14 and A5.15 create posts through the dialog first when the feed has fewer posts than they need (nothing is created while the feed is placeholder data).
- A5.10: an author without a profile picture is shown with a default picture; it counts as the author's picture when it has a text alternative, and only real image files are checked for loading.
- A5.11: no longer requires a post with comments (real posts have none before Epic 9); still requires that no post says "View all 0 comments" and that any comment count is written as a number.
