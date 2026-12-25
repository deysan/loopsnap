# Epic 5 — Dashboard UI (mock data): acceptance scenarios

Holdout set for Epic 5 (T-5.1, T-5.2, T-5.3). Written from the course (lessons 020–025) and `docs/roadmap.md`, before any code of the epic. The agent that implements Epic 5 must not change this file or `epic-5.spec.ts`; changes go through a `test/*` branch and the human's merge.

Scope: the home page `/` becomes the dashboard. A main column holds a stories row and a feed of post cards; a side column holds the signed-in user's profile card (with the theme switcher and sign-out) and a list of suggested users. Stories, posts and suggestions are placeholder data in this epic: no scenario expects a particular name, picture or count from them, and no button other than the theme switcher and sign-out has to do anything yet (liking, commenting and following come in later epics). The profile card is the exception: it shows the real signed-in user.

Wording: the user acts in a browser on the web app at `http://localhost:3000`, with the backend and a migrated database running, and is signed in unless the scenario says otherwise (the page protection from Epic 4 still holds and is not repeated here). Quoted text is what the user sees or what assistive technology announces (the accessible name); letter case does not matter. "Desktop" is a 1280 × 800 window, "mobile" a 390 × 844 window. "Dark" and "light" mean what the user sees: a dark page background with light text, or the reverse.

Amendment (Epic 6 acceptance PR): A5.2, A5.10, A5.14 and A5.15 need posts in the feed. Once T-6.6 shows real posts, their tests create posts through the "Create new post" dialog when the feed has too few; while the feed is placeholder data nothing is created. See A5.10 and A5.11 for the two changed expectations.

Amendment (Epic 10 acceptance PR): A5.8 and A5.9 need at least 6 entries in the stories row. Once T-10.2 shows real stories, their tests first let new users add stories when the row has too few; while the row is placeholder data nothing is created. What the two scenarios expect does not change; "Your story" counts as an entry.

Amendment (Epic 12 acceptance PR): from T-12.1 the stories row and the feed show only followed users and the user themselves, and the suggestions are real users. In A5.8 and A5.9 the user follows the new users who add stories, and A5.8 creates a post when the feed is empty. A5.13 and A5.14 sign up two other users first, who can be suggested; the button may be named "Follow Grace". A5.13 no longer asks for "Followed by …" (see there). In A5.12 and A5.13 the signed-in user has a name that nobody else has, because other test users called `Ada Lovelace` can now be suggested in the same column.

Test data: each scenario that signs in uses its own fresh account (name `Ada Lovelace`, in A5.12 and A5.13 `Ada Lovelace <random>`, and a fresh email such as `ada+<random>@example.com`), created through sign-up.

---

### A5.1 The dashboard has a main column and a side column
Tickets: T-5.1

- Given a signed-in user on desktop
- When they open `/`
- Then they see the main content area and, to its right, a side column (a complementary region)
- And the page content is centred and does not stretch to the full width of a wide window

### A5.2 The side column stays in view while the feed scrolls
Tickets: T-5.2

- Given a signed-in user on desktop on `/`, where the feed is taller than the window
- When they scroll far down the feed
- Then the side column is still visible at the top of the window

### A5.3 The user can switch to the dark theme
Tickets: T-5.1

- Given a signed-in user on `/` whose system prefers light
- When they open the "Toggle theme" control
- Then a menu offers "Light", "Dark" and "System"
- When they choose "Dark"
- Then the whole page turns dark at once, the cards included, without a page reload
- When they open the control again and choose "Light"
- Then the page turns light again

### A5.4 The chosen theme is remembered
Tickets: T-5.1

- Given a signed-in user who chose "Dark" (A5.3) while their system prefers light
- When they reload the page, or open `/` in a new tab of the same browser
- Then the page is dark
- When they choose "Light" and reload
- Then the page is light

### A5.5 By default the theme follows the system
Tickets: T-5.1

- Given a signed-in user who never chose a theme, with the system set to dark
- When they open `/`
- Then the page is dark
- When the system switches to light while the page is open
- Then the page turns light without a reload
- And after the user chooses "Dark" and then "System", the page again follows the system

### A5.6 Loading the page in the dark theme causes no errors
Tickets: T-5.1

- Given a signed-in user whose system prefers dark (or who chose "Dark")
- When they open `/` and reload it
- Then the browser console shows no errors, in particular no hydration mismatch warning
- And the sign-in page `/login` is themed the same way (dark here too) without console errors

### A5.7 The user can sign out from the side column
Tickets: T-5.1

- Given a signed-in user on `/`
- When they use the "Sign out" control in the side column
- Then they land on `/login`
- And opening `/` again sends them to `/login` (as in A4.17)

### A5.8 The stories row shows users' stories
Tickets: T-5.2

- Given a signed-in user on `/`
- Then above the feed they see a "Stories" row, a list named "Stories" with at least 6 stories
- And each story shows a round picture and the user's name under it
- And every picture loads (no broken images)

### A5.9 The stories row scrolls sideways on a small screen
Tickets: T-5.2

- Given a signed-in user on mobile on `/`
- Then the stories row is wider than the screen and the user can scroll it sideways to reach the last story
- And the page itself does not scroll sideways (nothing sticks out to the right)

### A5.10 The feed shows post cards
Tickets: T-5.2

- Given a signed-in user on `/`
- Then under the stories row they see a feed of at least 2 posts, each one a separate post (an article)
- And each post shows, from top to bottom: the author's round picture and name; the photo; a "Like" button and a "Comment" button; the number of likes (for example "142 likes", or "1 like"); the author's name followed by the caption; and when it was posted (for example "2 hours ago")
- And the photo has a text alternative and loads (no broken images)
- From T-6.6 the feed shows real posts (amended by the Epic 6 acceptance PR): when the feed holds fewer than 2 posts, the test first creates them through the "Create new post" dialog of Epic 6. An author without a profile picture is shown with a default picture, which counts as the author's round picture when it has a text alternative; only real image files are checked for loading.

### A5.11 The comment count shows only when there are comments
Tickets: T-5.2

- Given a signed-in user on `/`
- Then a post with comments shows a line "View all N comments" with its number of comments (a large N may be written with or without thousands separators, like "View all 1,284 comments")
- And no post says "View all 0 comments" (a post without comments shows no such line)
- Amended by the Epic 6 acceptance PR: this scenario no longer requires that some post has comments. The placeholder feed had them; real posts (from T-6.6) have none before Epic 9, whose scenarios cover comment counts again.

### A5.12 The profile card shows the signed-in user
Tickets: T-5.3

- Given a user who just signed up with the name `Ada Lovelace <random>` and a fresh email
- When they open `/`
- Then the side column shows a card with a round profile picture, their email and the name `Ada Lovelace <random>`
- And a long email is cut off with an ellipsis inside the card instead of pushing the card wider
- When a different user signs in in another browser
- Then the card in that browser shows the other user's email and name, not Ada's, and Ada's email is nowhere on the page (from T-12.1 her name may be among the suggestions)

### A5.13 The side column suggests users to follow
Tickets: T-5.3

- Given a signed-in user on `/`
- Then the side column shows "Suggestions for you" with at least 2 suggested users under the profile card
- And each suggestion shows a round picture, the user's name and a "Follow" button
- (Amended by the Epic 12 acceptance PR: at least one suggestion also had to say "Followed by …". From T-12.1 the bio of the user takes its place, as in lesson 080.)

### A5.14 On a small screen the side column moves under the feed
Tickets: T-5.3

- Given a signed-in user on mobile on `/`
- Then the stories row and the feed take the full width, and the side column (profile card and suggestions) comes after the feed, not beside it
- And the page does not scroll sideways
- And every control from A5.3, A5.7, A5.10 and A5.13 can be reached and used (the theme switcher works on mobile too)

### A5.15 The dashboard has no serious accessibility problems
Tickets: T-5.3

- Given a signed-in user on `/`
- When an automated accessibility scan (axe) checks the page on desktop and on mobile, in the light and in the dark theme
- Then it reports no violations of impact "serious" or "critical" (contrast, names of buttons and images, landmarks)
- And every icon-only button has a name ("Like", "Comment", "Toggle theme", "Sign out")
