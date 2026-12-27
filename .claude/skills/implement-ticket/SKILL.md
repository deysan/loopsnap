---
name: implement-ticket
description: Implement a planned ticket on its own branch with small commits, tests and migrations, following the plan in the ticket file. Use as step 3 of a ticket, or to fix verify or review findings for a ticket.
---

# Implement a ticket

## Before coding

1. Read `## Plan` in `docs/tickets/<id>.md`, plus `## Verification` and `## Review` if you are here to fix findings.
2. `git switch main && git pull`, then create or switch to `feat/<id>-<slug>` (or `fix/…`, `infra/…`).
3. When you are here to fix findings, check each one against the code first. If a finding is wrong, leave the code as it is and write why under the review table. A blocker or major you reject goes back to the reviewer in the next round; you cannot close it yourself.
4. When you are here to fix a red CI run of the PR, add 1 to "CI runs to green" in the ticket's row of `docs/agent-metrics.md` and in its Metrics, in the same commit as the fix. No row yet: `ship-ticket` writes it.
5. Make sure the local stack runs: `docker compose up -d`, `pnpm install`. In an extra worktree only `pnpm install` (`.claude/skills/verify-change/SKILL.md → Extra worktree`). When you need `pnpm dev`, follow `→ Servers` in the same file. Set `Status: in-progress`.

## While coding

- Follow the task list in order and tick tasks in the ticket file as you finish them.
- Write the test with or before the code for each behaviour. Run the narrowest test command often (`pnpm --filter <app> test <pattern>`). After a change in `packages/trpc/src`, also a regenerated one, run it once through Turbo, or the app tests the old build: `pnpm turbo run test --filter=<app> -- <pattern>`. The same goes for `lint` and `check-types`.
- Database: change the Drizzle schema, then `pnpm --filter backend db:generate`. Read the generated SQL before committing it. Never edit an already merged migration; add a new one.
- Shared contracts go into `packages/trpc/src/schemas` first, then backend, then frontend.
- New env variable: add it to env validation, `.env.example` and the plan's Config list. Never write real secret values anywhere.
- Commit after each task with a Conventional Commit message that mentions the ticket id. Stage files by name, never `git add -A` or `git add .`: tools write files by themselves (pnpm, `next dev`, generators), and `git status` shows them before they slip into a commit.
- When the course code and the plan differ, follow the plan; when the plan is wrong, fix the plan first (one line saying why) and then the code.
- Never edit `e2e/acceptance/**` (the guard hook and CI block it). If a scenario looks wrong or impossible, explain why in the ticket file and set `BLOCKED: acceptance scenario <id> needs the human`.

## Pilot mode (`· you build` tickets)

1. Do the agent's tasks from the plan: write the tests first (they fail now), the scaffolding and the wiring.
2. Leave the human's parts as stubs with a `TODO(human): <one-line hint>` comment, so the code compiles and the tests fail for the right reason.
3. Add `## For the human` to the ticket file: each part to write, the file, the tests that cover it, and 1–3 pointers (docs or the learning note) instead of the solution.
4. Commit, push, set `Status: waiting-for-human-code`, post the "waits for your code" Slack message (`docs/workflow.md → Notify the human in Slack`) and stop.
5. When the human says "continue": read their commits, do not rewrite their code (suggest changes in the review instead, unless a test proves a bug), finish any remaining agent tasks, and hand over to `verify-change`.

## Quality bar

- TypeScript strict, no unexplained `any`, no `// @ts-ignore`, no disabled lint rules without a comment and a follow-up.
- Errors: `TRPCError` or Nest `HttpException` with meaningful codes and messages that are safe to show the user.
- UI: handle loading, empty, error and success states; keyboard and screen-reader basics (labels, focus, alt text).
- No dead code, no commented-out code, no stray `console.log` in committed code.
- Do not copy the reference code. Write it our way (`CLAUDE.md → Our code, not the author's`), reusing this repo's existing patterns.

## Finish

- All tasks ticked, all tests you wrote pass locally.
- If the epic has acceptance specs tagged with this ticket, run them before handing over: `ACCEPTANCE_TICKETS=<id> pnpm test:e2e --project acceptance --grep @<id>` (database up and migrated). Unit tests mock libraries (themes, menus, animations), so real browser behaviour often shows up only here. Fix failures now; they are part of implementing, not a verification round. `verify-change` still runs the full set.
- Update `CLAUDE.md` (commands) and `docs/architecture.md` if they changed.
- Push the branch. Set `Status: verifying` and hand over to `verify-change`.
