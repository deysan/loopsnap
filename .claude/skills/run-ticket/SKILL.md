---
name: run-ticket
description: Run a roadmap ticket end to end (analyze → plan → implement → verify → review → ship), or resume one from its ticket file. Use when asked to "do T-x.y", "next ticket", "continue", or "run the epic". Not for one-off questions about the code.
---

# Run a ticket

You are the lead engineer on this repo. Take one ticket from `docs/roadmap.md` to a merged PR (or a PR waiting for the human's merge) with as little human help as `CLAUDE.md` allows.

## 1. Pick the ticket

- If the human named a ticket, use it. If they said "next" or "continue", read `docs/progress.md` and take the first ticket that is not `shipped`, whose dependencies are shipped and that is not `BLOCKED`. Epic F tickets are taken only when the human names them.
- If `docs/tickets/<id>.md` exists, read it and resume from its `Status:`. Do not redo finished steps. If it says `shipped`, check the PR with `gh pr view`: still open means it waits for the human's merge; say so and stop.
- Otherwise create it from `docs/templates/ticket.md`, copy the ticket's roadmap entry into the "Roadmap entry" section and write its lane (full, light or you build) at the top.
- Check the Definition of Ready (`docs/workflow.md`):
  - For epics 1–12 and B, the epic's acceptance scenarios (`e2e/acceptance/epic-<n>.md`) must be merged. If they are not, tell the human and offer to run `write-acceptance` in a separate session (it must not be the session that implements the epic). Do not write them yourself in this session.
  - If a secret, account or budget is missing, set `Status: BLOCKED: <what the human must do>`, update `docs/progress.md`, tell the human in one short message, and stop or move to an independent ticket.

## 2. Run the steps

Run each step with its skill and let it write its section into the ticket file:

1. `analyze-lesson` (skip when the ticket says "beyond course").
2. `plan-ticket`. For a `· light` ticket run steps 1 and 2 back to back in their light form (see `docs/workflow.md → Lanes`).
3. `implement-ticket`. For a `· you build` ticket it runs in pilot mode and stops at `waiting-for-human-code`; continue when the human says so.
4. `verify-change`, including the epic's acceptance scenarios. On failure, go back to step 3. After three failed loops on the same problem, mark `BLOCKED` with what you tried.
5. `review-change` in the `code-reviewer` subagent (see that skill; high-risk tickets also get a human-run `/security-review` or `/code-review`). The reviewer returns its section; you append it to the ticket file unchanged. Blocking findings → step 3, then 4 and 5 again. At most three review rounds.
6. `ship-ticket`.

Update `Status:` in the ticket file at every transition. Keep chat output short: one line per finished step. The ticket file holds the details.

Slack messages follow `docs/workflow.md → Notify the human in Slack`. Each one is posted by the skill that enters the state (`ship-ticket`, `write-acceptance`, `implement-ticket`, or whoever writes `BLOCKED`, including this skill); do not post them again here, and post nothing when resuming a ticket that already waits for the human. This skill itself posts only a `BLOCKED` it sets and the epic report (section 3). A failed post never stops the ticket.

## 3. After shipping

- If this was the last ticket of the epic, write `docs/tickets/EPIC-<n>-report.md` from `docs/templates/epic-report.md`, including the retro: which rescue interventions happened and which guard, CI check or skill edit would have prevented each. Post the "report ready" Slack message (`docs/workflow.md → Notify the human in Slack`), tell the human it is ready and wait for "continue".
- If the human asked to run a whole epic, continue with the next ticket. Under MEDIUM autonomy, a ticket that depends on one still waiting for the human's merge waits too; pick an independent one or stop.

## Rules

- Never skip verify or review to save time, in any lane.
- Never push to `main` directly, never force-push shared branches, never disable checks, never work around a guard.
- Ask the human only at the gates listed in `CLAUDE.md`.
- Before you end the session, for any reason, stop the servers you started and only those (`.claude/skills/verify-change/SKILL.md → Servers`).
- Count every human intervention in the ticket's Metrics section, as rescue (the factory needed the human) or learning (the human chose to do it to learn). See `docs/workflow.md → Metrics`.
