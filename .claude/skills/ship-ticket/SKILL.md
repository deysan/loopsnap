---
name: ship-ticket
description: Finish a verified and approved ticket - final learning note, progress board and metrics on the branch, PR, green CI, merge (or hand over to the human for merge). Use as step 6 of a ticket or when asked to "ship", "open PR" or "merge" a ticket.
---

# Ship a ticket

Nothing is pushed to `main` directly (branch protection), so everything the ticket changes, including its bookkeeping, goes into its own PR before the merge.

## Preconditions

- Latest `## Verification` verdict is PASS and latest `## Review` verdict is APPROVE in `docs/tickets/<id>.md`. If not, stop and hand back.

## Steps

1. **Finish the learning note** `docs/learning/<id>-<slug>.md` (Ukrainian):
   - fill "Where it lives in our code" with file paths and the key functions or components;
   - check that "Course vs now" and the self-check questions are complete;
   - add "What we changed compared to the course" from the plan's Deviations.
2. **Rebase** on the latest `main` and re-run `pnpm lint && pnpm check-types && pnpm test` if `main` moved.
3. **Open the PR** with `gh pr create`. If the branch changes `.github/workflows/**`, first check that `gh auth status` lists the `workflow` scope; without it GitHub answers HTTP 500 (not 403), so ask the human to run `gh auth refresh -s workflow` instead of retrying. Body from `.github/pull_request_template.md`: summary, ticket link, deviations from the course, test evidence, acceptance scenarios passed, screenshots, follow-ups.
4. **Close the loop on the branch** (one commit, `docs(<id>): close ticket`):
   - ticket file: `Status: shipped`, PR link, Metrics section filled;
   - `docs/progress.md`: status `shipped` and the PR link;
   - `docs/agent-metrics.md`: one row (see `docs/workflow.md → Metrics`), with rescue and learning interventions counted apart;
   - follow-up tickets: add them to `docs/roadmap.md` under the right epic, marked "follow-up of <id>".
   The board says `shipped` once this PR is merged; until then the PR itself shows the state.
5. **Wait for CI**. If it fails, fix on the branch (small commits), and if the fix is more than trivial, run `verify-change` again and update the metrics row (CI runs to green).
6. **Merge** when CI is green:
   - Autonomy HIGH and no gated area: `gh pr merge --squash --delete-branch`.
   - Autonomy MEDIUM, or the ticket touches a gated area (infra, production deploy, destructive migration): do not change the files again; tell the human the PR is waiting for them, post the "waits for your merge" Slack message (`docs/workflow.md → Notify the human in Slack`) and stop. The human reads the diff and the learning note and merges. A ticket whose file says `shipped` while its PR is still open is in the `waiting-for-human-merge` state; `run-ticket` checks this with `gh pr view` when it resumes.
7. **Report** to the human in 3–5 lines: what shipped (or is waiting for their merge), PR link, anything they should look at, the learning note path and its self-check questions.

## Rules

- Never merge with red or missing CI, unresolved blockers, or merge conflicts resolved without re-running tests.
- Never push to `main`; if something must change after the merge, it is a new small PR.
- Commit messages and PR text in English; the learning note in Ukrainian.
