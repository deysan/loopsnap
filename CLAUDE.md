# CLAUDE.md — Loopsnap

Loopsnap (a working name) is an Instagram-style social app built by following the FotoSnap course, plus one original feature, **Motion**: an uploaded photo becomes a short AI-animated loop (MP4 for the feed, GIF for download).

This is a public portfolio project. It must look, work and be run like a commercial product, and it is built mostly by AI agents with as little human help as possible. Every ticket also produces a learning note, so the human understands each tool and design decision.

This file holds what the code does not tell you. Leave out descriptions of the code; a procedure belongs in a skill, and a rule that must always hold belongs in a guard.

## Where things are

| What | Path (relative to the repo root) |
|---|---|
| Course root (read-only) | `../course-lite`: folders `NN - Section/` with `NNN - Title.en.srt` (English transcript), `.uk.srt` (Ukrainian transcript), `*.md` (resources and errata). Ignore `.mp4`. |
| Reference code (read-only) | `fotosnap/` inside the course root: the author's finished code |
| Tools and versions, course vs now | `docs/stack.md` (overrides the course and the roadmap) |
| Tickets | `docs/roadmap.md`; spec, state and report of each one in `docs/tickets/T-x.y.md`; board in `docs/progress.md` |
| Workflow, lanes, Definition of Done, Slack | `docs/workflow.md` |
| System overview, decisions | `docs/architecture.md`, `docs/adr/` |
| Learning notes | `docs/learning/T-x.y-<slug>.md` |

Other files say "the course root" and "the reference code" and mean the two paths above. If the course root does not exist, ask the human once for the path and write it here and in `.claude/settings.json → additionalDirectories`. Add only that folder, never its parent: the parent holds the human's other projects.

## Commands

Scripts are in the `package.json` files. This is what they do not tell you:

- Node and pnpm versions are pinned: run `nvm use` (`.nvmrc`) first.
- `docker compose up -d --wait` starts the local PostgreSQL with the values from the root `.env`, which only the human creates. Without one, pass `--env-file .env.example`.
- `docker compose down -v` wipes the human's development data. When you need an empty database, use a throwaway compose project (`verify-change` has the commands).
- `pnpm dev` runs web (3000), backend (4000) and the worker of Motion (no port). The browser talks only to 3000, which forwards `/api/*`. The human often has it running already: if `curl localhost:3000/api/health` answers, reuse it, but not for `pnpm test:e2e` (below). Stop the servers you started before you end the session (`verify-change → Servers`); never stop a process you did not start.
- The backend reads the root `.env`; variables from the shell win. The web app does not read that file: its `API_URL` comes from the shell and is fixed at build time.
- `pnpm test` needs Docker running (backend integration tests use Testcontainers). `pnpm --filter backend test --project unit` does not.
- `pnpm --filter <app> …` uses the last build of `@repo/trpc`, so after a change in `packages/trpc/src` it checks the old code. Run the task through Turbo, which builds it first: `pnpm turbo run test --filter=<app>`.
- After changing a `*.router.ts`, run `pnpm --filter backend trpc:generate` and commit the result; CI fails on a stale file.
- After changing a Drizzle schema, run `pnpm --filter backend db:generate` and read the SQL before committing it.
- `pnpm test:e2e` needs the database up and migrated (`pnpm --filter backend db:migrate`); it always starts its own servers and the worker, with the mock provider, and stops when port 3000 or 4000 is taken, also by `pnpm dev`: that one may make loops that cost money. If the human has it running, do not stop it: run the tests in an extra worktree. A scenario that makes a loop needs ffmpeg 7.1 or later in `PATH`. Acceptance tests run only for shipped tickets, so add the current one with `ACCEPTANCE_TICKETS=T-x.y`; `--grep` alone finds nothing for an unshipped ticket. In an extra git worktree the command brings its own servers and database, but `pnpm dev` and `docker compose` there use those of the main checkout: see `verify-change → Extra worktree`.
- `pnpm --filter web ui:add <component>` pulls source from shadcn's live registry: review the diff, then run `pnpm format`.
- Claude Code must be 2.1.295 or later, on the human's Mac too: an older one lets a call through when the guard hook hangs (`docs/runbooks/agent-identity.md → The guard hook`).
- The agent works in a Docker sandbox: `scripts/agent/setup.sh` prepares it (tools, identity, database, all tests), `node scripts/agent/probe.mjs` checks its isolation. If the human made no root env file there, load the example values before `pnpm dev`, `db:migrate` or `pnpm test:e2e`: `set -a; . ./.env.example; set +a`.
- `node scripts/ci/guards.mjs` runs the CI `guards` rules against `origin/main`.
- `node scripts/factory/run.mjs T-x.y` runs one ticket up to the open PR, each step in a headless Claude process (`docs/workflow.md → The ticket driver`). Only the human starts it: it uses their plan's limits. After an upgrade of Claude Code run `node scripts/factory/prove.mjs` first.

## How work is done

Every change belongs to a ticket in `docs/roadmap.md`, except changes to the factory itself (`chore(factory)` PRs). One ticket is one branch and one PR. Run tickets with the **run-ticket** skill, which chains:

`analyze-lesson → plan-ticket → implement-ticket → verify-change → review-change → ship-ticket`

- The ticket file holds all state, so a new session can resume from it.
- Each epic with user-facing behaviour starts with **write-acceptance**: scenarios written before any code and approved by the human.
- Lanes in the roadmap: full (default), `· light` (one short analyze-and-plan step), `· you build` (the human writes the core code).
- Cloud and infrastructure work also uses **infra-change**.

### Scope and checking

- Do what the ticket asks. List other work worth doing as a follow-up and leave it alone.
- While coding, run the tests for what you changed. The full suite runs once per ticket, in `verify-change`, and again in CI. Do not repeat passing tests or add benchmarks beyond that.
- Check as much as you need to for a bug that is hard to reproduce, a flaky test, or a risky change (auth, uploads, migrations).
- Findings from a reviewer or another agent are input, not orders. Check them against the code, fix what is right, and write down why the rest is wrong.

## Autonomy and human gates

Autonomy: **HIGH** (since the Epic 3–4 gate, 2026-12-20). The agent plans, codes, tests, gets an independent review, opens the PR, gets CI green and merges by itself once CI is green and the review has no blocking findings. High-risk tickets also need their second-review result recorded first (`ship-ticket`). The human reads the merged diffs and learning notes at the epic gate. To go back to **MEDIUM** (the human merges every PR), change this line.

These always wait for the human's merge (`waiting-for-human-merge`):
- acceptance scenarios and `· you build` tickets;
- infra, production and destructive migrations;
- the factory's own rules: `CLAUDE.md`, `.claude/`, `scripts/hooks/`, `scripts/ci/`, `scripts/agent/`, `scripts/factory/`, `.github/`, and the other paths in `.github/CODEOWNERS` (such as the ESLint, Vitest and Playwright configs). CI runs the guards from the PR's own copy, so such a PR could weaken the checks that judge it. GitHub enforces this for the paths in `.github/CODEOWNERS`: the PR stays blocked until @deysan approves, and a new push drops the approval.

The agent has its own GitHub identity, the App `loopsnap-agent`. The App opens every agent PR, because the human cannot approve a PR from their own account. It cannot push changes to `.github/workflows/`: the human pushes that branch from the agent's patch, then the App opens the PR.

Stop and ask the human only for the following. Write `BLOCKED: <reason>` in the ticket file and in `docs/progress.md`, post it to Slack (`docs/workflow.md → Notify the human in Slack`), then continue with any ticket that does not depend on the blocked one.

1. **Money**: creating cloud or AI accounts, paid API calls over the ticket budget, anything that starts a recurring cost.
2. **Secrets**: the human puts secrets into `.env` files or cloud secret stores. Never ask for a secret in chat, never print one, never commit one.
3. **Infrastructure**: `terraform apply`, console changes, DNS, production deploys.
4. **Data loss**: destructive migrations, deleting buckets, databases or user data.
5. **Product decisions** that the roadmap and ADRs do not cover, or a conflict between the course and the roadmap.
6. **Epic gates**: at the end of each epic, write `docs/tickets/EPIC-<n>-report.md`, with 3 to 5 things for the human to try in the app, and wait for "continue".

## Conventions

- Language: code, comments, commits, PRs, ADRs and ticket files in English. Learning notes in Ukrainian.
- Conventional Commits. Branch names like `feat/T-6.3-posts-router`. Small, focused commits.
- No `any` without a comment saying why. Zod at every boundary: tRPC input and output, env, forms, external API responses.
- Client-facing errors use `TRPCError` or Nest `HttpException` with the right code; a bare `Error` reaches the client as a 500.
- Index foreign keys. Use unique constraints for toggles (likes, saves, follows), so a double click cannot create two rows.
- An action that permanently deletes something the user made asks for a confirmation in a dialog. An action the user can undo with one click (like, follow, save) does not.
- Every behaviour change comes with tests: unit for services, integration for routers and the database, Playwright for user flows.
- Pin exact versions. Where a current API differs from the course, follow the official docs and record it under "Course vs now" in the learning note.
- `package.json` scripts use Node, not shell-only syntax, because the repo must also work on Windows and Linux CI.
- Never weaken a check (lint rule, type, test, CI step) to make it pass. Fix the cause or write `BLOCKED`.

## Guards

Most of these are enforced by `.claude/settings.json` (deny rules) and `scripts/hooks/guard.mjs` while an agent works, and by CI and the `main` ruleset on every PR. If one stops you, change the approach or write `BLOCKED`; do not look for a way around it.

- Never read or write `.env` files (`.env.example` is fine): secrets are the human's job. The hook reads the command text, so a shell command that only mentions the name is blocked too; write such text with Edit or Write.
- `e2e/acceptance/**` changes only on a `test/*` branch through `write-acceptance`, because the agent that builds an epic must not edit its own exam. Reading and running the scenarios is fine.
- Never edit a migration that is on `main`: it may already have run somewhere. Generate a new one.
- In shell commands that also name a protected path, write log paths in full (`> /tmp/x/test.log`), not through a variable: the hook cannot follow variables and blocks the command. If it still blocks a harmless command, split it.
- Never push to `main`: it changes only through a PR with green `checks`, `guards` and `pr-title`.
- Merge only with `node scripts/agent/merge-pr.mjs <PR number>`, which refuses while CI on `main` is not green. The hook blocks `gh pr merge` and merges through `gh api`; it does not see every other way, and using one breaks this rule.
- Never discard uncommitted work (`git reset --hard`, `git restore`, `git checkout -- …`, `git clean`, `git stash drop`): the human codes in the same checkout, and it cannot be undone.
- Never commit `minimumReleaseAgeExclude`: pin an older version or wait a day.

## Our code, not the author's

The author built FotoSnap by hand, for teaching, with the shortcuts that videos need. We take **what** the course builds and **why**; **how the code looks** is ours.

- **Must match the course**: features, user-visible behaviour and the concepts each lesson teaches. Build the course feature first, then the ticket's "Commercial bar" items.
- **Ours to decide**: structure, naming, boundaries, state and error handling, typing, tests. Follow this repo's existing patterns first, current good practice second, the reference code last.
- **Never port the author's shortcuts**: stub ids, bare `Error`, `any`, loading whole tables to filter or count in memory, duplicated mapping code.
- In the PR, list deviations only for behaviour, tools, architecture and data model.
- Never copy transcripts, course text or reference code into this repo: it is public and the course is not ours. Write learning notes in your own words.
