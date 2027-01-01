# T-B.11 — The app is for people who are 18 or older

Status: shipped
Lane: full
Branch: feat/T-B.11-the-app-is-for-people
PR: https://github.com/deysan/loopsnap/pull/168
Learning note: docs/learning/T-B.11-the-app-is-for-people.md

## Roadmap entry
After T-B.8 and before real users. Decided by the human on 2026-12-31, because Google forbids apps that people under 18 are likely to use ([ADR 0014](../adr/0014-motion-safety-check.md)). It lowers the risk; nobody has confirmed that it is enough for Google.
- Sign-up gets a checkbox "I am 18 or older", not ticked, between "Confirm Password" and "Create account". The API refuses a sign-up without `isAdult: true`, whoever sends it (scenarios A1.18, A1.19 and A3.16).
- Existing accounts need no confirmation later, because there are no real users yet.
- `fillSignup` and `registerUser` in `e2e/support/auth.ts` do not know the checkbox yet: the PR with the scenarios may change only `e2e/acceptance/`. Change them here, and look for other code that signs up users, such as the seed and the integration tests.
- **Afterwards**, on a `test/*` branch: the helpers in `e2e/acceptance/helpers/sign-up.ts` work with and without the checkbox only until this ticket has shipped. Let them insist on it.
- **Follow-up of T-B.8** (review round 3, a nit): `askWhoIsToBlame` in `openai-safety-check.ts` drops the error when one of the two extra requests fails, so the refusal becomes `photo_and_prompt_refused` and nobody sees why. Log a warning with only the code of the `SafetyCheckError`, never the text of an answer, and name that line in `docs/runbooks/motion-safety.md`. It is here because this is the next ticket, not because it belongs to the sign-up.

## Course findings
None: beyond the course.

## Plan

### Goal
Only people who say that they are 18 or older get an account: the sign-up form asks for it, and the API refuses everybody else. Also, when Motion cannot find out whether the photo or the prompt was refused, the log says why.

### Scope
- The checkbox "I am 18 or older" in the sign-up form, with its error.
- The check in the API, for every `POST /api/auth/sign-up/email`.
- Every helper and test outside `e2e/acceptance/` that signs up a user.
- The warning in `askWhoIsToBlame` and its line in the runbook (follow-up of T-B.8).

### Out of scope
- Existing accounts and the demo users of the seed: they need no confirmation (ADR 0014). The seed writes rows directly and does not pass through the sign-up.
- A date of birth, a proof of age, terms of use.
- The checkbox of the Motion consent dialog. It belongs to another promise (AB.33 to AB.39) and stays as it is.
- `e2e/acceptance/**`. After this ticket has shipped, a `test/*` branch lets `confirmAdult` and `tabPastAdult` insist on the checkbox.

### Design
No ADR: [ADR 0014](../adr/0014-motion-safety-check.md), point 5, has the decision.

**Data**: no change, no migration. The answer is not stored. Assumption: from this ticket on no account can be made through the API without it, so `user.created_at` already says who confirmed. If Google or a lawyer asks for a stored date, that is a new ticket.

**Contract** (`packages/trpc/src/schemas/user.schema.ts`): `isAdultSchema`, one rule and one message for the form and the API:
- `z.boolean(MESSAGE).refine((isAdult) => isAdult, MESSAGE)`, with the message "You must confirm that you are 18 or older to sign up". It names the age, so it fits the patterns of A1.18 and A3.16.
- Not `z.literal(true)`, as in `motionConsentInput`: its failure is final for Zod, which then skips the check of the two passwords, so an unticked box would hide "Passwords do not match". Its input type would also not allow the default `false`. Both were tried with the installed Zod.

**API** (`apps/backend/src/auth/`): a new file `adult.ts` with `assertAdult(body: unknown)`, next to `user-name.ts` and `avatar.ts`. `createAuth` calls it in `hooks.before` (`createAuthMiddleware` from `better-auth/api`) when `ctx.path === '/sign-up/email'`.
- Refusal: `APIError('BAD_REQUEST', { message, code: 'ADULT_CONFIRMATION_REQUIRED' })`, so a 400 with a short JSON body.
- `isAdult` must be the boolean `true`. Missing, `false`, `'true'`, `'yes'`, `1` and `null` are refused, also in a form-encoded body (there every value is text).
- Why a hook before the endpoint, and not `databaseHooks.user.create` like the name: Better Auth drops fields it does not know before that hook, and the refusal should come before any look at the database.
- Why not `user.additionalFields`: that needs a column.
- The hook runs before Better Auth validates the body. So a request with several mistakes gets the age message first, and so does one from an untrusted origin without cookies (400 instead of 403; nothing is created either way). Checked with the installed 1.7.32; with `isAdult: true` the origin is still refused with 403.
- Sign-in, sign-out, `get-session` and `update-user` are not touched.

**UI** (`apps/web`):
- New `components/form/checkbox-field.tsx`, `CheckboxField`, the sister of `TextField`: a `Controller`, a native `<input type="checkbox">` with the classes of the one in `consent-dialog.tsx`, `FieldLabel` tied by `htmlFor`, `aria-invalid`, `aria-describedby` and `FieldError` (`role="alert"`). The error is outside the label, or it would become part of the checkbox's name. It passes React Hook Form's `ref` to the input, so that the focus goes there after a refused submit. No new package and no shadcn component.
- `signup-form.tsx`: `<CheckboxField name="isAdult" label="I am 18 or older" />` between "Confirm Password" and the button, default `false`. It is inside the same `<fieldset>`, so it is disabled before hydration and while the form is being sent.
- `signupSchema` gets `isAdult: isAdultSchema`.
- `submitSignup` sends `isAdult` from the form, never a fixed `true`. The type of `authClient.signUp.email` does not know the field and refuses it in an object literal; passing the object as a variable compiles (checked), with a comment that says why. No cast and no `any`.
- States: unticked (default), ticked, error, disabled. An `ADULT_CONFIRMATION_REQUIRED` from the API cannot happen from this form, so it gets the generic message and no entry in `errors.ts`.

**Log** (`openai-safety-check.ts`): the `catch` of `isFlagged` logs a warning with which part was asked about (`prompt` or `photo`) and only the `code` of the `SafetyCheckError`; any other error becomes `unknown`. For example: `Cannot tell who is to blame: no answer about the prompt alone (status_429)`. The verdict does not change, and a stopping worker logs `stopped`.

**Config**: none.

### Tasks
- [x] 1. `isAdultSchema` in `packages/trpc/src/schemas/user.schema.ts`, with unit tests.
- [x] 2. Backend: `auth/adult.ts` and the hook in `auth.config.ts`. In the same commit, `isAdult: true` in `signUp` of `apps/backend/test/support/auth.ts` and in every direct sign-up request of `auth-flow.http.test.ts` and `avatar.http.test.ts` that is about something else: without it, the tests that expect a 400 would pass for the wrong reason. New tests in `auth-flow.http.test.ts` (A3.16).
- [x] 3. Web: `CheckboxField` with unit tests.
- [x] 4. Web: `signupSchema`, `submitSignup` and `signup-form.tsx`, with their tests.
- [x] 5. `fillSignup` (ticks the checkbox) and `registerUser` (sends `isAdult: true`) in `e2e/support/auth.ts`. Search the repo once more for other code that signs up users; on 2027-01-01 there was none besides tasks 2 and 5 and `e2e/acceptance/`.
- [x] 6. The warning in `askWhoIsToBlame`, with tests, and its line in `docs/runbooks/motion-safety.md`: in "The first real check", where `photo_and_prompt_refused` is explained, and a pointer to the table of codes.
- [x] 7. `docs/architecture.md`: the age check in the part about sign-up, and the warning under "Who is to blame".

### Test plan
**Unit**
- `isAdultSchema`: takes `true`; refuses `false`, missing, `null`, `'true'` and `1`, each with the one message.
- `signupSchema`: an unticked box is an error on `isAdult` only; an unticked box **and** passwords that differ show both errors; an empty form has an error on all five fields.
- `submitSignup`: sends name, email, password and `isAdult`, never the confirmation of the password.
- `CheckboxField`: the name is exactly the label; a click on the text and Space toggle it; the error is its description, sets `aria-invalid` and goes away when the box is ticked; it is disabled in a disabled `<fieldset>`.
- `SignupForm`: not ticked at first; valid fields without the tick do not submit, show one error, focus the checkbox and keep the other values; tab order Name, Email, Password, Confirm Password, checkbox, button; the existing tests tick the box.
- `OpenAiSafetyCheck`: after a cut connection, 429, 500 and another shape, one warning with the part and the code, for each of the two parts; two warnings when both fail; none when both answer, also when the blame is "both". The existing `afterEach` already checks that no log holds the key, the prompt, the photo or the text of an answer.

**Integration** (`auth-flow.http.test.ts`, real PostgreSQL)
- Without `isAdult`, and with `false`, `'yes'`, `'true'`, `1` and `null`: 400, the code and the message, no internals, no cookie, no user.
- The same as a form-encoded body: 400, no user.
- An email that already has an account, without `isAdult`: the age message, not "already exists".
- With `true`: 200, one user, and the answer does not contain `isAdult`. Signing in afterwards without it: 200.

**E2e**
- `auth-journey.spec.ts` and `auth-errors.spec.ts` through the changed helpers, including the slow sign-up (one account) and the lost connection. No client cache changes, so no further test with a slow or lost answer.
- Acceptance: A1.18, A1.19 and A3.16 with `ACCEPTANCE_TICKETS=T-B.11`, and the shipped scenarios that sign up (Epics 1, 3 and 4).

### Acceptance criteria
1. `/signup` has a checkbox with the exact name "I am 18 or older", not ticked, completely below the field "Confirm Password" and completely above the button "Create account" (A1.18).
2. An empty form shows an error on the checkbox, too, besides the four fields, and is not sent (A1.18, A1.5).
3. With four valid fields and no tick, nothing is sent. Only the checkbox has `aria-invalid="true"` and an error, which says that the age must be confirmed, is the checkbox's accessible description and has `role="alert"` (A1.18).
4. After that the focus is on the checkbox, the other values are still there, and there is no account and no session (A1.18).
5. A click on the visible text ticks the box. "Create account" then signs the user in and opens `/` (A1.18).
6. Keyboard: Tab goes from "Confirm Password" to the checkbox and then to "Create account". Enter there without a tick shows the error and moves the focus to the checkbox. Space, Tab and Enter tick it, sign the user in and open `/` (A1.19, A1.16).
7. `POST /api/auth/sign-up/email` without `isAdult: true` answers 400 with a message that names the age 18, without a stack trace. No user and no session cookie are created, whoever sends it (A3.16).
8. The same request with `isAdult: true` answers 200 and the user exists. Signing in does not ask for the age (A3.16).
9. Accounts from before, and the demo users of the seed, sign in as before.
10. An unticked box does not hide the error about passwords that do not match.
11. The form works at 375 pixels and in dark mode: label and error are readable, nothing scrolls sideways.
12. When a request of `askWhoIsToBlame` fails, the worker logs one warning with the part and the code, and nothing from an answer, the prompt or the photo. The refusal stays. The runbook names that line.

Every "Then" line of A1.18, A1.19 and A3.16 is in criteria 1 to 8; none is left to a later ticket.

### Risks
- **A forgotten sign-up in a test or helper** fails with a 400. Task 5 searches for them; the full suite shows the rest.
- **The hook could block other endpoints.** It checks the exact path, and the tests of sign-in, sign-out and `update-user` cover it.
- **An update of Better Auth could change when hooks run.** The integration tests go over HTTP and would fail.
- **The web app and the API must ship together**: an old page does not send `isAdult` and gets the generic message. There are no real users yet.
- **Google may want more than a checkbox** (ADR 0014). This ticket does not settle that.
- Roll back by reverting the PR; there is no data to repair.

### Deviations from course
The course's sign-up has no question about the age. Ours has one and the API insists on it, because Google forbids apps that people under 18 are likely to use (ADR 0014).

## For the human
<!-- only for `· you build` tickets: the parts the human writes, their files and tests, and pointers -->

## Verification (round 1)

2027-01-01, on d5e9230. `origin/main` has nothing that this branch does not have.

Verdict: **PASS**

### Commands

| Check | Result |
|---|---|
| `pnpm lint` | pass, 8 tasks (all from the Turbo cache, for the same files) |
| `pnpm check-types` | pass, 6 tasks (all from the Turbo cache) |
| `pnpm test` | pass: backend 1367, web 639, trpc 219, scripts 897 tests |
| `pnpm build` | pass, 4 tasks (3 from the Turbo cache) |
| `ACCEPTANCE_TICKETS=T-B.11 pnpm test:e2e`, in two parts at the same time | pass, 292 tests, after a repeat of 4 (see below): our own 33 e2e tests and Epics 1 to 9 (137 scenario tests) in the main checkout; Epics 10 to 12 and B (122) and 2 temporary smoke tests (not counted) in an extra worktree |
| `node scripts/ci/guards.mjs` | pass, 23 files, no violations, no warnings |
| Scan of the diff | no secret, env file, transcript, disabled check or new `any`; no file with a code owner |
| `git diff origin/main...HEAD -- e2e/acceptance` | empty |

Not due: migrations on an empty database and `db:generate` (no schema or migration changed).

**The 4 repeated tests**: AB.17, AB.18, AB.35 and AB.36 first failed in the extra worktree with "the web app is not built". They start a second copy of the built app, and I had not run `pnpm build` in that worktree. In the main checkout, with the build from above, all 4 passed. No code or test was changed for that.

### Acceptance criteria

| # | Result | Evidence |
|---|---|---|
| 1 | ✅ | A1.18; screenshots 1 and 2 |
| 2 | ✅ | A1.18, A1.5; `signup-form.test.tsx`, "shows an error next to every field of an empty form and does not submit" |
| 3 | ✅ | A1.18; `signup-form.test.tsx`, "asks for the age: the box is not ticked, and without it nothing is sent"; the smoke test counted no request |
| 4 | ✅ | A1.18; the smoke test also saw the focus on the checkbox |
| 5 | ✅ | A1.18; smoke test at both widths: one request, a session, `/` |
| 6 | ✅ | A1.19, A1.16; `signup-form.test.tsx`, "works with the keyboard: tab order and Enter to submit" |
| 7 | ✅ | A3.16; `auth-flow.http.test.ts`, "refuses a sign-up with isAdult … and creates no user" (6 values), "refuses a form-encoded body with …" (2 bodies), "asks for the age before it says whether an email is taken" |
| 8 | ✅ | A3.16; `auth-flow.http.test.ts`, "creates the user of a confirmed sign-up, and does not ask at sign-in" |
| 9 | ✅ | `seed.int.test.ts`, "lets … sign in, to a full home page and somebody to follow": users that were written directly, without any answer about the age, sign in over HTTP |
| 10 | ✅ | `schemas.test.ts`, "still reports a mismatch when the age is open"; the smoke test saw both errors at once |
| 11 | ✅ | Smoke test at 375 pixels in the dark theme: nothing scrolls sideways, axe finds no violation (contrast included), the error wraps to two lines; screenshot 2 |
| 12 | ✅ | `openai-safety-check.test.ts`, "stays a refusal after … to the question who is to blame, and logs why" (4 faults, each for the prompt and the photo), "logs one line for each of the two when nobody answers", and `stopped` for a stopping worker; its `afterEach` checks that nothing private is in the log. The line is in `docs/runbooks/motion-safety.md`, "The first real check" |

### Acceptance scenarios

| Scenario | Result | Evidence |
|---|---|---|
| A1.18 | ✅ | `epic-1.spec.ts` |
| A1.19 | ✅ | `epic-1.spec.ts` |
| A3.16 | ✅ | `epic-3.spec.ts` |
| Epics 1 to 12 and B, shipped tickets | ✅ | all scenarios with a browser test |
| AB.16, AB.28, AB.31 (no browser test) | ✅ | the backend and component tests named in T-B.8, all in `pnpm test` |
| A2.1, A2.8, A2.9, A3.4, A3.15 (no browser test) | left to CI | `e2e/acceptance/checked-elsewhere.md`; the branch changes nothing that they are about |
| A2.2, A2.3 | not due | no change of `docker-compose.yml`, `turbo.json` or a `package.json` |

### UI smoke test

A temporary Playwright test (deleted) filled in the form without the tick and with passwords that differ, corrected them, and signed up by a click on the text, in the light theme at 1280 pixels and the dark one at 375. axe found no violation in the state with the error, and the browser console showed no error or warning.

1. `docs/tickets/assets/T-B.11-signup-desktop.png`
2. `docs/tickets/assets/T-B.11-signup-mobile-dark.png`

## Review (round 1)

Headless reviewer with Read, Grep and Glob only.

Summary: I read the whole diff, the ticket, the verification, and the changed files where I needed context. Checked by reading: - **API check**: in the installed Better Auth 1.7.32, the dispatcher gives the hook the endpoint's own path, not the URL from the request, so another spelling of the URL cannot pass the exact comparison. The hook runs before the endpoint and its body validation, and also for `auth.api` calls. Only the boolean `true` passes. Other endpoints go through untouched. I found no other code in `apps/backend/src` that signs up users through Better Auth. - **Contract**: the form and the API share `isAdultSchema`. `submitSignup` sends the value of the form, not a fixed `true`. - **Form**: label, error, description, focus ref and disabled fieldset follow `TextField`. The mobile dark screenshot is readable, and nothing is cut off. - **Tests**: they cover the refused values, form-encoded bodies, a taken email, the confirmed sign-up, both errors at once, keyboard and focus. Older tests that expect a 400 now send `isAdult: true`, so they still test their own rule. The avatar test also checks its message. - **Log**: the warning holds only the part and the code, the verdict does not change, and the `afterEach` checks that nothing private is logged. - **Scope**: the list of changed files has nothing in `e2e/acceptance/**`, no migration and no path that I know to have a code owner. Deviations from the course are listed. The age message before the origin check (400 instead of 403 without `isAdult`) is documented in the plan, and nothing is created either way, so it is not a finding. Not checked, because I could not run commands: tests, types, lint, build, e2e and guards (I rely on verification round 1 and CI); the real order of origin check and hook over HTTP; contrast and screen reader behaviour in a browser; the Zod claim about `literal` and `refine`, which the tests cover only for `refine`. I did not open the desktop screenshot.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | nit | docs/runbooks/motion-safety.md:32 | The new text says that the table under "OpenAI is down" explains the code, and it explains `stopped` itself. The new log line can also say `unknown` (openai-safety-check.ts:135), which neither place explains, so a reader who meets it finds nothing. It should be very rare: `ask` turns the expected failures into a `SafetyCheckError`. | Add a few words, for example: `unknown` is an error that the adapter did not expect: write a bug ticket. |
| 2 | nit | docs/tickets/T-B.11.md:10 | The link `adr/0014-motion-safety-check.md` was copied from the roadmap. From docs/tickets/ it points to docs/tickets/adr/, which does not exist, so it is broken on GitHub. Line 38 has the correct `../adr/`. T-B.3, T-B.5 and T-B.8 have the same slip. | Change it to `../adr/0014-motion-safety-check.md` in this ticket; leave the older tickets alone. |

High risk: yes — The change adds a `hooks.before` to the Better Auth configuration. It runs before every auth endpoint and decides who can create an account, so it touches auth. The second review (`/security-review` or `/code-review`) must be recorded before the merge. There is no migration, upload, infrastructure or Motion cost change: the change in the safety check only adds a log line.

Verdict: **APPROVE**. Findings (blocker / major / minor / nit): 0 / 0 / 0 / 2.

Both nits were fixed after the review, in 0abf693.

## Metrics
- Model: claude-opus-5-6
- Second review (`/security-review` or `/code-review`, high-risk tickets only): ran (/code-review high: no important findings)
- Started / shipped: 2027-01-01 / 2027-01-01 (PR open)
- Review rounds: 1
- Findings (blocker / major / minor / nit): 0 / 0 / 0 / 2 (both fixed)
- Acceptance scenarios run (passed / total): 3 / 3 of this ticket. The browser scenarios of all shipped tickets passed, too
- CI runs until green: 1 so far (no red run; the green one is still to come)
- Rescue interventions (count, reasons): 0
- Learning interventions (count, what): 0

### Steps run by the driver
| Step | Result | Code | Model | Turns | Minutes | Output tokens | Cached tokens | Estimate, $ |
|---|---|---|---|---|---|---|---|---|
| plan | done | e3b0c44298fc | claude-opus-5-6 | 28 | 2.6 | 17136 | 860622 | 1.61 |
| implement | done | 415100375818 | claude-opus-5-6 | 29 | 4.5 | 19366 | 1497163 | 1.68 |
| verify | PASS | 415100375818 | claude-opus-5-6 | 23 | 19.4 | 10663 | 760743 | 1.05 |
| review | APPROVE | 415100375818 | claude-opus-5-6 | 30 | 0.8 | 5698 | 550360 | 1.05 |
| ship | done | 415100375818 | claude-opus-5-6 | 13 | 1.4 | 7049 | 472411 | 0.78 |
