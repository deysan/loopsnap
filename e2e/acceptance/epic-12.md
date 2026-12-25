# Epic 12 — Real data and saved posts: acceptance scenarios

Holdout set for Epic 12 (T-12.1, T-12.2, T-12.3, T-12.4). Written from the course (lessons 080–083) and `docs/roadmap.md`, before any code of the epic. The agent that implements Epic 12 must not change this file or `epic-12.spec.ts`; changes go through a `test/*` branch and the human's merge.

Scope: first (T-12.1) the feed and the stories row show only the users whom the current user follows, and the user's own posts and stories; the suggestions become real users; a story can be paused without holding it; a script fills the database with demo data. Then (T-12.2) a user saves posts and finds them again under "Saved" on their own profile, where nobody else can see them. Then (T-12.3) long lists load in parts. Out of scope: collections of saved posts, how many users saved a post, reasons for a suggestion, dismissing a suggestion, private accounts, and a page that shows the posts of everybody (the course does not have them). Whether the feed should wait for the stories when both load in one request (T-12.3) is a question of measuring, not of what the user can do, so it has no scenario.

Amendment (after Epic 12 shipped, product decision of the human): after a user's last story the viewer goes on to the next user of the stories row. A12.29–A12.35 are new and belong to T-12.4, which is beyond the course. No older scenario changes (see the end of this file).

What following changes: only the feed on `/` and the stories row. The profile page of a user, with their posts, stays open to every signed-in user (Epic 11), and so do the likes and comments of a post.

Wording: as in Epics 5–11, the user acts in a browser on the web app at `http://localhost:3000`, with the backend and a migrated database running, and is signed in unless the scenario says otherwise. Quoted text is what the user sees or what assistive technology announces (the accessible name); letter case does not matter. "Mobile" is a 390 × 844 window, any other window is 1280 × 800. The API scenarios are seen by a developer who sends plain HTTP requests through the web app. The names are the course's:

- `GET /api/trpc/posts.findAll` and `GET /api/trpc/stories.getStories` read the feed and the stories, as before;
- `GET /api/trpc/users.getSuggestedUsers` lists users to follow, each with at least `id` and `name`;
- `POST /api/trpc/posts.savePost` with a JSON body of `postId` saves a post, or takes it out of the saved posts if it is already there (like `posts.likePost`);
- `GET /api/trpc/posts.getSavedPosts` lists the saved posts of the user who asks; a post has `isSaved` (true or false, for the user who asks), here and in the feed.

From T-12.3 a list may come in parts. An answer is then an object with one list in it, next to where the next part starts (`cursor` in the input asks for that part). The first part of a short list has all of it.

The empty feed: "No posts yet", with a sentence that tells the user to follow people.

The suggestions: a list in the side column, named "Suggestions for you". Each entry has the user's picture and name, the bio if there is one, and a button "Follow" (the name may go on, like "Follow Grace").

Saved and not saved: under the photo of a post, in the feed and in the post dialog, there is a button "Save". On a post that the user has saved, assistive technology hears the difference: the button is announced as pressed, or its name is "Unsave". Sighted users see it too (the course fills the bookmark).

Pausing a story: the viewer has a button "Pause". While the story is paused, the button is named "Play" (or "Resume"), or is announced as pressed.

The order of the stories row (T-12.4): "Your story" first, then the entries as the row shows them from left to right when the viewer opens. "Your story" counts only when the user has stories. Which of two followed users stands first is up to the row, so the scenarios say "the first" and "the last" followed user.

Test data: each scenario uses its own fresh accounts and its own posts with unique captions, so scenarios do not depend on each other or on order.

Scenario A12.10 is a developer check with no Playwright test: a spec cannot start with an empty database. Every other scenario has a test in `epic-12.spec.ts`.

---

## The feed and the stories of followed users

### A12.1 The feed has only the posts of followed users and the user's own
Tickets: T-12.1

- Given Grace, Alan and Bob each have a post, and nobody follows anybody
- When Alan reads the feed
- Then it has his own post, and nothing else
- When he follows Grace
- Then his feed has exactly her post and his own, newest first
- And Grace's feed still has only her own post: a follow has a direction
- When he unfollows her
- Then his feed has only his own post again
- (Nothing else is in the feed, not only nothing of Bob's: other tests write posts to the same database all the time.)

### A12.2 The stories are only those of followed users and the user's own
Tickets: T-12.1

- Given Grace, Alan and Bob each have a story, and nobody follows anybody
- When Alan reads the stories
- Then there is exactly one group, his own
- When he follows Grace
- Then there are exactly two groups, hers and his
- And Grace still reads only her own
- When he unfollows her
- Then there is only his own group again

### A12.3 Suggestions are users whom one does not follow yet
Tickets: T-12.1

- Given there are other users, and Alan follows nobody
- When he reads the suggestions
- Then they have at least one user, nobody twice, not himself, and no email address
- When he follows the first suggested user
- Then the suggestions no longer have that user
- When a developer without a session cookie reads the suggestions
- Then the response status is 401 with a JSON error

### A12.4 A new user who follows nobody sees an empty feed that says what to do
Tickets: T-12.1

- Given other users have posts and stories, and Ada has just signed up
- When she opens `/`
- Then the feed has no post; it says "No posts yet" and tells her to follow people
- And the stories row has only "Your story", with the button that adds a story
- And no error message is announced
- And an automated accessibility scan (axe) of the page reports no violations of impact "serious" or "critical", in the light and in the dark theme
- When she creates a post
- Then, without a page reload, her post is in the feed, and "No posts yet" is gone
- (The course leaves the page blank.)

### A12.5 Following somebody fills the feed, and unfollowing empties it
Tickets: T-12.1

- Given Grace has a post and a story, and Alan, who follows nobody, has come to the empty feed on `/` from her profile page
- When he goes back to her profile page, clicks "Follow" and goes to `/` with the "Home" link
- Then, without a page reload, the feed has her post, and the stories row has her entry
- When he goes back, unfollows her and goes to `/` again
- Then, without a page reload, her post and her entry are gone, and he reads "No posts yet"
- (In the course the user has to reload the page.)

### A12.6 The side column suggests real users
Tickets: T-12.1

- Given there are other users, and Alan follows nobody
- When he opens `/`
- Then every entry under "Suggestions for you" has a picture, a name and a "Follow" button, and he is not among them
- When he clicks the name of the first one
- Then, without a page reload, he is on the profile page of that user
- When he goes to `/` and clicks "Follow" on the first entry
- Then, without a page reload, that user is no longer suggested
- And he follows exactly that user

### A12.7 A follow from the suggestions that fails is not shown as done
Tickets: T-12.1

- Given Alan is on `/`, where somebody is suggested
- When he clicks "Follow" on the first entry and the server answers with an error
- Then an error message is announced (an alert), the entry is still there with its "Follow" button, and he follows nobody
- When the server works again and he clicks "Follow" on it
- Then he follows one user

### A12.8 A feed that cannot be loaded is not an empty feed
Tickets: T-12.1

- Given Ada has a post, and a connection on which the feed cannot be loaded
- When she opens `/`
- Then an error message is announced (an alert), and nowhere does the page say "No posts yet"
- When the connection is back and she reloads the page
- Then she sees her post

### A12.9 A story can be paused without holding the photo
Tickets: T-12.1

- Given Grace has two stories, and Alan, who follows her, opens them
- When he moves the focus to "Pause" and presses Enter
- Then the button says that the story is paused
- And after longer than a story lasts, the first photo is still there, and its progress bar does not move
- And an automated accessibility scan (axe) of the page reports no violations of impact "serious" or "critical", in the light and in the dark theme
- When he presses the Space key on the same button
- Then the button is "Pause" again, the slideshow goes on, and the second photo comes
- (Follow-up of T-10.3, WCAG 2.2.2: until now only a mouse button or a finger held on the photo pauses it.)

### A12.10 The database can be filled with demo data
Tickets: T-12.1

- Given a developer with a fresh, migrated database, and one user who has just signed up
- Then the side column tells this user that there are no suggestions
- When the developer runs `pnpm db:seed`
- Then the command succeeds, and there are demo users who follow each other, with posts and stories
- And the user who had signed up is still there and can sign in
- When the developer signs in as a demo user, as the output of the command or the README says
- Then `/` has posts and stories of the users whom the demo user follows, every picture loads, and somebody is suggested
- When the developer runs the command a second time
- Then nothing is there twice: the command changes nothing, or it says why it stops
- When the developer does the same with another fresh database
- Then it has the same users, captions and follows

## Saved posts

### A12.11 Only signed-in users save posts, and only posts that exist
Tickets: T-12.2

- Given Grace has a post, and a developer has no session cookie
- When the developer saves the post or reads the saved posts
- Then each response status is 401 with a JSON error
- When Grace saves a post id that no post has
- Then the response status is 404 with a JSON error
- When she sends an id that is not one, or none
- Then the response status is 400 with a JSON error
- And she has no saved posts

### A12.12 A post is saved, and a second time takes it out again
Tickets: T-12.2

- Given Grace has two posts, and Alan follows her and has saved nothing
- When he saves the newer post, and then the older one
- Then his saved posts are these two, the one he saved last first, each with its caption, its photo and Grace as the author
- And both are marked as saved, there and in his feed
- When he saves the older one again
- Then only the newer one is left, and in his feed the older one is no longer marked as saved

### A12.13 Saved posts are private
Tickets: T-12.2

- Given Grace has a post, and Alan has saved it
- When Grace reads her saved posts
- Then there are none, and in her feed the post is not marked as saved
- When she reads the saved posts and adds Alan's user id to the request, under any name
- Then the request is refused with a client error (4xx), or the answer is still her own empty list
- When she saves the post and adds Alan's user id to the request
- Then the request is refused with a client error, or the post is in her own saved posts
- And Alan's saved posts are the same as before
- And Alan's profile, as Grace reads it, says nothing about the post

### A12.14 Many requests at once never save a post twice
Tickets: T-12.2

- Given Grace has a post
- When she sends ten requests to save it at the same moment
- Then no answer is a server error (5xx), and her saved posts have it at most once
- And the feed agrees with that list about whether it is saved
- When she sends one more request
- Then it is the other way round

### A12.15 A user saves a post in the feed
Tickets: T-12.2

- Given Alan follows Grace, who has two posts that he has not saved, and he is on `/`
- When he clicks "Save" on one of them
- Then, without a page reload, that post is saved, the button looks different, and the other post is not saved
- And it is the same after a reload
- When he clicks the button again
- Then the post is not saved, also after a reload

### A12.16 The "Saved" tab is only on the user's own profile
Tickets: T-12.2

- Given Grace has two posts, and Alan has saved one of them
- When Alan opens his own profile page and clicks the tab "Saved"
- Then he sees exactly that post, and its photo loads
- When Grace opens Alan's profile page
- Then there is no tab "Saved", and the caption of the post is nowhere on the page
- When Alan opens Grace's profile page
- Then there is no tab "Saved" either, although he has saved a post of hers
- When Grace, who has saved nothing, opens the tab "Saved" on her own profile
- Then she reads "No saved posts"

### A12.17 A user saves in the post dialog, and takes a post out of the "Saved" tab
Tickets: T-12.2

- Given Grace has a post, and Alan has opened it from her profile page
- When he clicks "Save", closes the dialog and goes to the tab "Saved" of his own profile, all without a page reload
- Then he sees the post there
- When he opens it there
- Then the dialog shows the photo, Grace's name and the caption, and the post is saved
- When he clicks the button again (and closes the dialog, if it is still open)
- Then, without a page reload, the post is gone from the tab, and he reads "No saved posts"

### A12.18 A saved post stays after the user unfollows its author
Tickets: T-12.2

- Given Alan follows Grace and has saved a post of hers
- When he unfollows her
- Then the post is no longer in his feed on `/`
- And it is still under "Saved" on his profile
- (What a user saved is theirs to find again; profiles are open to everybody anyway.)

### A12.19 A save that fails is taken back, and the user is told
Tickets: T-12.2

- Given Alan is on `/`, where a post of Grace is not saved
- When he clicks "Save" and the server answers with an error
- Then an error message is announced (an alert), and the post is not saved
- When the server works again and he clicks "Save"
- Then the post is saved, also after a reload
- When he clicks the button again and the server answers with an error
- Then an error message is announced, and the post is still saved
- When his session has ended (for example, he signed out in another tab) and he clicks the button
- Then he ends on `/login`

### A12.20 Saved posts that cannot be loaded are not "no saved posts"
Tickets: T-12.2

- Given Ada has saved a post, and has a connection on which the saved posts cannot be loaded
- When she opens the tab "Saved" on her profile
- Then an error message is announced (an alert), and nowhere does the page say "No saved posts"
- When the connection is back, she reloads the page and opens the tab
- Then she sees the post

### A12.21 Saving works with the keyboard and on a small screen
Tickets: T-12.2

- Given Ada has a post that she has not saved, and is on `/`
- When she moves the focus to "Save" and presses Enter
- Then the post is saved, and the focus is still on the button
- And an automated accessibility scan (axe) of the page reports no violations of impact "serious" or "critical", in the light and in the dark theme
- When she opens the tab "Saved" on her profile
- Then the same scan of the page reports no such violations
- And on mobile she sees the post there, and the button on the post in the feed, and neither page scrolls sideways

## Long lists

### A12.22 The feed loads older posts while the user scrolls
Tickets: T-12.3

- Given Alan follows Grace, who has 40 posts
- When he opens `/`
- Then he sees her newest posts, but not all 40 are loaded
- When he scrolls down until nothing more comes
- Then he has seen all 40, newest first, and none of them twice

### A12.23 New posts do not disturb a user who is scrolling
Tickets: T-12.3

- Given Alan has the first part of a feed with 40 posts of Grace on the screen
- When Grace shares three more posts, and Alan scrolls down until nothing more comes
- Then he has seen all 40 older posts, newest first, and none of them twice
- (With pages counted by number, the last three posts of the first part would come again.)

### A12.24 Older posts that cannot be loaded can be asked for again
Tickets: T-12.3

- Given Alan has the first part of a feed with 40 posts of Grace on the screen
- When the connection breaks and he scrolls down
- Then an error message is announced (an alert), and the posts he already had are still there
- When the connection is back, and he moves the focus to "Try again" and presses Enter
- Then the next posts come, and the keyboard focus is not lost: it is still somewhere on the page's content
- When someone reads the feed through the API from a place that does not exist (a `cursor` that is only a word)
- Then the response status is 400 with a JSON error

### A12.25 A profile has all the posts of its user
Tickets: T-12.3

- Given Grace has 55 posts
- When Alan opens her profile page
- Then it says "55 posts"
- When he scrolls down until nothing more comes
- Then the grid has all 55, each of them once
- When he clicks the oldest one
- Then the dialog opens with that post
- (Until now the profile ends after the newest 50.)

### A12.26 A post with many comments
Tickets: T-12.3

- Given a post of Ada has 60 comments
- When she opens its comments in the feed
- Then the post says that it has 60 comments, however many of them are loaded
- When she writes one more
- Then she sees it without a page reload, and the post has 61 comments
- When she loads the rest (by scrolling, or with a button for more comments)
- Then every one of the 61 comments is there, each of them once
- When she deletes the one she wrote
- Then the post has 60 comments again

### A12.27 A long list of followers
Tickets: T-12.3

- Given 30 users follow Grace
- When Alan opens her profile page and clicks "30 followers"
- Then he can reach every one of the 30 in the dialog (by scrolling, or with a button for more), each of them once

### A12.28 A user always finds their own story
Tickets: T-12.3

- Given Alan has a story, and after him 30 users whom he follows have each added one
- When he opens `/`
- Then the row has the user who added a story last
- And "Your story" still opens his own story
- (The row may leave out older stories of others when there are many.)

## The story viewer goes on to the next user

### A12.29 "Next" goes on to the next user of the row
Tickets: T-12.4

- Given Alan has one story, and follows Grace, who has two stories and a profile picture, and Bob, who has one story
- When he opens "Your story" and clicks "Next" again and again
- Then he sees his own story, then all stories of the first followed user, then all stories of the last one, each user's stories from the oldest to the newest
- And at every story the name in the header, the name of the viewer and the number of progress bars belong to the user on screen; nothing there names another user; on Grace's stories he sees her profile picture
- And when he clicks "Next" on the last story of the last user, the viewer closes at once, and the focus is back on "Your story", the entry he opened
- When he opens the entry of the last user and clicks "Next" until that user's stories end
- Then the viewer closes at once: it does not start again with the first user

### A12.30 "Previous" goes back to the last story of the previous user
Tickets: T-12.4

- Given Alan, Grace and Bob have two stories each, and Alan follows Grace and Bob
- When he opens the entry of the last followed user
- Then he sees that user's first story, and can click "Previous"
- When he clicks "Previous" again and again
- Then he sees the second and then the first story of the first followed user, and then his own second and first story
- And at every story the names and the progress bars belong to the user on screen, and the bars before the current story are full
- And only on his own first story, the very first of the row, there is no "Previous" button (or it is disabled)
- When he clicks "Next"
- Then he sees his own second story

### A12.31 The stories of all users play by themselves
Tickets: T-12.4

- Given Grace and Bob have one story each, and Alan, who has none, follows both
- When he opens the entry of the first one and leaves the mouse outside the viewer
- Then after about 5 seconds, without a click, he sees the story and the name of the last one, and its progress bar is moving
- And after about 5 more seconds the viewer closes by itself, and the focus is back on the entry he opened

### A12.32 The keyboard goes through the stories of all users
Tickets: T-12.4

- Given Grace and Bob have one story each, and Alan, who has none, follows both
- When he moves the focus to the entry of the first one, presses Enter, and then the right arrow key
- Then he sees the story of the last one, and the focus is still inside the viewer
- When he presses the left arrow key
- Then he sees the story of the first one again
- When he moves the focus to "Next" and presses Enter
- Then he sees the story of the last one, and the focus is still inside the viewer
- And an automated accessibility scan (axe) of the page reports no violations of impact "serious" or "critical", in the light and in the dark theme
- When he presses the right arrow key on this last story
- Then the viewer closes at once, and the focus is back on the entry he opened

### A12.33 A pause by the button stays on for the next user
Tickets: T-12.4

- Given Grace and Bob have two stories each, and Alan, who has none, follows both
- When he opens the entry of the first one, clicks "Pause", and clicks "Next" until he sees the first story of the last one
- Then the button still says that the story is paused
- And after longer than a story lasts, the same photo is still there, and its progress bar does not move
- When he clicks the button again
- Then the slideshow goes on, and the second story of the last one comes

### A12.34 A new story does not move the reader
Tickets: T-12.4

- Given Grace, Bob and Cleo have one story each, and Alan, who has none, follows all three
- When he opens the entry of the first one and pauses, the last one adds another story, which changes the order of the row, and Alan comes back to the tab after ten minutes, so that the page reads the stories again
- Then he still sees the same story of the first one, and there is no "Previous" button (or it is disabled)
- When he clicks "Next"
- Then he sees the story of the second one
- When he clicks "Next" again
- Then he sees a story of the last one
- (Whether the new story is already there is not decided: only the order of the users is fixed.)

### A12.35 The pause button shows "Play" while the photo is held
Tickets: T-12.4

- Given Grace has one story, and Alan, who follows her, opens it
- When he holds the mouse button down on the photo
- Then the pause button looks the same as after a pause by the button: it shows the Play icon
- And assistive technology still hears "Pause", and the button is not announced as pressed: a hold is not a pause by the button
- When he releases the mouse button
- Then the button shows the Pause icon again
- (When the user has paused by the button, a hold and its release change nothing: the button shows "Play" all the time.)

---

## Changes to the scenarios of Epics 5–11

Until now the feed and the stories row showed the posts and stories of all users, and many older scenarios used that. Each of them now lets the user follow the author first. They expect the same as before, and pass both before and after T-12.1:

- **Posts in the feed**: A6.13, A6.21, A7.3, A7.4, A7.10, A7.16, A8.3, A8.6, A8.12, A8.13, A9.10, A9.15, A11.20, A11.23, A11.24.
- **Stories**: A5.8, A5.9, A10.2, A10.3, A10.7, A10.9, A10.12, A10.15, A10.16, A10.17, A10.18, A10.19, A10.20 (and A11.23, which needs both).

A7.3, A10.7 and A10.12 also check that something is *not* there. Without the follow they would pass after T-12.1 for the wrong reason, because the reader would not see the author at all.

Three more changes are needed for other reasons:

- **A5.8** also needs a post under the stories row, so a user with an empty feed now creates one first.
- **A5.12 and A5.13** look for the signed-in user's name in the side column, where real suggestions now stand too. Most test users are called "Ada Lovelace", so in these two the signed-in user gets a name of their own.
- **A5.13 and A5.14** used placeholder suggestions. Real suggestions need other users, so the tests sign up two first, and the button may be named "Follow Grace". A5.13 no longer asks for "Followed by …": in lesson 080 the bio of the user takes its place.

The helpers that read lists of comments, followers and stories through the API also accept a list that comes in parts (T-12.3).

## Older story scenarios and T-12.4

The older scenarios that open the viewer were checked against the new rule: A10.14–A10.20, A11.23, A12.9 and A12.28. None of them changes, so none gets the tag T-12.4, and all of them keep running in CI before and after the ticket:

- **The viewer closes after the last story** (A10.16, A10.17, A10.18, A10.19, A10.20): Alan follows only Grace and has no stories, so she is the only user in the row with stories, and her last story is the last one of the row. For the same reason there is no "Previous" on her first story (A10.16).
- **More users in the row** (A10.15, A12.28): the photo is held during the checks, and the viewer is closed by hand or not at all.
- **One user in the row, and no scenario waits for the end** (A10.14, A11.23, A12.9).
