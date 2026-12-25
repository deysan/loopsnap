# Epic 8 — Likes: acceptance scenarios

Holdout set for Epic 8 (T-8.1, T-8.2). Written from the course (lessons 041–044) and `docs/roadmap.md`, before any code of the epic. The agent that implements Epic 8 must not change this file or `epic-8.spec.ts`; changes go through a `test/*` branch and the human's merge.

Scope: a signed-in user likes a post with the heart button and takes the like back with the same button. Each post shows how many users like it and whether the current user is one of them. First (T-8.1) the posts API gets this, then (T-8.2) the feed. A list of the users who liked a post, likes on comments, and notifications are out of scope (the course does not have them here). Lesson 044 (shared types) changes nothing a user can see, so it has no scenario.

Wording: as in Epics 5–7, the user acts in a browser on the web app at `http://localhost:3000`, with the backend and a migrated database running, and is signed in unless the scenario says otherwise. Quoted text is what the user sees or what assistive technology announces (the accessible name); letter case does not matter. The window is 1280 × 800. The API scenarios (A8.1–A8.6) are seen by a developer who sends plain HTTP requests through the web app: `GET /api/trpc/posts.findAll` reads the feed, where each post has `likes` (a number) and `isLiked` (true or false, for the user who asks), and `POST /api/trpc/posts.likePost` with a JSON body of `postId` likes the post, or takes the like back if the user already likes it. The names are the course's.

Liked and not liked: the button of a post that the user does not like is named "Like". On a post they like, assistive technology hears the difference: the button is announced as pressed, or its name is "Unlike". Sighted users see it too (the course fills the heart with red).

Amendment (Epic 12 acceptance PR): from T-12.1 the feed shows the posts of only followed users and the user themselves. In A8.3, A8.6, A8.12 and A8.13 the other user follows the author of the post first. What they expect does not change.

Test data: each scenario uses its own fresh accounts and its own posts with unique captions, so scenarios do not depend on each other or on order.

---

## The likes API

### A8.1 Liking needs a session
Tickets: T-8.1

- Given a post, and a developer without a session cookie who knows its id
- When they send a like for it
- Then the response status is 401 with a JSON error
- And the post still has 0 likes

### A8.2 A like is saved, and a second one takes it back
Tickets: T-8.1

- Given a user with a new post, which has 0 likes and is not liked by them
- When they like it
- Then the feed they read shows the post with 1 like, liked by them
- When they send the same request again
- Then the post has 0 likes and is not liked by them
- When they send it a third time
- Then it has 1 like again

### A8.3 Likes are counted per user
Tickets: T-8.1

- Given Grace has two posts, and Alan is signed in too
- When Grace likes her first post
- Then Alan reads that post with 1 like, not liked by him
- When Alan likes it too
- Then both read it with 2 likes, liked by them
- When Grace takes her like back
- Then Grace reads it with 1 like, not liked by her, and Alan reads it with 1 like, still liked by him
- And the second post has 0 likes all the time

### A8.4 Many requests at once never count one user twice
Tickets: T-8.1

- Given a post that nobody likes
- When the same user sends ten like requests for it at the same moment
- Then no answer is a server error (5xx)
- And the post has 0 or 1 likes, never more, and "liked by them" agrees with the number
- When they send one more request
- Then the state changes to the other one: 0 becomes 1, or 1 becomes 0

### A8.5 A post that does not exist cannot be liked
Tickets: T-8.1

- Given a signed-in user
- When they like a post with a well-formed id that no post has
- Then the response status is 404 with a JSON error
- When they send a like with an id that is not well-formed, or without an id
- Then the response status is 400 with a JSON error

### A8.6 A user cannot like in someone else's name
Tickets: T-8.1

- Given Grace and Alan are signed in, and there is a post that nobody likes
- When Grace likes it and adds Alan's user id to the request
- Then the request is refused with a client error (4xx) and the post has 0 likes, or the like is Grace's own
- And Alan never reads the post as liked by him

## Likes in the feed

### A8.7 Liking a post fills the heart and adds one like
Tickets: T-8.2

- Given a signed-in user with two new posts in the feed, each with "0 likes" and a "Like" button that is not pressed
- When they click "Like" on one of them (users can like their own posts, as in the course)
- Then, without a page reload, the button changes to liked and looks different, and the post shows "1 like"
- And the other post still shows "0 likes" and is not liked
- When they reload the page
- Then the post is still liked and shows "1 like"

### A8.8 Clicking again takes the like back
Tickets: T-8.2

- Given a signed-in user with a post they like
- When they click the button again
- Then, without a page reload, the post is not liked, the button looks as it did before the like, and the post shows "0 likes"
- And it is the same after a reload

### A8.9 The heart answers at once, even on a slow connection
Tickets: T-8.2

- Given a signed-in user on a connection where the server has not answered yet
- When they click "Like"
- Then the post is liked and shows "1 like" before the answer comes
- When the answer comes
- Then nothing changes on the post, and it is the same after a reload

### A8.10 A like that fails is taken back
Tickets: T-8.2

- Given a signed-in user on `/`, with a post they do not like
- When they click "Like" and the connection breaks before the server answers
- Then the post first shows as liked, and then goes back to not liked and "0 likes" (an error message may appear), and the feed stays on the page
- When the connection is back and they click "Like" again
- Then the post is liked and shows "1 like", also after a reload
- When they take the like back, but the server answers with an error
- Then the post goes back to liked and "1 like", also after a reload
- (The course has no way back: the heart would stay wrong until a reload.)

### A8.11 A double click never counts twice
Tickets: T-8.2

- Given a signed-in user with a post that nobody likes
- When they double-click "Like"
- Then, once everything has been answered, the post shows either "1 like" and is liked, or "0 likes" and is not liked
- And a reload shows the same

### A8.12 Every user sees the likes of the others
Tickets: T-8.2

- Given Grace likes her post, and Alan opens `/` in another browser
- Then Alan sees "1 like" on it, and it is not liked by him
- When Grace takes her like back while Alan's page stays open, and then Alan clicks "Like"
- Then Alan's page ends with "1 like" and liked, without a reload: his own like, and no longer Grace's
- When Grace, whose page also stayed open and shows "0 likes", clicks "Like"
- Then her page ends with "2 likes", without a reload
- (After every like the feed is read again, so the numbers catch up with what others did.)

### A8.13 A like after the session has ended leads to the login page
Tickets: T-8.2

- Given a user with the feed open, whose session ended meanwhile (for example, they signed out in another tab)
- When they click "Like" on a post
- Then they end on `/login`
- And the post has no like from them: another user reads it with "0 likes"

### A8.14 Likes work with the keyboard and a screen reader
Tickets: T-8.2

- Given a signed-in user with a post that nobody likes
- When they move the focus to its "Like" button and press Enter
- Then the post is liked, and the focus is still on the button
- And an automated accessibility scan (axe) of the page reports no violations of impact "serious" or "critical", in the light and in the dark theme
- When they press Space
- Then the post is not liked, and the focus is still on the button

---

## Change to an acceptance helper

`picturePath` in `helpers/avatar.ts` (used by the Epic 7 scenarios) read a picture that had not started to load as the address `/`. A scenario that waits for "another picture than before" could then pass or fail for the wrong reason. It now waits until the picture has an address. What the Epic 7 scenarios expect does not change.
