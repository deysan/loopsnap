# Epic 1 — Auth forms: acceptance scenarios

Holdout set for Epic 1 (T-1.1, T-1.2, T-1.3). Written from the course (lessons 006–010) and `docs/roadmap.md`, before any code of the epic. The agent that implements Epic 1 must not change this file; changes go through a `test/*` branch and the human's merge.

Scope: the sign-up and sign-in pages and their client-side validation. In this epic the forms are not connected to a backend yet (submit handlers are stubs until Epic 4), so no scenario here expects an account to be created, a session, or a redirect after submit.

Wording: quoted text is what the user sees on the page; letter case does not matter ("Create account" and "Create Account" both pass). Error messages are described by meaning, not by exact wording.

Amendment (2026-12-31, for T-B.11): from T-B.11 on, the sign-up form also has the checkbox "I am 18 or older", between "Confirm Password" and "Create account". What the scenarios below expect of the other fields does not change. Where they say that a visitor enters valid values, the visitor also ticks the checkbox; an empty form (A1.5) shows an error there, too; and in A1.16 the checkbox comes after "Confirm Password" in the focus order. What is new is in A1.18 and A1.19. The tests of A1.1 to A1.17 work with and without the checkbox, but only until T-B.11 has shipped.

---

### A1.1 Sign-up page shows the account creation form
Tickets: T-1.3

- Given a visitor who is not signed in
- When they open `/signup`
- Then the page shows the heading "Create your account" in the middle of the screen
- And a card titled "Create account" with a short line asking them to enter their details
- And four labelled fields: "Name", "Email", "Password" and "Confirm Password"
- And a "Create account" button
- And a line "Already have an account?" with a "Sign in here" link

### A1.2 Sign-in page shows the sign-in form
Tickets: T-1.3

- Given a visitor who is not signed in
- When they open `/login`
- Then the page shows the heading "Sign in to your account"
- And a card titled "Sign in" with a short line asking them to enter their credentials
- And two labelled fields: "Email" and "Password"
- And a "Sign in" button
- And a line "Don't have an account?" with a "Create one" link

### A1.3 Both auth pages exist and are styled as cards
Tickets: T-1.1

- Given a visitor
- When they open `/signup`, and then `/login`
- Then each page loads without an error (no "404" or error page)
- And shows its heading ("Create your account" / "Sign in to your account") and a card titled "Create account" / "Sign in"
- And the content stays readable on a phone-sized screen (375 px wide) and on a desktop screen: nothing is cut off and no horizontal scrolling is needed

### A1.4 The user can move between sign-up and sign-in
Tickets: T-1.1

- Given a visitor on `/signup`
- When they click "Sign in here"
- Then they are on `/login` and see "Sign in to your account"
- When they click "Create one"
- Then they are back on `/signup` and see "Create your account"
- And the switch happens without a full page reload (the browser does not show a page load; the back button returns to the previous page)

### A1.5 Submitting an empty sign-up form shows an error on every field
Tickets: T-1.3

- Given a visitor on `/signup` with all fields empty
- When they click "Create account"
- Then the form is not submitted
- And "Name" shows an error saying the name needs at least 2 characters
- And "Email" shows an error asking for a valid email address
- And "Password" shows an error saying the password needs at least 8 characters
- And "Confirm Password" shows an error asking them to confirm the password
- And each error is shown next to its own field

### A1.6 Sign-up rejects a name that is too short
Tickets: T-1.3

- Given a visitor on `/signup`
- When they enter a one-letter name, a valid email and matching 8-character passwords, and click "Create account"
- Then the form is not submitted
- And only "Name" shows an error (at least 2 characters)

### A1.7 Sign-up rejects an invalid email address
Tickets: T-1.3

- Given a visitor on `/signup`
- When they enter a valid name, the email `not-an-email`, matching 8-character passwords, and click "Create account"
- Then the form is not submitted
- And only "Email" shows an error asking for a valid email address

### A1.8 Sign-up rejects a password shorter than 8 characters
Tickets: T-1.3

- Given a visitor on `/signup`
- When they enter a valid name and email, the password `short12` (7 characters) in both password fields, and click "Create account"
- Then the form is not submitted
- And "Password" shows an error saying it needs at least 8 characters

### A1.9 Sign-up rejects passwords that do not match
Tickets: T-1.3

- Given a visitor on `/signup`
- When they enter a valid name and email, `password123` as the password and `password124` as the confirmation, and click "Create account"
- Then the form is not submitted
- And "Confirm Password" shows an error saying the passwords do not match
- And "Password" shows no error
- When they clear "Confirm Password" and click "Create account" again
- Then the form is not submitted
- And "Confirm Password" still shows an error

### A1.10 A valid sign-up form passes validation
Tickets: T-1.3

- Given a visitor on `/signup`
- When they enter the name `Ada Lovelace`, the email `ada@example.com`, and `password123` in both password fields, and click "Create account"
- Then no field shows an error
- And the page does not crash or show an error page

### A1.11 Submitting an empty sign-in form shows an error on every field
Tickets: T-1.3

- Given a visitor on `/login` with both fields empty
- When they click "Sign in"
- Then the form is not submitted
- And "Email" shows an error asking for a valid email address
- And "Password" shows an error saying the password needs at least 8 characters

### A1.12 Sign-in rejects an invalid email and a short password
Tickets: T-1.3

- Given a visitor on `/login`
- When they enter `ada@` as the email and `password123` as the password, and click "Sign in"
- Then only "Email" shows an error
- When they change the email to `ada@example.com` and the password to `short`, and click "Sign in"
- Then the email error is gone and only "Password" shows an error

### A1.13 A valid sign-in form passes validation
Tickets: T-1.3

- Given a visitor on `/login`
- When they enter `ada@example.com` and `password123`, and click "Sign in"
- Then no field shows an error
- And the page does not crash or show an error page

### A1.14 Fixing a field removes its error
Tickets: T-1.3

- Given a visitor on `/signup` who submitted the empty form and sees an error on every field
- When they type a valid name into "Name"
- Then the error under "Name" disappears (at the latest when they submit again)
- And the errors on the fields they have not fixed are still shown

### A1.15 Password fields hide what is typed
Tickets: T-1.3

- Given a visitor on `/signup` or `/login`
- When they type into "Password" (and on sign-up into "Confirm Password")
- Then the characters are masked, not shown as plain text

### A1.16 The forms work with the keyboard alone
Tickets: T-1.3

- Given a visitor on `/login`
- When they move through the form with Tab, type an email and a password, and press Enter in the password field
- Then the form is submitted (with invalid input: the field errors from A1.12 appear; with valid input: no errors, as in A1.13)
- And the focus order is: Email, Password, "Sign in" button
- And the same holds for `/signup` (Name, Email, Password, Confirm Password, "Create account")

### A1.17 Field errors are announced to assistive technology
Tickets: T-1.3

- Given a visitor using a screen reader on `/signup`
- When they submit the form with an invalid email
- Then the "Email" field is reported as invalid
- And its error message is read as the field's description
- And every field can be found by its visible label (the label is tied to the input, not only placed next to it)

### A1.18 Sign-up asks whether the user is 18 or older
Tickets: T-B.11

- Given a visitor on `/signup`
- Then there is a checkbox "I am 18 or older" between "Confirm Password" and "Create account", and it is not ticked
- When they click "Create account" on the empty form
- Then the checkbox shows an error, too
- When they fill in all four fields correctly but do not tick it, and click "Create account"
- Then the form is not submitted, and only the checkbox shows an error, which says what is missing and is announced to assistive technology
- And the focus is on the checkbox, their other values are still there, and they have no account and no session
- When they click the text "I am 18 or older"
- Then the checkbox is ticked
- When they click "Create account"
- Then they are signed in and on `/`

### A1.19 The age can be confirmed with the keyboard
Tickets: T-B.11

- Given a visitor on `/signup` who has filled in all four fields, with the focus on "Confirm Password"
- When they press Tab
- Then the focus is on "I am 18 or older", and after one more Tab on "Create account"
- When they press Enter without having ticked the checkbox
- Then it shows an error and has the focus
- When they press Space, Tab and Enter
- Then the checkbox is ticked, and they are signed in and on `/`
