# T-B.12 — Motion ready for production

Status: todo
Lane: full
Branch: feat/T-B.12-motion-ready-for-production
PR: —
Learning note: docs/learning/T-B.12-motion-ready-for-production.md

## Roadmap entry
What Motion still needs before it is deployed, and what needs no AWS account. Before T-13.6 ([order](#order-of-the-tickets-that-lead-to-aws)).
- **Follow-up of T-B.3**: refuse `ANIMATION_PROVIDER=mock` in production: it is the default, and every user would get the same yellow square.
- **Follow-up of T-B.6**: the worker takes up to 75 seconds to stop, with no reserve left. A request may take 60, and the 5 tries of a late cancel about 15 more, without the time that fal needs to answer them. Measure it and give the worker more time. **Fargate allows at most 120 seconds.**
- **Follow-up of T-B.11**: write the backend tests that `e2e/acceptance/checked-elsewhere.md` marks as "No test": "Parallax" is refused when the user has no loops left (AB.16); the cookie of a real session is not in the log (AB.28); the addresses of the files of a deleted loop answer 404 (AB.31); later loops change neither the date nor the version of the stored consent, and a loop can be made after agreeing to a changed text (both AB.34).
- **Follow-up of T-B.11**: the tests look for the key of fal only in errors. Check that it is not in the log either (AB.28).
- No paid request: the mock, ffmpeg and the fake servers are enough.
- **Done when**: with production settings the API and the worker refuse to start with the mock provider; the measured time to stop is in the ticket, fits into the 120 seconds and is the number that T-B.10 uses; each of the gaps above has a test that fails without the behaviour. Then the lines "No test" in `checked-elsewhere.md` are out of date: change them through `write-acceptance`.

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
