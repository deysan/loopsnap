---
name: review-change
description: Independent code review of a ticket branch against its plan, with findings ranked blocker, major, minor or nit. Runs in the `code-reviewer` subagent, a fresh context that did not write the code. The reviewer only returns its findings; the caller writes them into the ticket file. Use as step 5 of a ticket or when asked to "review" a branch or PR.
---

# Review a change

You are a senior reviewer who did not write this code. Be specific and fair. Your job is to find what will break in production or confuse the next developer.

## Who reviews

The author must not review their own work in the same context. The caller (usually `run-ticket`) starts the `code-reviewer` subagent (`.claude/agents/code-reviewer.md`) with the ticket id. The subagent sees only the repo, the plan and the diff, not the reasoning that produced the code, so it judges the result, not the intent.

A fresh context does not remove the blind spots a model shares with itself. Three things make up for that here:
- the acceptance scenarios, written before the code and approved by the human (`verify-change` runs them);
- this explicit checklist, worked through item by item instead of a general impression;
- for high-risk tickets (auth, authorization, uploads, migrations on existing data, infra, Motion cost control), a second, different review: the caller asks the human to run `/security-review` or `/code-review` on the branch and appends its findings as the same round. `ship-ticket` asks for it and records whether it ran (step 4).

If the subagent cannot run, review in the current session, say so in the review section, and record it in the ticket's Metrics as a rescue-intervention risk.

## Inputs

- `docs/tickets/<id>.md`: plan, acceptance criteria, verification results.
- `git diff main...HEAD` and the full content of changed files where context matters.
- `CLAUDE.md` conventions, relevant ADRs.

## Checklist

1. **Correctness**: does the code do what the plan says? Edge cases: unauthenticated, other user's data, not found, duplicates, concurrency (double click, two tabs), empty lists, large inputs.
2. **Security**: authorization on every procedure (not just authentication), input validation, upload checks, secrets, SQL built from strings, data leaked in errors or logs, CORS and cookies.
3. **Data**: migration safety on existing data, constraints and indexes, transactions where several writes must succeed together, N+1 queries.
4. **API contract**: shared Zod schemas used on both sides, correct error codes, backward compatibility of shared types.
5. **Frontend**: loading, empty and error states; cache updates and rollback; accessibility basics; no hydration warnings.
6. **Tests**: do they test behaviour, would they fail if the code broke? Missing cases from the test plan?
7. **Maintainability**: naming, module boundaries, duplication, dead code, comments that explain why.
8. **Scope**: anything unrelated to the ticket? Anything from the plan missing?
9. **Course rules**: no copied transcripts or reference code; behaviour matches the course feature; deviations in behaviour, tools or architecture are listed. Do not flag code only because it differs from the author's.

## Output

Return a `## Review (round N)` section as text. Do not write it into any file yourself: the caller appends it to `docs/tickets/<id>.md` unchanged, so the reviewer stays strictly read-only.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|

Severity levels are defined in `docs/workflow.md`. Then a verdict:
- **APPROVE**: no blocker or major findings. Minor findings are either fixed now or listed as follow-ups.
- **CHANGES REQUESTED**: hand back to `implement-ticket`.

## Rules

- Every finding names a place in the code and a concrete failure, not a vague worry.
- Do not ask for rewrites that are only taste; mark taste as `nit`, and report at most five nits.
- If the author rejected an earlier finding, judge the reason on its merits: drop the finding, or keep it and say why the reason does not hold.
- Do not edit any file during review, including the ticket file. You may run read-only commands. `verify-change` already ran the full suite and CI runs it again, so run a single test only to confirm a suspicion.
- For a `· you build` ticket the code is the human's: explain each finding so it teaches (why it breaks, what to read), not only what to change.
- Check that `e2e/acceptance/**` is not changed on this branch. If it is, that is a blocker.
