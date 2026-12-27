---
name: ship-ticket
description: Finish a verified and approved ticket - final learning note, progress board and metrics on the branch, PR, green CI, merge (or hand over to the human for merge), CI on main checked after it. Use as step 6 of a ticket or when asked to "ship", "open PR" or "merge" a ticket.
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
2. **Rebase** on the latest `main` if it moved. CI checks the result; run the affected tests locally only when you resolved a conflict.
3. **Open the PR** with `gh pr create`. The PR must come from the App (`gh` in the sandbox does that): the human cannot approve a PR from their own account. If the branch changes `.github/workflows/**`, the App's push is rejected: give the human a patch, ask them to push it as a branch, then open the PR as usual (proven with #122) and do not push to that branch. If GitHub refuses the PR, do not retry: give the human the exact error; the fallback is in `docs/runbooks/agent-identity.md → Daily use`. Body from `.github/pull_request_template.md`: summary, ticket link, deviations from the course, files that run code (one line for each `runs-code` warning of `guards`), test evidence, acceptance scenarios passed, screenshots, follow-ups.
4. **Second review** (high-risk tickets only: auth, authorization, uploads, migrations on existing data, infra, Motion cost control; see `docs/workflow.md → Review severity`). If the ticket's Metrics line "Second review" does not already say `ran` or `skipped`, ask the human with AskUserQuestion, naming the ticket and the PR:
   - **Run `/security-review` now** (recommended): run it on the branch and append its findings to the latest `## Review` round as "Second review". Blocker or major findings send the ticket back to `implement-ticket`, then verify and review again.
   - **I run `/code-review` myself**: wait for the human's result and append it the same way.
   - **Skip**: only with the human's reason.
   Write the answer into the Metrics line as `ran (<command>, <date>, findings by severity)` or `skipped (<reason>)`, and into the `docs/agent-metrics.md` row. Never leave it as "requested" or "not run yet", and never hand a high-risk ticket over for merge before this step is done. Not high-risk: write `not needed`.
5. **Close the loop on the branch** (one commit, `docs(<id>): close ticket`):
   - ticket file: `Status: shipped`, PR link, Metrics section filled;
   - `docs/progress.md`: status `shipped` and the PR link;
   - `docs/agent-metrics.md`: one row (see `docs/workflow.md → Metrics`), with rescue and learning interventions counted apart. "CI runs to green" is 1 plus the red `CI` runs that the branch already has (`gh run list --workflow CI --branch <branch> --json conclusion`; cancelled ones do not count). The 1 is the green run still to come. This step can run again after a fix: a higher number that is already there stays. Never write "see PR";
   - after the row, run `pnpm factory:dashboard`. If it names a malformed record, fix the record before you commit, not the parser;
   - follow-up tickets: add them to `docs/roadmap.md` under the right epic, marked "follow-up of <id>".
   The board says `shipped` once this PR is merged; until then the PR itself shows the state.
6. **Wait for CI**. If it fails, fix on the branch (small commits), and if the fix is more than trivial, run `verify-change` again. Every red run adds 1 to "CI runs to green", in the metrics row and in the ticket file, in the same commit as the fix.
7. **Merge** when CI is green:
   - Autonomy HIGH (`CLAUDE.md → Autonomy and human gates`), not a `· you build` ticket and no gated area (that section lists them): `node scripts/agent/merge-pr.mjs <PR number>` as a background command, because it waits up to 30 minutes for a running CI on `main`. Then switch to `main` and pull. The ticket waits for nobody, so post no Slack message for it.
     - The script merges only on a green `main`; its header lists what it checks. The hook refuses `gh pr merge` and merges through `gh api`: do not look for another way.
     - It refuses because `main` is red: fix `main` first (step 8). Only the PR that fixes it is merged with `--fixes-red-main "<reason>"`; the reason goes to the PR as a comment.
     - It says that the PR waits for the human: treat it as the next point.
   - Autonomy MEDIUM, a `· you build` ticket, or the ticket touches a gated area: do not run the script and do not change the files again; tell the human the PR is waiting for them (for paths in `.github/CODEOWNERS`: for their approval on GitHub, which any later push drops), post the "waits for your merge" Slack message (`docs/workflow.md → Notify the human in Slack`) and stop. The human reads the diff and the learning note and merges. A ticket whose file says `shipped` while its PR is still open is in the `waiting-for-human-merge` state; `run-ticket` checks this with `gh pr view` when it resumes.
8. **Check CI on `main`** after every merge, before the next ticket starts. A green PR is not enough: the run on `main` is a new one and can fail on a flaky test.
   - Find the run by the full SHA of the merge commit (a short one finds nothing): `gh run list --workflow CI --branch main --commit "$(git rev-parse origin/main)"`, after `git fetch`. Then wait for it: `gh run watch <run id> --exit-status`.
   - Red: read the log (`gh run view <run id> --log-failed`) and fix the cause in a small PR before anything else. Do not only run it again: a test that passes the second time is flaky, and that is a failure too. If you cannot fix it, write `BLOCKED`.
   - When the human merges the PR, the session that continues does this check first.
9. **Report** to the human in 3–5 lines: what shipped (or is waiting for their merge), PR link, the result of CI on `main`, anything they should look at, the learning note path and its self-check questions.

## Rules

- Never merge or hand over a high-risk ticket without a recorded second-review result (step 4).
- Never merge with red or missing CI, unresolved blockers, or merge conflicts resolved without re-running tests.
- Never start the next ticket while CI on `main` is running or red (step 8).
- Never push to `main`; if something must change after the merge, it is a new small PR.
- Commit messages and PR text in English; the learning note in Ukrainian.
