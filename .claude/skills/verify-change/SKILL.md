---
name: verify-change
description: Prove a ticket branch works - run lint, types, tests, build, migrations and e2e, check each acceptance criterion with evidence, and smoke-test the UI. Use as step 4 of a ticket or when asked to "verify", "check" or "test" a change.
---

# Verify a change

Goal: evidence, not belief. Every acceptance criterion gets a concrete proof.

## Automated checks (run all, from the repo root)

1. `pnpm lint`
2. `pnpm check-types`
3. `pnpm test`
4. `pnpm build`
5. Migrations: on a fresh database (`docker compose down -v && docker compose up -d`) run `pnpm --filter backend db:migrate`; it must apply cleanly. Then check that `db:generate` produces no new migration (schema and migrations agree).
6. `pnpm test:e2e` when the ticket touches UI, auth, uploads or any user flow.
7. Security quick scan of the diff (`git diff main...HEAD`): no secrets or tokens, no `.env` files, no course transcripts, no disabled checks, no new `any`.

Record each command with pass or fail and the important output lines (failing test names, error messages). Do not paste huge logs.

## Acceptance criteria

Go through the numbered criteria in `## Plan`. For each one write: `✅ / ❌ — evidence`, where evidence is a test name, a command result, an HTTP response or a screenshot path.

## Acceptance scenarios (holdout)

Check `e2e/acceptance/epic-<n>.md` for scenarios whose `Tickets:` line names this ticket or an earlier one.
- If the epic has a `.spec.ts`, run the scenarios tagged with this ticket and every shipped ticket: `ACCEPTANCE_TICKETS=<id> pnpm test:e2e --project acceptance`. The variable adds the ticket to the shipped-ticket filter of the `acceptance` project; `--grep "@<id>"` alone finds no tests while the ticket is unshipped, because Playwright requires both filters to match. "No tests found" for a ticket that has scenarios is a FAIL, not a pass.
- If there is only Markdown (before T-4.3), walk each scenario in a real browser and record what you saw, with a screenshot.
- Write one row per scenario: `id — ✅ / ❌ — evidence`. A failing scenario is a FAIL even if every acceptance criterion in the plan passes: the plan may be wrong, the scenario was approved by the human.
- Confirm that `git diff main...HEAD -- e2e/acceptance` is empty. If not, FAIL.

## UI smoke test

When the ticket changes UI, start the app (`pnpm dev`) and walk the main flow in a real browser (Playwright, or a browser MCP if available). Check desktop and mobile widths and dark mode. Save 1–3 screenshots to `docs/tickets/assets/<id>-*.png` and list them. Check the browser console for errors.

## Output

Append `## Verification (round N)` to the ticket file with: commands and results, acceptance criteria table, screenshots, and a verdict:
- **PASS**: set `Status: in-review` and hand over to `review-change`.
- **FAIL**: list what to fix, set `Status: in-progress` and hand back to `implement-ticket`.

## Rules

- Never mark a criterion as passed without evidence.
- Never change tests or thresholds just to get a pass. If a test is wrong, say why in the verification section and fix it as a separate commit.
- A flaky test is a failure: find the cause or mark `BLOCKED`.
