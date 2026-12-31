# Epic 4 — Auth frontend: acceptance scenarios

Holdout set for Epic 4 (T-4.1, T-4.2, T-4.3). Written from the course (lessons 017–019) and `docs/roadmap.md`, before any code of the epic. The agent that implements Epic 4 must not change this file; changes go through a `test/*` branch and the human's merge.

Scope: the sign-up and sign-in forms from Epic 1 now talk to the auth backend from Epic 3, pages other than `/login` and `/signup` need a session, and the user can sign out. The home page `/` has no real content yet (the dashboard is Epic 5): here it only needs to load for a signed-in user and offer a way to sign out. No scenario expects a feed, a profile or a return to the page the user first asked for.

Wording: the user acts in a browser on the web app at `http://localhost:3000`, with the backend and a migrated database running. Quoted text is what the user sees; letter case does not matter, and error messages are described by meaning, not by exact wording. "Signed in" means the browser holds a valid session from the backend. Where the course and the roadmap differ (`middleware.ts` vs `proxy.ts`, no sign-out in the course), the roadmap wins.

Test data: each scenario that creates an account uses its own fresh email (for example `ada+<random>@example.com`). "A registered user" is one created beforehand through sign-up (in the browser or with the Epic 3 sign-up request).

Amendment (2026-12-31, for T-B.11): from T-B.11 on, "valid details" on `/signup` include the ticked checkbox "I am 18 or older" (A1.18). What the scenarios below expect does not change.

---

### A4.1 The browser talks only to the web app's address
Tickets: T-4.1

- Given a visitor on `/signup` with the browser's network log open
- When they fill in valid details and click "Create account"
- Then every request the page makes goes to `http://localhost:3000`, none to the backend's port 4000
- And the browser shows no cross-origin (CORS) error
- And, without a session, `GET http://localhost:3000/api/health` returns the backend's health JSON with status 200 (the request reaches the backend, it is not redirected to a page)

### A4.2 Signing up in the browser creates an account
Tickets: T-4.1

- Given a visitor on `/signup`
- When they enter the name `Ada Lovelace`, a fresh email and `password123` in both password fields, and click "Create account"
- Then the page shows no error and does not crash
- And an account with that email now exists: signing in with it and `password123` (in the browser or with the Epic 3 sign-in request) succeeds

### A4.3 Signing in in the browser starts a session
Tickets: T-4.1

- Given a registered user on `/login`
- When they enter their email and password and click "Sign in"
- Then the page shows no error and does not crash
- And the browser now holds the session cookie, which page scripts cannot read (`document.cookie` does not show it)

### A4.4 Focus goes to the first invalid field after a validation error
Tickets: T-4.1

- Given a visitor on `/signup` who leaves "Name" valid, types `not-an-email` into "Email" and a 7-character password
- When they click "Create account" (or press Enter in a field)
- Then keyboard focus is on "Email", the first field with an error, not lost to the page
- And the same holds on `/login`: with an invalid email, focus goes to "Email"; with only a short password, to "Password"

### A4.5 Pages need a session
Tickets: T-4.2

- Given a visitor who is not signed in (no cookies)
- When they open `/`
- Then they end up on `/login` and see the sign-in form, without seeing home page content first
- And the same happens for any other address that is not `/login` or `/signup` (for example `/settings` or `/some/unknown/page`)

### A4.6 The sign-in and sign-up pages stay open without a session
Tickets: T-4.2

- Given a visitor who is not signed in
- When they open `/login`, and then `/signup`
- Then each page shows its form, with no redirect
- And each page is fully styled (stylesheets, fonts and the site icon load; none of them is answered with a redirect to `/login`)

### A4.7 A signed-in user can open pages
Tickets: T-4.2

- Given a user who signed in (A4.3)
- When they open `/`
- Then they stay on `/` and are not sent to `/login`
- When they reload the page, or open `/` in a new tab of the same browser
- Then they are still not sent to `/login`

### A4.8 Clearing the session cookie sends the user back to sign-in
Tickets: T-4.2

- Given a signed-in user on `/`
- When they delete the session cookie in the browser and reload the page
- Then they end up on `/login`
- When they sign in again and open `/`
- Then they stay on `/`

### A4.9 A made-up cookie does not make the user signed in
Tickets: T-4.2

- Given a visitor who is not signed in, who adds a cookie with the session cookie's name and a random value
- When they open `/`
- Then the page may load (the page check only looks for the cookie; the backend is the real check)
- But the backend does not accept them: asking `http://localhost:3000/api/auth` for the current session from this browser reports no session, and no user's name or email is shown on the page

### A4.10 Sign-up signs the user in and takes them home
Tickets: T-4.3

- Given a visitor on `/signup`
- When they enter valid details with a fresh email and click "Create account"
- Then they land on `/` without signing in again
- And they stay there after a reload (they hold a session)

### A4.11 Sign-in takes the user home
Tickets: T-4.3

- Given a registered user on `/login`
- When they enter their email and password and click "Sign in"
- Then they land on `/`
- And the sign-in form is no longer shown

### A4.12 Wrong credentials show one message above the form
Tickets: T-4.3

- Given a registered user on `/login`
- When they enter their email and a wrong password, and click "Sign in"
- Then they stay on `/login`
- And a message at the top of the form, not under one field, says the email or password is invalid and asks them to try again
- And the entered email is kept, so they do not have to type it again
- When they instead enter an email that was never registered and any 8-character password
- Then they see the same message (the page does not reveal whether the email exists)
- When they then enter the correct email and password and click "Sign in"
- Then they land on `/`

### A4.13 Signing up with an email that is taken shows a message in the form
Tickets: T-4.3

- Given a registered user's email
- When a visitor on `/signup` enters valid details with that email and clicks "Create account"
- Then they stay on `/signup`
- And a message at the top of the form says an account with this email already exists
- And no second account is created, and the visitor is not signed in to the existing account

### A4.14 A server failure shows a general error, not a crash
Tickets: T-4.3

- Given a visitor on `/login` while the backend is stopped (the web app still runs)
- When they enter a valid-looking email and password and click "Sign in"
- Then they stay on `/login` and see a message at the top of the form that something went wrong and they can try again
- And the page does not crash, go blank or show a stack trace, and the form can be submitted again
- And the same holds on `/signup`

### A4.15 The form shows that it is working while it waits
Tickets: T-4.3

- Given a visitor on `/login` (or `/signup`) whose network is slow
- When they submit valid details
- Then, until the answer comes, the submit button shows that the request is in progress and cannot be pressed again
- And pressing Enter or clicking again during that time sends no second request (on `/signup`: only one account is created)
- And once the answer comes (an error from A4.12–A4.14), the form can be used again

### A4.16 Focus after a failed submit
Tickets: T-4.3

- Given a visitor on `/login` using the keyboard
- When they submit wrong credentials and the error from A4.12 appears
- Then keyboard focus is on the error message or on the "Sign in" button, not lost to the page
- And the error message is announced to assistive technology (it is an alert or a live region)
- And after a validation error, focus is on the first invalid field, as in A4.4

### A4.17 The user can sign out
Tickets: T-4.3

- Given a signed-in user on `/`
- When they use the "Sign out" control
- Then they land on `/login`
- And the backend no longer accepts their old session (as in A3.12)
- When they open `/` again
- Then they end up on `/login`

### A4.18 The full auth journey
Tickets: T-4.3

- Given a visitor who is not signed in
- When they open `/`
- Then they end up on `/login`
- When they follow "Create one", sign up with a fresh email, and land on `/`
- And they sign out and land on `/login`
- And they open `/` again
- Then they end up on `/login`
- When they sign in with the same email and password
- Then they land on `/`
- And this journey runs as an automated browser test in CI against the real backend and database, and a pull request cannot merge while it fails
