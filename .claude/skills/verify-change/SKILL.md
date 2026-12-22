---
name: verify-change
description: Prove a ticket branch works - run lint, types, tests, build, migrations and e2e, check each acceptance criterion with evidence, and smoke-test the UI. Use as step 4 of a ticket or when asked to "verify", "check" or "test" a change.
---

# Verify a change

Goal: evidence, not belief. Every acceptance criterion gets a concrete proof.

## Automated checks (from the repo root)

Run each check once. In round 2 and later, run what failed and what the fix can affect; CI runs everything again on the PR. Repeat a passing test only to pin down a flaky one.

1. `pnpm lint`
2. `pnpm check-types`
3. `pnpm test`
4. `pnpm build`
5. When the branch changes the schema or a migration, apply the migrations to an empty database. Use a throwaway compose project: `docker compose down -v` on the normal one wipes the human's development data.
   ```sh
   POSTGRES_PORT=5434 docker compose -p loopsnap-verify --env-file .env.example up -d --wait
   DATABASE_URL=postgresql://loopsnap:loopsnap@localhost:5434/loopsnap pnpm --filter backend db:migrate
   docker compose -p loopsnap-verify --env-file .env.example down -v
   ```
   Then check that `db:generate` produces no new migration (schema and migrations agree).
6. `ACCEPTANCE_TICKETS=<id> pnpm test:e2e` when the ticket touches UI, auth, uploads or any user flow. One run covers our own e2e tests and the acceptance scenarios below.
7. Security quick scan of the diff (`git diff main...HEAD`): no secrets or tokens, no `.env` files, no course transcripts, no disabled checks, no new `any`.

Record each command with pass or fail and the important output lines (failing test names, error messages). Do not paste huge logs.

## Acceptance criteria

Go through the numbered criteria in `## Plan`. For each one write: `✅ / ❌ — evidence`, where evidence is a test name, a command result, an HTTP response or a screenshot path.

## Acceptance scenarios (holdout)

Check `e2e/acceptance/epic-<n>.md` for scenarios whose `Tickets:` line names this ticket or an earlier one.
- If the epic has a `.spec.ts`, take the results from check 6: it runs the scenarios tagged with this ticket and every shipped ticket (add `--project acceptance` to run only those). If no scenario of this ticket appears in the output although it has some, that is a FAIL, not a pass.
- If there is only Markdown (epics 1–4), walk each scenario in a real browser and record what you saw, with a screenshot.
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
