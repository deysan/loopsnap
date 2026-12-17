# Epic 1 report — Auth forms

The sign-up and sign-in pages with client-side validation. There is no backend yet: the submit handlers are stubs until Epic 4. This report was written while T-1.3 ([#14](https://github.com/deysan/loopsnap/pull/14)) waits for the human's merge. Merge #14 first.

## What shipped
| Ticket | PR | Summary |
|---|---|---|
| T-1.1 | [#12](https://github.com/deysan/loopsnap/pull/12) | `/signup` and `/login` in an `(auth)` route group: centred layout, `AuthHeader` (heading and switch link with `next/link`), `AuthCard` |
| T-1.2 | [#13](https://github.com/deysan/loopsnap/pull/13) | Form primitives: shadcn `field` + RHF `Controller` in a typed `TextField` that ties the label, description and error to the input (`aria-invalid`, `aria-describedby`); Vitest + Testing Library in `web` |
| T-1.3 | [#14](https://github.com/deysan/loopsnap/pull/14) (open) | `signupSchema` / `loginSchema` (Zod 4), `SignupForm` / `LoginForm` with field errors, a submitting state, a form-level error on a failed submit and stub handlers; `TextField` `deps` |

## Demo
- Screenshots: `docs/tickets/assets/T-1.1-*.png` (sign-up on desktop, sign-in on mobile) and `docs/tickets/assets/T-1.3-*.png` (empty form, all errors at 375 px, login errors, dark theme). The T-1.3 files are in #14.
- Locally: `pnpm dev`, then open `http://localhost:3000/signup` and submit the empty form.
- CI on `main` after #13: [run 50156385079](https://github.com/deysan/loopsnap/actions/runs/50156385079), success. #14: all checks green on the first run.

## Deviations from the course
- **shadcn `form` is deprecated** (an empty registry stub for our `base-nova` style). We use `field` and RHF `Controller` with our own `TextField`. This is a tool change, already covered by [ADR 0001](../adr/0001-shadcn-base-library.md) (Base UI).
- **Links**: `next/link` instead of plain `<a>`. The lesson says Next.js intercepts plain `<a>`, but it does not, so every switch between the pages did a full page load.
- **The pages stay server components** with `metadata`. The forms hold default stub handlers, because a server component cannot pass a function to a client component.
- **Validation behaviour**:
  - An empty "Confirm Password" is an error. The course schema lets it through, because `"" === ""` passes the match check.
  - Name and email are trimmed.
  - The sign-up password is capped at 128 characters, Better Auth's default.
  - `noValidate` is set, so the browser's own validation bubble cannot hide our errors.
  - A failed submit shows an alert, not just `console.error`.
  - The stubs never log the password. The course logs it to the console.
- **Disabling while submitting** uses a native `<fieldset disabled>`. Done through RHF's `disabled` (the course pattern ported to RHF), the handler receives `{}`.

## Quality
- Tests added: unit and component tests in `web`: 46 (`TextField` 6, schemas 20, signup form 13, login form 7). Integration 0. e2e: no suite yet (T-4.3). All 17 acceptance scenarios were walked with a headless-Chromium script against a production build.
- CI status on main: green. #14 is green and waiting for the merge.
- Open follow-ups:
  - T-4.1: with real network waits, give focus back after a submit (the disabled fieldset drops focus to `<body>`). From the T-1.3 review, now in the roadmap.
  - T-4.3: one shared submit helper for server error mapping; a Playwright check for focus after a submit. When the Markdown scenarios become specs, scope `role="alert"` queries to the form: Next.js's `next-route-announcer` is a `role="alert"` element on every page.
  - The dark theme was only checked by setting the `.dark` class by hand. The switch arrives in T-5.1.

## Cost
$0. No cloud or AI accounts; no recurring cost.

## Agent process
- Tickets (by lane): 3 (full 1, light 2, you build 0).
- Acceptance scenarios: 17 in `e2e/acceptance/epic-1.md` (approved in #10). All 17 pass. None changed after approval.
- Review rounds total: 3 (1 per ticket). Findings blocker / major / minor / nit: 0 / 0 / 3 / 8. Second reviews: none needed (no auth logic, data or infra; the T-1.3 reviewer agrees and flags T-4.1 as needing one).
- Rescue interventions: 0.
- Learning interventions: 0.
- CI runs until green: 1 for each ticket.

## Retro
| Rescue intervention or repeated finding | Root cause | Fix (guard, CI check, skill edit, roadmap change) | PR |
|---|---|---|---|
| Guard blocks shell commands whose text mentions env files (T-1.1, T-1.2, T-1.3 twice) | The env rule matches command text on purpose, to fail safe. Review text and diff scans often quote it | No change, as in the Epic 0 retro: switching to Write/Edit is cheap, and a false negative would leak secrets | — |
| The T-1.3 ticket file was written without the template's Verification, Review and Metrics headings, so the first verification write went nowhere and had to be appended again | The author wrote the file by hand instead of copying `docs/templates/ticket.md`, as `run-ticket` says | No change to the factory: the rule exists and was not followed. The check that caught it (grep for the verdict line after writing) stays a habit | — |
| A browser check counted Next.js's route announcer as a form alert (T-1.3 verification) | `getByRole('alert')` queried the whole page | Note for T-4.3: scope alert queries in the Playwright specs to the form (in the follow-ups above) | — |
| The course's "disable while submitting" pattern sent `{}` once ported to RHF (T-1.3) | `isSubmitting` turns true before validation, and RHF leaves disabled fields out of the data | Caught by an exact-payload test, not by review. Kept as the pattern: component tests assert the exact submitted data | #14 |

- Autonomy: keep **MEDIUM**. `CLAUDE.md` keeps it until the Epic 3–4 gate (e2e tests in CI), and CODEOWNERS for the guard code is still open from Epic 0. The numbers so far support HIGH later: 0 rescues, 0 blockers or majors, and CI green on the first run in all three tickets.

## Learning notes
- [T-1.1 auth pages](../learning/T-1.1-auth-pages.md)
- [T-1.2 form primitives](../learning/T-1.2-form-primitives.md)
- [T-1.3 signup and login forms](../learning/T-1.3-signup-login-forms.md) (in #14)

## Decision needed
- Epic 2 (Postgres in Docker, the NestJS app, Drizzle) needs its acceptance scenarios (`e2e/acceptance/epic-2.md`) merged before T-2.1: the Definition of Ready in `docs/workflow.md` covers epics 1–12. They must be written by `write-acceptance` in a **separate session** from the one that implements Epic 2, then approved and merged by you. Epic 2's behaviour is mostly developer-facing (a healthy DB from `docker compose up -d`, `GET /api/health`), so the scenarios will be short.
- T-2.2 and T-2.3 are `· you build`: the agent prepares tests and scaffolding, and you write the core code.
- Then: merge #14 and this PR, run `write-acceptance` for Epic 2 in a new session, merge its PR and reply "continue".
