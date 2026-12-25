# Epic 11 — Followers and profiles: acceptance scenarios

Holdout set for Epic 11 (T-11.1 … T-11.7). Written from the course (lessons 060–079) and `docs/roadmap.md`, before any code of the epic. The agent that implements Epic 11 must not change this file or `epic-11.spec.ts`; changes go through a `test/*` branch and the human's merge.

Scope: every user gets a profile page with their picture, name, bio, website, numbers and posts. Users follow each other from the profile or from the lists of followers, open a post of a profile in a dialog, edit their own profile, and reach a profile from everywhere a user appears. Out of scope: suggested users with real data, and a feed and stories from followed users only (T-12.1); saved posts (T-12.2: the "Saved" tab is there but empty); private accounts, follow requests, blocking, notifications and changing the email address (the course does not have them).

Wording: as in Epics 5–10, the user acts in a browser on the web app at `http://localhost:3000`, with the backend and a migrated database running, and is signed in unless the scenario says otherwise. Quoted text is what the user sees or what assistive technology announces (the accessible name); letter case does not matter. "Mobile" is a 390 × 844 window, any other window is 1280 × 800. The API scenarios (A11.1–A11.6) are seen by a developer who sends plain HTTP requests through the web app. The names are the course's, in the style of `comments.create`:

- `POST /api/trpc/users.follow` and `POST /api/trpc/users.unfollow` with a JSON body of `userId`, the user to follow or to stop following;
- `GET /api/trpc/users.getFollowers` and `GET /api/trpc/users.getFollowing` with a `userId` list the users who follow that user, and the users whom that user follows, each with at least `id` and `name`;
- `GET /api/trpc/users.getUserProfile` with a `userId` answers with `id`, `name`, `image`, `bio`, `website`, `followerCount`, `followingCount`, `postCount` and `isFollowing` (whether the user who asks follows this user);
- `POST /api/trpc/users.updateProfile` with a JSON body of `name`, `bio` and `website`, each optional, changes the profile of the user who asks.

The profile page: its address is `/users/` and the user's id. In the main area it has, from top to bottom:

- the user's picture (or the default picture), the first picture of the main area, and their name as the main heading;
- on someone else's profile a button "Follow", or "Following" (or "Unfollow") when the current user already follows them; the name may go on, like "Follow Grace". On the user's own profile "Edit profile" instead, as a button or inside a menu whose button is named "Settings" (or "Options");
- the numbers, each with the number first: "2 posts", "1 follower" (or "1 followers"), "0 following". The last two are buttons that open the lists;
- the bio and the website, if the user has them;
- the tabs "Posts" and "Saved". Under "Posts", each post is a button (or link) with its photo, whose name contains the caption.

The post dialog: a dialog whose name contains "post" (for example "Grace's post"). It has the photo, the author, the caption, the date, the heart and the number of likes as in Epic 8, the comments as in Epic 9 (always open: the list "Comments", the field "Add a comment", the "Post" button, "Delete" on the user's own comments with the same question), and a "Close" button.

The edit dialog: named "Edit profile", with the fields "Name", "Bio" and "Website" and the buttons "Save" and "Cancel".

The lists: a dialog named "Followers" or "Following" with a list of users. Each entry has the user's picture, name and bio, and a button "Follow", or "Unfollow" (or "Following").

Amendment (Epic 12 acceptance PR): from T-12.1 the feed and the stories row show only followed users and the user themselves. In A11.20, A11.23 and A11.24 Alan follows Grace first. What they expect does not change.

Test data: each scenario uses its own fresh accounts and its own posts with unique captions, so scenarios do not depend on each other or on order.

---

## The users API

### A11.1 Following needs a session
Tickets: T-11.1

- Given Alan follows Grace, and a developer has no session cookie but knows their ids
- When the developer follows or unfollows Grace, or reads her followers or the users she follows
- Then each response status is 401 with a JSON error
- And Grace still has exactly one follower, Alan

### A11.2 A follow has a direction
Tickets: T-11.1

- Given Grace, Alan and Bob, who follow nobody
- When Alan follows Grace, and Bob follows Grace
- Then everybody reads the same: Grace's followers are Alan and Bob, with their ids and names, and she follows nobody
- And Alan follows only Grace, and has no followers
- When Grace follows Alan back, and Bob unfollows Grace
- Then Grace's only follower is Alan, she follows only Alan, and Bob follows nobody
- And no list contains anybody's email address

### A11.3 Follows that make no sense are refused
Tickets: T-11.1

- Given Grace and Alan are signed in
- When Alan follows himself
- Then the response status is 400 with a JSON error
- When he follows Grace twice
- Then the second response status is 409 with a JSON error, and Grace has him as a follower once
- When he unfollows her twice
- Then the second request is refused with a client error (400, 404 or 409), and Grace has no followers
- When he follows a user id that nobody has
- Then the response status is 404 with a JSON error
- When he follows or unfollows without a user id, or with one that is not a text
- Then the response status is 400 with a JSON error
- (The course answers all of this with a plain error, which becomes a 500.)

### A11.4 Many requests at once, or a request in someone else's name
Tickets: T-11.1

- Given Grace, Alan and Bob are signed in
- When Alan sends ten requests to follow Grace at the same moment
- Then exactly one succeeds, no answer is a server error (5xx), and Grace has one follower
- When Alan follows Bob and adds Grace's user id to the request as the follower
- Then the request is refused with a client error (4xx) and nothing is saved, or the follow is Alan's own
- And Grace follows nobody

### A11.5 A profile has the right numbers for the user who asks
Tickets: T-11.2

- Given Grace has two posts, Alan follows her, and she follows nobody
- When Alan reads her profile
- Then it has her id and name, no bio and no website, 2 posts, 1 follower and 0 following, and says that he follows her
- When Bob reads it
- Then the numbers are the same, and it says that he does not follow her
- When Grace reads Alan's profile
- Then it has 0 posts, 0 followers and 1 following, and says that she does not follow him
- And no profile contains an email address
- When someone reads a profile with a user id that nobody has
- Then the response status is 404 with a JSON error
- When a developer without a session cookie reads Grace's profile
- Then the response status is 401 with a JSON error

### A11.6 The server checks a changed profile
Tickets: T-11.6

- Given Grace has a name, a bio and a website
- When she sends only a new bio of exactly 150 characters
- Then the bio is saved, and her name and website stay the same
- When she sends a bio of 151 characters, a name that is empty or has only spaces, or a website that is not a web address (`not a website`, `javascript:alert(1)`)
- Then the response status is 400 with a JSON error, and nothing has changed
- When she sends a new bio and adds Alan's user id to the request
- Then the request is refused with a client error (4xx), or it changes her own profile; Alan's profile stays the same
- When a developer without a session cookie sends a change
- Then the response status is 401 with a JSON error
- (150 characters is the limit the course shows in its form. The website becomes a link on a page that others open, so only `http` and `https` addresses are safe.)

## The profile page

### A11.7 A profile shows who the user is
Tickets: T-11.3

- Given Grace has a profile picture and two posts, and Alan follows her
- When Bob opens her profile page
- Then he sees her picture, her name as the main heading, "2 posts", "1 follower", "0 following" and a "Follow" button
- And her email address is nowhere on the page
- When he opens Alan's profile page
- Then he sees the default picture, Alan's name, "0 posts", "0 followers" and "1 following"

### A11.8 A user follows and unfollows from the profile
Tickets: T-11.3

- Given Alan is on Grace's profile page and does not follow her
- When he clicks "Follow"
- Then, without a page reload, the button says that he follows her, and she has "1 follower"
- And it is the same after a reload
- When he clicks the button again
- Then, without a page reload, it says "Follow" again, and she has "0 followers"
- And it is the same after a reload

### A11.9 Nobody can follow themselves
Tickets: T-11.3

- Given a signed-in user
- When they open their own profile page
- Then they see their name and numbers, and no "Follow" button
- (The course removes the button only in lesson 077. The server refuses such a follow from T-11.1 on, so the button would never work.)

### A11.10 A follow that fails is not shown as done
Tickets: T-11.3

- Given Alan is on Grace's profile page and does not follow her
- When he clicks "Follow" and the connection breaks
- Then an error message is announced (an alert), the button says "Follow", and she has "0 followers"
- When the connection is back and he clicks "Follow" again
- Then he follows her, and she has "1 follower"
- When he clicks the button to unfollow her and the server answers with an error
- Then an error message is announced, the button says that he follows her, and she has "1 follower", also after a reload
- (The course says nothing.)

### A11.11 A double click on "Follow" leaves no mess
Tickets: T-11.3

- Given Alan is on Grace's profile page, on a slow connection, and does not follow her
- When he double-clicks "Follow"
- Then, once everything has been answered, either he follows her and she has "1 follower", or he does not and she has "0 followers"
- And no error message is announced, and a reload shows the same

### A11.12 Profiles that cannot be shown
Tickets: T-11.3

- Given a signed-in user
- When they open the profile page of a user id that nobody has
- Then the page says that the user (or the profile, or the page) was not found, and shows no "Follow" button and no numbers
- When a visitor without a session opens Grace's profile page
- Then they end on `/login`
- When Alan is on Grace's profile page, his session ends (for example, he signs out in another tab), and he clicks "Follow"
- Then he ends on `/login`, and Grace has no followers

## Posts on the profile

### A11.13 The profile shows the user's own posts in a grid
Tickets: T-11.4

- Given Grace has four posts, one of them with 2 likes and 3 comments, and Alan has a post too
- When Alan opens Grace's profile page
- Then the tab "Posts" is selected, and he sees her four posts, newest first: three in the first row and the oldest in the second
- And every photo loads, and his own post is not there
- When he rests the mouse on the post with likes and comments
- Then it shows the numbers 2 and 3

### A11.14 Empty tabs say so
Tickets: T-11.4

- Given a new user without posts
- When they open their profile page
- Then under "Posts" they read "No posts yet"
- When they click the tab "Saved"
- Then that tab is selected, and they read "No saved posts" instead
- When they go back to "Posts" with the left arrow key
- Then they read "No posts yet" again
- (Real saved posts come with T-12.2, and so does the question who sees this tab on someone else's profile.)

### A11.15 Posts that cannot be loaded are not "no posts"
Tickets: T-11.4

- Given Grace has a post, and Alan has a connection on which posts cannot be loaded
- When he opens her profile page
- Then an error message is announced (an alert), and nowhere does the page say "No posts yet"
- When the connection is back and he reloads the page
- Then he sees her post

### A11.16 The profile is accessible and fits a small screen
Tickets: T-11.4

- Given Grace has a post, and Alan is on her profile page
- Then an automated accessibility scan (axe) of the page reports no violations of impact "serious" or "critical", in the light and in the dark theme
- When he moves the focus to "Follow" and presses Enter
- Then he follows her, and the focus is still on the button
- And on mobile her name, the numbers, the button and the post are there, and the page does not scroll sideways, also when her name is one word of 60 letters

## The post dialog

### A11.17 A post of the profile opens in a dialog
Tickets: T-11.5

- Given Grace has two posts, one of them with a comment by Alan, and Alan is on her profile page
- When he clicks the post with the comment
- Then a dialog opens with its photo, Grace's name, the caption, the year of the date, "0 likes" and his comment
- When he clicks "Close"
- Then the dialog closes, and he is still on her profile page
- When he clicks the other post
- Then the dialog shows that post's photo and caption, and "No comments yet"
- When he presses Escape
- Then the dialog closes

### A11.18 Likes in the dialog
Tickets: T-11.5

- Given Alan has opened a post of Grace that nobody likes
- When he clicks "Like"
- Then, without a page reload, the post is liked and shows "1 like"
- When he closes the dialog and rests the mouse on the post in the grid
- Then it shows 1 like there too
- When he reloads the page and opens the post again
- Then it is liked and shows "1 like"
- When he clicks the button again
- Then it is not liked and shows "0 likes"
- (In the course, the heart in the dialog first did not change until a reload.)

### A11.19 Comments in the dialog
Tickets: T-11.5

- Given Grace's post has a comment by her, and Alan has opened it from her profile page
- Then he sees her comment, without a "Delete" button, and "Post" is disabled while the field is empty
- When he writes a comment and clicks "Post"
- Then, without a page reload, it stands below hers with his name, and the field is empty
- When he closes the dialog and rests the mouse on the post in the grid
- Then it shows 2 comments
- When he opens the post again, clicks "Delete" on his comment and confirms the question
- Then only Grace's comment is left, and the post dialog is still open
- And it is the same after a reload

### A11.20 A like that fails is taken back, and the user is told
Tickets: T-11.5

- Given Alan has opened a post of Grace that nobody likes from her profile page
- When he clicks "Like" and the server answers with an error
- Then an error message is announced (an alert), and the post is not liked and shows "0 likes"
- When he does the same with the post in the feed on `/`
- Then again an error message is announced, and the post is not liked and shows "0 likes"
- When the server works again and he clicks "Like"
- Then the post is liked and shows "1 like"
- (Until now the heart in the feed only went back without a word, see A8.10.)

### A11.21 A feed that is read again does not confuse a like that is still on its way
Tickets: T-11.5

- Given a user with two posts in the feed that nobody likes
- When they click "Like" on the first one and the server does not answer yet, and meanwhile they like the second one, which the server saves
- Then both posts are liked and show "1 like"
- When the server then answers the first like with an error
- Then the first post is not liked and shows "0 likes", without a reload, and the second is still liked with "1 like"

### A11.22 The post dialog works with the keyboard and on a small screen
Tickets: T-11.5

- Given Grace's post has a comment by Alan, and Alan is on her profile page
- When he moves the focus to the post and presses Enter
- Then the dialog opens, takes the focus and is announced with a name
- And an automated accessibility scan (axe) of the page reports no violations of impact "serious" or "critical", in the light and in the dark theme
- When he opens the question before deleting his comment and presses Escape
- Then only the question closes: the post dialog is still open, with his comment
- When he presses Escape again
- Then the dialog closes, and the focus is back on the post in the grid
- And on mobile the dialog fits the screen, and he can reach the heart and write a comment

## Ways to a profile, and editing it

### A11.23 Every name leads to the profile
Tickets: T-11.6

- Given Grace has a post with a comment by Bob, and stories, and Alan is on `/`
- When he clicks Grace's name on the post, Bob's name on the comment, Grace's name in the story viewer, or his own name in the profile card
- Then each time he is on the profile page of that user, without a page reload, and no dialog is open
- When he clicks a link named "Home" (or with the name of the app) on a profile page
- Then he is on `/` again
- When he opens Grace's post from her profile page and clicks Bob's name on the comment
- Then the dialog is closed, and he is on Bob's profile page
- When he goes back in the browser
- Then he is on Grace's profile page

### A11.24 The feed and the profile agree
Tickets: T-11.6

- Given Alan is on `/`, where Grace's post has "0 likes" and no comments
- When he clicks her name, opens the post on her profile page, likes it, adds a comment, closes the dialog and clicks the "Home" link (A11.23)
- Then, without a page reload, the post in the feed is liked and shows "1 like" and that it has 1 comment

### A11.25 The comment count opens the comments
Tickets: T-11.6

- Given a post with two comments in the feed, whose comments are closed
- When the user clicks "View all 2 comments"
- Then the comments of the post open, and the "Comment" button is announced as expanded
- (Lesson 075. Until now only the "Comment" button does this.)

### A11.26 A user edits their profile
Tickets: T-11.6

- Given Grace has a post and is on her profile page, which shows no bio and no website
- When she opens "Edit profile"
- Then the dialog has her name in "Name", and "Bio" and "Website" are empty
- When she writes a bio, she sees how many of the 150 characters she has used (for example "5/150")
- When she changes the name, writes a bio with HTML tags in it and the address of a website, and clicks "Save"
- Then the dialog closes and, without a page reload, the page shows the new name as its heading, the bio with exactly those characters, and the website as a link
- When she clicks the website
- Then it opens in a new tab, and her profile page stays open
- When she opens `/`
- Then the profile card and her post have the new name
- When Alan opens her profile page
- Then he sees the new name, the bio and the website, and nothing that edits the profile
- When she empties "Bio" and "Website" and saves
- Then both are gone from the page, also after a reload
- (The course offers "Edit profile" on everybody's profile.)

### A11.27 Wrong input is not saved
Tickets: T-11.6

- Given Grace has a bio, and has opened "Edit profile"
- When she empties "Name", or writes `not a website` or `javascript:alert(1)` into "Website", and clicks "Save"
- Then the dialog stays open, and that field is announced as invalid
- When she writes 151 characters into "Bio"
- Then the field takes only 150 of them, or "Save" is refused and the field is announced as invalid
- When she clicks "Cancel" and opens the dialog again
- Then the fields have her saved name, bio and website again, and nothing has changed on her profile

### A11.28 Changes that cannot be saved are not lost
Tickets: T-11.6

- Given Grace has written a new bio in the dialog
- When she clicks "Save" and the server answers with an error
- Then an error message is announced (an alert), the dialog stays open, and the new bio is still in the field
- When the server works again and she clicks "Save" once more
- Then the dialog closes, and the page shows the new bio
- (The course closes the dialog at once and says nothing.)

### A11.29 The edit dialog is accessible and fits a small screen
Tickets: T-11.6

- Given Grace is on her profile page
- When she opens "Edit profile"
- Then the focus is inside the dialog
- And an automated accessibility scan (axe) of the page reports no violations of impact "serious" or "critical", in the light and in the dark theme
- When she presses Escape
- Then the dialog closes, and the same scan of the page reports no such violations
- And on mobile the dialog fits the screen, and "Save" can be reached

## Followers and following

### A11.30 The lists show who follows whom
Tickets: T-11.7

- Given Grace has a profile picture and a bio, Alan and Bob follow her, and she follows Alan
- When Bob opens her profile page and clicks "2 followers"
- Then a dialog named "Followers" lists exactly Alan and Bob; Alan has a "Follow" button, and Bob himself has none
- When he closes it and clicks "1 following"
- Then a dialog named "Following" lists exactly Alan
- When he closes it and opens the "Following" list on Alan's profile page
- Then it lists exactly Grace, with her picture and her bio, and a button that says that he follows her
- When he clicks her name
- Then the dialog is closed, and he is on her profile page
- When he opens the followers of his own profile, who has none
- Then he reads "No followers yet"

### A11.31 A user follows and unfollows from the lists
Tickets: T-11.7

- Given Alan and Bob follow Grace, and Bob has opened her followers
- When he clicks "Follow" on Alan
- Then, without a page reload, the button on Alan's entry says that he follows him, and the list still has both
- When he opens his own profile page
- Then it has "2 following"
- When he opens that list and unfollows Alan there
- Then, without a page reload, Alan's entry is gone or offers "Follow" again
- When he closes the list
- Then his profile has "1 following", and the list, opened again, has only Grace

### A11.32 A list that fails says so
Tickets: T-11.7

- Given Alan follows Grace, and Bob is on her profile page, on a connection on which the lists cannot be loaded
- When he clicks "1 follower"
- Then an error message is announced (an alert), and nowhere does it say "No followers yet"
- When the connection is back and he reloads the page and opens the list
- Then he sees Alan
- When he clicks "Follow" on Alan and the server answers with an error
- Then an error message is announced, and the button says "Follow"

### A11.33 Following somebody, from the first click to the feed
Tickets: T-11.7

- Given Grace has a post, and Alan follows nobody
- When Alan opens her profile page and clicks "Follow"
- Then her profile has "1 follower"
- When he opens his own profile page from the profile card on `/`
- Then it has "1 following"
- When he goes to `/`
- Then the feed has Grace's post
- When Grace opens her profile page and clicks "1 follower"
- Then she sees Alan
- (The "Done when" of the roadmap. Until T-12.1 the feed shows the posts of all users, so the last step gets its full meaning there.)

### A11.34 The lists are accessible and fit a small screen
Tickets: T-11.7

- Given Alan follows Grace, and Bob is on her profile page
- When he moves the focus to "1 follower" and presses Enter
- Then the dialog opens and takes the focus
- And an automated accessibility scan (axe) of the page reports no violations of impact "serious" or "critical", in the light and in the dark theme
- When he moves the focus to "Follow" on Alan and presses Enter
- Then he follows Alan, and the focus is still inside the dialog
- When he presses Escape
- Then the dialog closes, and the focus is back on "1 follower"
- And on mobile the dialog fits the screen
