# Epic 3 — Auth backend: acceptance scenarios

Holdout set for Epic 3 (T-3.1, T-3.2). Written from the course (lessons 014–016) and `docs/roadmap.md`, before any code of the epic. The agent that implements Epic 3 must not change this file; changes go through a `test/*` branch and the human's merge.

Scope: this epic has no new screens (the forms are connected in Epic 4). As in Epic 2, the "user" is a developer who runs the stack and talks to the backend with plain HTTP requests (`curl`, an API client, or Playwright's request API), and sees status codes, response bodies and cookies. The auth endpoints are the standard email-and-password endpoints of the auth library, served under `/api/auth` on the backend: sign up, sign in, get the current session, sign out, and an "is auth up" check.

Wording: "the backend" is the API server on `http://localhost:4000`; "the database" is the local PostgreSQL from Epic 2. "A trusted origin" means a request that carries the web app's address (`http://localhost:3000`) as its `Origin` header, as a browser on the web app would send it. "A private route" is any backend route that is not marked public; the health route and the auth endpoints are public. Epic 3 keeps one small private route, `GET /api/me`, which answers with the signed-in user (the human's decision on this PR; the course used a throwaway test route instead). Response bodies and messages are described by meaning, not by exact wording. Where the course and the roadmap differ (port 3001), the roadmap and Epic 2 win.

Test data: each scenario uses its own fresh email (for example `ada+<random>@example.com`), so scenarios do not depend on each other or on order.

Amendment (2026-12-31, for T-B.11): from T-B.11 on, a sign-up request also has to say that the user is 18 or older: `isAdult: true`. "A sign-up request" in the scenarios below then includes it; what they expect does not change. What is new is in A3.16.

---

### A3.1 The auth service reports that it is up
Tickets: T-3.1

- Given the backend is running
- When the developer requests the auth "is it up" check under `/api/auth` without any cookie
- Then the response status is 200 and the body says auth is OK
- And `GET /api/health` still returns 200 without any cookie, as in A2.4

### A3.2 Routes are private by default
Tickets: T-3.1

- Given the backend is running
- When the developer requests `GET /api/me` without a session cookie
- Then the response status is 401, with a short JSON error and no stack trace
- When they request `GET /api/me` with a made-up session cookie (a random value in the auth cookie's name)
- Then the response status is 401 as well: the cookie is checked, not only looked for
- And `GET /api/does-not-exist` still returns 404, not 401, as in A2.5

### A3.3 The backend refuses to start without an auth secret
Tickets: T-3.1

- Given a developer whose env file lacks the auth secret setting
- When they start the backend
- Then it stops at startup and does not listen on port 4000
- And the error output names the missing secret setting, without printing the value of any other setting
- And the same happens when the setting that names the web app's address (the trusted origin) is missing
- When they restore both settings from the example env file and start again
- Then the backend starts and `GET /api/health` returns 200

### A3.4 Migrations create the auth tables on a fresh database
Tickets: T-3.2

- Given a developer who reset the database (`docker compose down -v`, then `docker compose up -d --wait`)
- When they run `pnpm --filter backend db:migrate`
- Then the command succeeds
- And the database now holds tables for users, sessions, accounts and verifications
- When they run `pnpm --filter backend db:generate`
- Then it reports no schema changes and `git status` shows no new files (the committed migration matches the schema)

### A3.5 A new user can sign up with email and password
Tickets: T-3.2

- Given the backend is running on a migrated database
- When the developer sends a sign-up request from a trusted origin with the name `Ada Lovelace`, a fresh email and the password `password123`
- Then the response status is 200
- And the body describes the new user with their name and email, and contains no password or password hash
- And the database holds exactly one user with that email
- And the stored password is not the plain text `password123`

### A3.6 Signing up twice with the same email is refused
Tickets: T-3.2

- Given a user who signed up with a given email
- When the developer sends a second sign-up request with the same email (another name and password)
- Then the response is a 4xx error (not 500) whose message says that the user already exists
- And the database still holds one user with that email, with the original name

### A3.7 Sign-up rejects invalid input
Tickets: T-3.2

- Given the backend is running
- When the developer sends a sign-up request with a 7-character password
- Then the response is a 4xx error (not 500) saying the password is too short, and no user is created
- When they send one with an email that is not an email address (`not-an-email`)
- Then the response is a 4xx error (not 500), and no user is created
- When they send one with no email or no password at all
- Then the response is a 4xx error (not 500), and no user is created

### A3.8 A registered user can sign in and gets a session cookie
Tickets: T-3.2

- Given a user who signed up with a fresh email and `password123`
- When the developer sends a sign-in request from a trusted origin with that email and password
- Then the response status is 200 and the body describes the user
- And the response sets a session cookie
- And the cookie is HttpOnly (page scripts cannot read it), has `SameSite` set to `Lax` or `Strict`, and has the path `/`
- And the session is stored in the database, linked to that user

### A3.9 Sign-in with wrong credentials is refused without saying which part was wrong
Tickets: T-3.2

- Given a user who signed up with a fresh email and `password123`
- When the developer signs in with that email and the password `password124`
- Then the response status is 401, no session cookie is set and no session is stored
- When they sign in with an email that was never registered and `password123`
- Then the response status is 401 as well, and the error message is the same as for the wrong password (it does not reveal whether the email exists)

### A3.10 The session cookie identifies the user
Tickets: T-3.2

- Given a developer who holds the session cookie from A3.8
- When they ask the backend for the current session with that cookie
- Then the response describes the signed-in user (name and email) and the session
- When they restart the backend and ask again with the same cookie
- Then the session is still valid: sessions are stored in the database, not in the server's memory
- When they ask without any cookie
- Then the response says there is no session (an empty result or 401), and describes no user

### A3.11 A valid session opens private routes
Tickets: T-3.2

- Given a developer who holds a valid session cookie for a user who signed up as `Ada Lovelace`
- When they request `GET /api/me` with the cookie
- Then the response status is 200 and the body describes that user (name and email), with no password or password hash
- When they request it again without the cookie
- Then the response status is 401

### A3.12 Signing out ends the session
Tickets: T-3.2

- Given a developer who holds a valid session cookie
- When they send a sign-out request with that cookie from a trusted origin
- Then the response status is 200 and the response clears the session cookie
- When they ask for the current session again, sending the old cookie value on purpose
- Then the backend reports no session: the old cookie no longer works
- And `GET /api/me` answers 401 with the old cookie

### A3.13 Deleting a session in the database signs the user out
Tickets: T-3.2

- Given a developer who holds a valid session cookie
- When they delete that session's row in the database (for example with `psql`)
- Then asking for the current session with the cookie reports no session
- And `GET /api/me` answers 401 with that cookie
- And the user account itself still exists and can sign in again

### A3.14 Requests from an untrusted origin are refused
Tickets: T-3.2

- Given the backend is running and trusts only the web app's address
- When the developer sends a sign-up or sign-in request whose `Origin` header is `http://evil.example`
- Then the request is refused with a 4xx error that says the origin is not allowed (not 500)
- And no user is created and no session cookie is set
- And the same request from the trusted origin `http://localhost:3000` succeeds
- And a request with no `Origin` header and no cookies (for example plain `curl`) is not refused for its origin: the check is meant for browsers

### A3.15 Auth works end to end in CI
Tickets: T-3.2

- Given a pull request that changes the backend
- When CI runs
- Then it runs a test that signs up, signs in, gets the session and signs out against a real, freshly migrated PostgreSQL (a Testcontainers container or the CI database service)
- And the pull request cannot merge while that test fails

### A3.16 The API refuses a sign-up without the confirmation of the age
Tickets: T-B.11

- Given the backend is running
- When the developer sends a sign-up request with a valid name, email and password, but without `isAdult`, or with a value other than `true`
- Then the response is a 4xx error (not 500) that says that users must be 18 or older, without a stack trace
- And no user is created and no session cookie is set
- When they send the same request with `isAdult: true`
- Then the response status is 200, and the user exists
- And signing in afterwards does not ask for it again
