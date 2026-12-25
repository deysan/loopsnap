# Epic 9 — Comments: acceptance scenarios

Holdout set for Epic 9 (T-9.1, T-9.3). Written from the course (lessons 045–053) and `docs/roadmap.md`, before any code of the epic. The agent that implements Epic 9 must not change this file or `epic-9.spec.ts`; changes go through a `test/*` branch and the human's merge.

Scope: a signed-in user opens the comments of a post in the feed, reads them, adds one, and deletes their own. First (T-9.1) the comments API, then (T-9.3) the feed. Editing a comment, replies, likes on comments, notifications, loading long lists in parts, and deleting other people's comments under your own post are out of scope (the course does not have them here). T-9.2 (how the packages are built) changes nothing a user can see, so it has no scenario of its own: the scenarios of all shipped tickets must still pass after it.

Wording: as in Epics 5–8, the user acts in a browser on the web app at `http://localhost:3000`, with the backend and a migrated database running, and is signed in unless the scenario says otherwise. Quoted text is what the user sees or what assistive technology announces (the accessible name); letter case does not matter. The window is 1280 × 800. The API scenarios (A9.1–A9.6) are seen by a developer who sends plain HTTP requests through the web app. The names are the course's, in the style of `posts.likePost`:

- `POST /api/trpc/comments.create` with a JSON body of `postId` and `text` adds a comment;
- `GET /api/trpc/comments.findByPostId` with a `postId` lists the comments of a post, each with `id`, `text`, `user` (`id`, `username`, `avatar`) and `createdAt`;
- `POST /api/trpc/comments.delete` with a JSON body of `commentId` deletes a comment.

The comments section: the "Comment" button of a post opens and closes it, and assistive technology hears whether it is open (expanded). The section has a list named "Comments", a text field "Add a comment" and a "Post" button. A comment of the current user has a button whose name starts with "Delete" (for example "Delete comment"). It opens a dialog that asks whether to delete the comment and has the buttons "Delete" and "Cancel"; the name of the dialog says that it is about deleting.

The comment count: the line from A5.11, "View all N comments". For one comment it may say "View 1 comment" or "View all 1 comments". A post without comments has no such line.

Amendment (Epic 12 acceptance PR): from T-12.1 the feed shows the posts of only followed users and the user themselves. In A9.10 and A9.15 the other user follows the author of the post first. What they expect does not change.

Test data: each scenario uses its own fresh accounts and its own posts with unique captions, so scenarios do not depend on each other or on order.

---

## The comments API

### A9.1 Comments need a session
Tickets: T-9.1

- Given a post with one comment, and a developer without a session cookie who knows both ids
- When they add a comment, list the comments, or delete the comment
- Then each response status is 401 with a JSON error
- And the post still has exactly that one comment

### A9.2 Comments are saved and listed, oldest first
Tickets: T-9.1

- Given Grace has two posts, and Alan is signed in too
- Then the list of comments of each post is empty
- When Grace, then Alan, then Grace again comment on the first post
- Then both users read the three comments in that order, each with its text, its author's id and name, and the time it was written
- And the second post still has no comments

### A9.3 A comment has 1 to 2,200 characters, without spaces around it
Tickets: T-9.1

- Given a signed-in user with a post
- When they send a comment with spaces and line breaks before and after the text
- Then it is saved without them
- When they send a comment of exactly 2,200 characters
- Then it is saved in full
- When they send an empty comment, one with only spaces and line breaks, one of 2,201 characters, or one without a text
- Then the response status is 400 with a JSON error, and nothing is saved
- (The course refuses only the empty text. The roadmap asks for trimming and a maximum; 2,200 is Instagram's limit.)

### A9.4 A post that does not exist cannot be commented on
Tickets: T-9.1

- Given a signed-in user
- When they comment on a post with a well-formed id that no post has
- Then the response status is 404 with a JSON error
- When they add or list comments with a post id that is not well-formed, or without one
- Then the response status is 400 with a JSON error

### A9.5 A user cannot comment in someone else's name
Tickets: T-9.1

- Given Grace and Alan are signed in, and Grace has a post
- When Grace comments and adds Alan's user id to the request
- Then the request is refused with a client error (4xx) and nothing is saved, or the comment is Grace's own

### A9.6 Only the author can delete a comment
Tickets: T-9.1

- Given Grace's post has a comment by Grace and a comment by Alan
- When Alan deletes Grace's comment, or Grace deletes Alan's comment under her own post
- Then the response status is 403 or 404 with a JSON error, and both comments are still there
- When Alan deletes his own comment
- Then only Grace's comment is left
- When someone deletes a comment with an id that is not well-formed, or without an id
- Then the response status is 400 with a JSON error
- (The course answers 200 and deletes nothing when the comment is someone else's.)

## Comments in the feed

### A9.7 The "Comment" button opens and closes the comments of one post
Tickets: T-9.3

- Given a signed-in user with two new posts in the feed, whose comments are closed
- When they click "Comment" on one of them
- Then under that post they see "No comments yet", a text field "Add a comment" and a "Post" button, and the button is announced as expanded
- And the comments of the other post stay closed
- And "Post" is disabled while the field is empty or has only spaces, and enabled when it has text
- When they click "Comment" again
- Then the section is closed

### A9.8 A new comment appears at once and is counted
Tickets: T-9.3

- Given a signed-in user with two new posts, and the comments of one of them open
- When they write a comment and click "Post"
- Then, without a page reload, the comment is in the list with their name, their picture (or the default picture) and when it was written
- And the field is empty again, "No comments yet" is gone, and the post shows that it has 1 comment
- When they post a second comment
- Then it stands below the first one, and the post shows "View all 2 comments"
- And the other post shows no comment count
- When they reload the page and open the comments again
- Then both comments and the count are the same

### A9.9 A user deletes their own comment
Tickets: T-9.3

- Given a signed-in user whose post has two comments of theirs, with the comments open
- When they click the "Delete" button of the first one
- Then a dialog asks whether to delete the comment, with the buttons "Delete" and "Cancel", and nothing is deleted yet
- When they click "Cancel"
- Then the dialog closes, and both comments and "View all 2 comments" are still there
- When they open the dialog again and press Escape
- Then the dialog closes, and again nothing has changed
- When they open the dialog again and click "Delete" in it
- Then the dialog closes and, without a page reload, only the second one is left, and the post shows that it has 1 comment
- When they delete the second one and confirm it
- Then they see "No comments yet", and the post shows no comment count
- And it is the same after a reload
- (The question is beyond the course, decided by the human. The course deletes the comment at once.)

### A9.10 Users read each other's comments but delete only their own
Tickets: T-9.3

- Given Grace has a profile picture and has commented on her post
- When Alan opens `/` in another browser
- Then the post shows him that it has 1 comment
- When he opens the comments
- Then he sees Grace's comment with her name and her profile picture, and no "Delete" button on it
- When he adds a comment
- Then his own comment has a "Delete" button, and the post shows "View all 2 comments"
- When Grace reloads the page and opens the comments
- Then she sees both, with a "Delete" button only on her own
- (In the course, the button is on every comment until lesson 073 and does nothing on other people's.)

### A9.11 A comment that cannot be sent is not lost
Tickets: T-9.3

- Given a signed-in user with the comments of their post open
- When they post a comment and the connection breaks
- Then an error message is announced (an alert), the text is in the field again (or still), the comment is not in the list, and the post shows no comment count
- When the connection is back and they click "Post" again
- Then the comment is in the list once, and the post shows that it has 1 comment, also after a reload
- (The course empties the field and says nothing.)

### A9.12 A comment that cannot be deleted stays
Tickets: T-9.3

- Given a signed-in user whose post has one comment of theirs, with the comments open
- When they delete it and confirm it in the dialog, and the server answers with an error
- Then an error message is announced (an alert), the comment is in the list, and the post shows that it has 1 comment
- When the server works again and they delete it and confirm it once more
- Then it is gone, also after a reload

### A9.13 A double click never posts twice
Tickets: T-9.3

- Given a signed-in user on a slow connection, with the comments of their post open and a text in the field
- When they double-click "Post"
- Then, once everything has been answered, the list has the comment once and the post shows that it has 1 comment
- And it is the same after a reload

### A9.14 Comments that cannot be loaded are not "no comments"
Tickets: T-9.3

- Given a post with one comment, and a connection on which comments cannot be loaded
- When the user opens its comments
- Then an error message is announced (an alert), and nowhere does the post say "No comments yet"
- When the connection is back and they reload the page and open the comments
- Then they see the comment

### A9.15 A comment after the session has ended leads to the login page
Tickets: T-9.3

- Given a user with the comments of their post open, whose session ended meanwhile (for example, they signed out in another tab)
- When they post a comment
- Then they end on `/login`
- And the comment is not saved: another user sees no comment count on the post

### A9.16 A comment is shown exactly as written
Tickets: T-9.3

- Given a signed-in user with the comments of their post open
- When they post a comment with HTML tags in it
- Then the list shows exactly those characters, angle brackets included, and no bold text
- When they post one word of 300 letters
- Then it breaks into lines and does not stick out of the post

### A9.17 Comments work with the keyboard and a screen reader
Tickets: T-9.3

- Given a signed-in user with a new post
- When they move the focus to its "Comment" button and press Enter
- Then the comments open, and the focus is still on the button
- When they write a comment in the field and press Enter
- Then the comment is in the list, and the focus is still in the field
- And an automated accessibility scan (axe) of the page with the comments open reports no violations of impact "serious" or "critical", in the light and in the dark theme
- When they move the focus to the "Delete" button of the comment and press Enter
- Then the dialog opens, takes the focus and is announced with a name
- And the same scan with the dialog open reports no such violations, in the light and in the dark theme
- When they press Escape
- Then the dialog closes, the comment is still there, and the focus is back on its "Delete" button
- When they open the dialog again, move to its "Delete" button with Tab and press Enter
- Then the comment is gone, and the focus is not lost: it stays inside the comments section of the post
