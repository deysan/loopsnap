# Epic 7 — Profile picture and tRPC auth: acceptance scenarios

Holdout set for Epic 7 (T-7.1, T-7.2). Written from the course (lessons 038–040) and `docs/roadmap.md`, before any code of the epic. The agent that implements Epic 7 must not change this file or `epic-7.spec.ts`; changes go through a `test/*` branch and the human's merge.

Scope: two things. First (T-7.2, which runs before T-6.6), the posts API answers only signed-in users, and a new post belongs to the user whose session created it. Second (T-7.1), a user can upload a profile picture from the profile card, and it replaces the default picture everywhere that user appears: the profile card, a new "Your story" entry at the start of the stories row, and the author line of their posts. The other stories and the suggestions stay placeholder data. Removing a picture without choosing a new one, cropping, and editing the name are out of scope (the course does not have them here).

Wording: as in Epics 5 and 6, the user acts in a browser on the web app at `http://localhost:3000`, with the backend and a migrated database running, and is signed in unless the scenario says otherwise. Quoted text is what the user sees or what assistive technology announces (the accessible name); letter case does not matter. "Mobile" is a 390 × 844 window, any other window is 1280 × 800. The API scenarios (A7.1–A7.5) are seen, as in Epics 3 and 6, by a developer who sends plain HTTP requests through the web app: `GET /api/trpc/posts.findAll` reads the feed, and `POST /api/trpc/posts.create` with a JSON body of `image` (the stored name that the upload endpoint answered with) and `caption` creates a post, as the roadmap and the T-6.3 ticket name them. Where the course and the roadmap differ, the roadmap wins.

Default picture: a user without a profile picture is shown with a default picture that has a text alternative.

Amendment (Epic 12 acceptance PR): from T-12.1 the feed shows the posts of only followed users and the user themselves. In A7.3, A7.4, A7.10 and A7.16 the user who looks for a post of somebody else follows that user first. What they expect does not change.

Test data: each scenario uses its own fresh accounts and unique captions, so scenarios do not depend on each other, on order, or on posts that other tests create in the same database.

---

## The posts API needs a signed-in user

### A7.1 Reading the feed needs a session
Tickets: T-7.2

- Given a developer without a session cookie
- When they read the feed through the API
- Then the response status is 401 with a JSON error, not a 500 (the course answers with a plain error, which becomes a 500), and no posts are in it
- And the same request from a signed-in user succeeds with status 200

### A7.2 Creating a post needs a session
Tickets: T-7.2

- Given a developer without a session cookie, who knows the stored name of an uploaded photo
- When they send a valid new post to the API
- Then the response status is 401 with a JSON error
- And no post with that caption is in the feed that a signed-in user reads

### A7.3 A session that is made up or has ended does not work
Tickets: T-7.2

- Given a developer who sends a made-up value in the session cookie
- When they read the feed or create a post through the API
- Then both answers have status 401
- Given a user who signed in, and whose cookie worked for reading the feed
- When they sign out, and someone sends the old cookie again
- Then reading the feed and creating a post both answer 401

### A7.4 A post belongs to the user who created it
Tickets: T-7.2

- Given users Grace and Alan, both signed in
- When Grace uploads a photo and creates a post through the API
- Then the request succeeds, and in the feed that Alan reads the post has Grace as its author
- When Grace creates another post and adds Alan's user id to the request, to post in Alan's name
- Then the request is refused with a client error (4xx), or the post is saved with Grace as its author; it never has Alan as its author

### A7.5 A user cannot post a photo that someone else uploaded
Tickets: T-7.2

- Given Grace uploaded a photo
- When Alan, signed in, sends a new post with the stored name of Grace's photo
- Then the request is refused with a client error (4xx, but not 401: Alan is signed in), and no post with that caption is in the feed
- (Epic 6 added this check, but nobody could reach it while every request to create a post answered 401.)

## Profile picture

### A7.6 A user without a picture is shown with a default picture
Tickets: T-7.1

- Given a user who just signed up
- When they open `/`
- Then the profile card shows the default picture
- And the stories row starts with an entry "Your story" that shows the default picture too
- When they create a post
- Then the post shows the default picture next to their name
- And none of these pictures is broken

### A7.7 The profile card has a button that opens the "Update profile picture" dialog
Tickets: T-7.1

- Given a signed-in user on `/`
- Then the profile card has a "Change avatar" button (it may also say "Change profile picture")
- When they click it
- Then a dialog named "Update profile picture" opens, with a drop area that invites them to drag a photo, a "Select from computer" button, and an "Update avatar" button (it may also say "Update profile picture") that is disabled while no photo is chosen
- When they press Escape
- Then the dialog closes and the picture has not changed
- And on mobile the button can be reached too, the dialog fits the screen, and the page does not scroll sideways

### A7.8 Choosing a photo shows a preview that can be removed
Tickets: T-7.1

- Given a signed-in user with the "Update profile picture" dialog open
- When they pick a plain text file
- Then no preview appears and "Update avatar" stays disabled (a message saying only images are accepted may appear)
- When they use "Select from computer" and pick a PNG photo
- Then the dialog shows a preview of that photo in place of the drop area, and "Update avatar" becomes enabled
- When they use the remove button on the preview
- Then the drop area is back and "Update avatar" is disabled again
- When they drag a JPEG photo onto the drop area
- Then the preview shows again
- When they close the dialog without updating
- Then their picture has not changed, and the dialog holds no chosen photo when they open it again

### A7.9 A new profile picture shows everywhere at once
Tickets: T-7.1

- Given a signed-in user with a post in the feed
- When they choose a photo in the "Update profile picture" dialog and press "Update avatar"
- Then the dialog closes and, without a page reload, the new picture replaces the default one in the profile card, in "Your story" and on their post, and it loads in all three places
- When they reload the page
- Then the new picture is still in all three places
- When they create another post
- Then that post shows the new picture too

### A7.10 Other users see the new picture on the author's posts only
Tickets: T-7.1

- Given Grace has a post and a new profile picture
- When Alan, signed in in another browser, opens `/`
- Then Grace's post shows her new picture
- And Alan's own profile card and "Your story" still show the default picture

### A7.11 A profile picture can be replaced
Tickets: T-7.1

- Given a user who already has a profile picture
- When they open the "Update profile picture" dialog
- Then it shows their current picture together with the drop area
- When they choose another photo and press "Update avatar"
- Then the profile card, "Your story" and their posts show the second picture, and none of them shows the first one, also after a reload

### A7.12 Errors are shown in the dialog and the old picture stays
Tickets: T-7.1

- Given a user who already has a profile picture, with the dialog open
- When they pick a file named `photo.png` that is not really an image and press "Update avatar" (or the dialog refuses the file at once)
- Then an error message is announced in the dialog (an alert) and the dialog stays open
- When they pick a real photo larger than 5 MB instead (and press "Update avatar" if it is enabled)
- Then the error message says the file is too large
- When they pick a good photo
- Then the earlier error message is gone
- When they press "Update avatar" but the connection breaks during the upload
- Then an error message is announced and the dialog stays open, so that they can try again
- When the connection is back and they press "Update avatar" again
- Then the picture is updated
- And until that last step the profile card kept the old picture

### A7.13 A picture is sent only once on a double click
Tickets: T-7.1

- Given a signed-in user with a photo in the dialog, on a slow connection
- When they press "Update avatar" twice in a row
- Then while the picture is being updated the button is disabled (it may say "Updating…")
- And the photo is uploaded once, the dialog closes, and the new picture shows

### A7.14 A profile picture carries no location data
Tickets: T-7.1

- Given a signed-in user and a JPEG photo whose EXIF data holds a GPS position
- When they make it their profile picture
- Then the picture loads, and the stored image that the page loads it from (the original, not a resized copy) contains no EXIF data

### A7.15 The profile picture dialog is accessible
Tickets: T-7.1

- Given a signed-in user on `/`
- When they move the focus to the "Change avatar" button and press Enter
- Then the dialog opens and the focus is inside it
- And an automated accessibility scan (axe) of the page with the dialog open reports no violations of impact "serious" or "critical"
- When they press Escape
- Then the dialog closes and the focus is back on the "Change avatar" button

### A7.16 A profile picture can only be the user's own upload
Tickets: T-7.1

- Given Grace uploaded a photo, and Alan is signed in and has the default picture
- When Alan skips the dialog and asks the account API (`POST /api/auth/update-user`, which the course uses to save the picture) to set his picture to an address on another website, to the stored name of Grace's photo, or to the address of Grace's photo
- Then each request is refused with a client error (4xx) or changes nothing: after a reload Alan's profile card still shows the default picture
- And when Alan creates a post, Grace's feed still works and shows Alan's post with the default picture
- When somebody signs up through the API with a picture address on another website
- Then the sign-up is refused with a client error (4xx), or the new user has the default picture
- (Otherwise one user could make everybody's browser load a file from a website they chose, or break the feed for everybody. The course accepts any text; posts already have this rule, see A7.5.)

---

## Change to an Epic 6 scenario

A6.21 (a post shows its real author) had the ticket T-7.2, because T-7.2 was expected after T-6.6. The order is now the reverse (roadmap, T-6.6), and A6.21 creates its post through the dialog and reads it in the feed, which both need T-6.6. This PR moves A6.21 to T-6.6; what it expects does not change. A7.4 checks the author through the API when T-7.2 ships.
