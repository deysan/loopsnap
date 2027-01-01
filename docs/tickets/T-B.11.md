# T-B.11 — The app is for people who are 18 or older

Status: todo
Lane: full
Branch: feat/T-B.11-the-app-is-for-people
PR: —
Learning note: docs/learning/T-B.11-the-app-is-for-people.md

## Roadmap entry
After T-B.8 and before real users. Decided by the human on 2026-12-31, because Google forbids apps that people under 18 are likely to use ([ADR 0014](adr/0014-motion-safety-check.md)). It lowers the risk; nobody has confirmed that it is enough for Google.
- Sign-up gets a checkbox "I am 18 or older", not ticked, between "Confirm Password" and "Create account". The API refuses a sign-up without `isAdult: true`, whoever sends it (scenarios A1.18, A1.19 and A3.16).
- Existing accounts need no confirmation later, because there are no real users yet.
- `fillSignup` and `registerUser` in `e2e/support/auth.ts` do not know the checkbox yet: the PR with the scenarios may change only `e2e/acceptance/`. Change them here, and look for other code that signs up users, such as the seed and the integration tests.
- **Afterwards**, on a `test/*` branch: the helpers in `e2e/acceptance/helpers/sign-up.ts` work with and without the checkbox only until this ticket has shipped. Let them insist on it.
- **Follow-up of T-B.8** (review round 3, a nit): `askWhoIsToBlame` in `openai-safety-check.ts` drops the error when one of the two extra requests fails, so the refusal becomes `photo_and_prompt_refused` and nobody sees why. Log a warning with only the code of the `SafetyCheckError`, never the text of an answer, and name that line in `docs/runbooks/motion-safety.md`. It is here because this is the next ticket, not because it belongs to the sign-up.

## Course findings
<!-- analyze-lesson -->

## Plan
<!-- plan-ticket: Goal · Scope / Out of scope · Design · Tasks · Test plan · Acceptance criteria · Risks · Deviations from course -->

## For the human
<!-- only for `· you build` tickets: the parts the human writes, their files and tests, and pointers -->

## Verification (round 1)
<!-- verify-change: commands and results · acceptance criteria table · screenshots · verdict -->

## Review (round 1)
<!-- review-change: findings table · verdict -->

## Metrics
- Model:
- Second review (`/security-review` or `/code-review`, high-risk tickets only):
- Started / shipped:
- Review rounds:
- Findings (blocker / major / minor / nit):
- Acceptance scenarios run (passed / total):
- CI runs until green:
- Rescue interventions (count, reasons):
- Learning interventions (count, what):
