# CLAUDE.md — Loopsnap

> **Loopsnap** is a working name. To rename the project, change it here and in `README.md`. Nothing else depends on it.

Loopsnap is an Instagram-style social app with a feed, stories, likes, comments, follows, profiles and saved posts. It is built by following the FotoSnap course and adds one original feature, **Motion**: users turn an uploaded photo into a short AI-animated loop (MP4 for the feed, GIF for download).

This is a public portfolio project. It must look, work and be run like a commercial product, and it is built mostly by AI agents with as little human help as possible. Every ticket also produces a learning note, so the human understands each tool and design decision.

## Where things are

| What | Path (relative to the repo root) |
|---|---|
| Course root (read-only) | `../course-lite`: folders `NN - Section/` with `NNN - Title.en.srt` (English transcript), `.uk.srt` (Ukrainian transcript), `*.md` (resources and errata). Ignore `.mp4`. |
| Reference code (read-only) | `fotosnap/` inside the course root: the author's finished code. A source of understanding, not a target to match (see "Our code, not the author's"). |
| Stack decisions (what we keep or change vs the course) | `docs/stack.md` |
| Roadmap, all tickets | `docs/roadmap.md` |
| Workflow, gates, Definition of Done | `docs/workflow.md` |
| Ticket specs and reports | `docs/tickets/T-x.y.md` |
| Learning notes | `docs/learning/T-x.y-<slug>.md` |
| Architecture decisions | `docs/adr/NNNN-<slug>.md` |
| Status board and metrics | `docs/progress.md`, `docs/agent-metrics.md` |
| Templates | `docs/templates/` |
| Skills | `.claude/skills/` |
| Subagents | `.claude/agents/` (`code-reviewer`) |
| Project settings and hooks | `.claude/settings.json` (shared, committed), `scripts/hooks/`; personal overrides go in `.claude/settings.local.json` (not committed) |
| PR template | `.github/pull_request_template.md` |

This table is the only place that names the course path. Other files say "the course root" and "the reference code" and mean these two paths. If the course root does not exist, ask the human once for the path and write it here (and in `.claude/settings.json → additionalDirectories`).

## Stack

The course is a guide, not a spec. **`docs/stack.md` is the source of truth** for tools and versions; it overrides the course and this file where they disagree.

Short version (2026-12): pnpm 12 workspaces + Turborepo; TypeScript 6; Next.js 16 (App Router, `proxy.ts`), React 19, Tailwind CSS v4, shadcn/ui, React Hook Form, Zod 4; NestJS 12; tRPC 11 through `nestjs-trpc` 2.x with the TanStack React Query client; Better Auth through `@thallesp/nestjs-better-auth`; Drizzle ORM (0.45 stable) + PostgreSQL; Multer + a `StorageProvider` (local or S3); Vitest + Testcontainers + Playwright; ESLint CLI; Docker; GitHub Actions; AWS (hosting choice in T-13.0), S3, RDS, Route 53, ACM; Vercel for the web app; Terraform; a job queue with a worker and an AI video provider behind an adapter for Motion.

Pin exact versions. Where a current API differs from the course, follow the official docs and record the difference under "Course vs now" in the learning note.

## Commands

Keep this list true. Add each command in the ticket that creates it.

- `pnpm install`: install everything and the git hooks (lefthook: commitlint on `commit-msg`; `scripts/prepare.mjs` skips them in CI, without `.git` and on `--prod` installs). Node version: `.nvmrc` (`nvm use`)
- `pnpm dev`: run web (3000) and backend (4000, `nest start --watch`, routes under `/api`, `GET /api/health`, Better Auth under `/api/auth`, tRPC under `/api/trpc`, image upload `POST /api/upload/image`, stored images served publicly under `/api/uploads/<key>` from `UPLOAD_DIR` (default: the git-ignored `uploads/` at the root), every other Nest route needs a session), plus `trpc:watch`, which regenerates the `AppRouter` type when a router changes. The backend needs `BETTER_AUTH_SECRET` and `UI_URL` (copy them from `.env.example`). The backend reads the root `.env` and exits at startup if a setting is missing or invalid (`apps/backend/src/config/env.ts`); `DATABASE_URL`, `PORT` and `UPLOAD_DIR` exported in the shell win over the file (Turbo passes them through to `dev`). The web app forwards `/api/*` to the backend (rewrites in `apps/web/next.config.ts`), so the browser only talks to port 3000; the target is `API_URL` (default `http://localhost:4000`), read from the shell only (Next does not read the root `.env`) and fixed at `next build` time
- `pnpm lint` · `pnpm check-types` · `pnpm test` · `pnpm build`: Turbo runs the script in every package that has it (`test`: Vitest in `@repo/scripts`, `web` and `backend`; `web` uses jsdom and Testing Library, tests sit next to the component as `*.test.tsx`; `backend` has two Vitest projects: `unit` tests sit next to the code as `*.test.ts`, `integration` tests (HTTP with supertest, database) in `apps/backend/test/` run against PostgreSQL in a Testcontainers container, so **`pnpm test` needs Docker running**; `pnpm --filter backend test --project unit` skips them; `pnpm --filter <app> test:watch` for watch mode). `lint` also runs the root task `//#lint:root` (`pnpm lint:root`: root-level config files)
- `node scripts/ci/guards.mjs`: run the CI `guards` rules locally against `origin/main`
- `node scripts/ci/docs-only.mjs`: say whether the branch changes only documentation (Markdown at the root, in `docs/`, `.claude/` and `.github/`, and pictures in `docs/`, but not `docs/progress.md`, which code reads). CI then skips the `checks` job on the PR; `guards` and `pr-title` still run, and `main` always runs everything
- `pnpm format` · `pnpm format:check`: Prettier (Markdown is not formatted)
- `pnpm --filter web <script>` · `pnpm --filter backend <script>`: run one package's script (backend: `dev`, `build`, `start` runs `dist/main.js`)
- `pnpm --filter web ui:add <component>`: add a shadcn/ui component with the pinned CLI (component source comes from shadcn's live registry: review the generated diff, then `pnpm format`; `saveExact` keeps new dependencies pinned)
- `docker compose up -d --wait`: start the local PostgreSQL (`docker-compose.yml`, values from `.env`, a copy of `.env.example`) and wait until it is healthy · `docker compose down`: stop, keep the data · `docker compose down -v`: stop and wipe the data · `docker compose exec db psql -U loopsnap -d loopsnap`: SQL shell. Host port `POSTGRES_PORT` (default 5432). Agents cannot create `.env` (guard): pass `--env-file .env.example` instead
- `pnpm --filter backend trpc:generate`: write the `AppRouter` type (`packages/trpc/src/server/server.ts`) from the backend's `*.router.ts` files (static parse, no server or database needed). Run it after changing a router and commit the result; CI fails when the file is stale. Never edit the generated file
- `pnpm --filter backend db:generate`: write a migration from the schema (`apps/backend/src/database/schema.ts`) into `apps/backend/drizzle/`; prints "No schema changes" when there is nothing to do · `db:migrate`: apply pending migrations to `DATABASE_URL` (the root `.env`, or the variable from the shell) · `db:studio`: Drizzle Studio in the browser. Read the generated SQL before committing it; never edit a merged migration
- `pnpm test:e2e`: Playwright (package `@repo/e2e` in `e2e/`, Chromium) against the real stack. It starts the backend and the web app itself (dev servers locally, reusing a running `pnpm dev`; the built `start` in CI), so the database must be up and migrated first (`docker compose up -d --wait`, `pnpm --filter backend db:migrate`). First run on a machine: `pnpm --filter @repo/e2e exec playwright install chromium`. Two projects: `e2e` (`e2e/tests/`, our tests) and `acceptance` (`e2e/acceptance/**/*.spec.ts`, only tests tagged with a shipped ticket, from `node scripts/acceptance-grep.mjs`, which prints the pattern; a ticket still in work is added with `ACCEPTANCE_TICKETS=T-x.y` (comma- or space-separated ids; Playwright combines the project filter with a CLI `--grep`, so `--grep` alone cannot reach an unshipped tag): `ACCEPTANCE_TICKETS=T-x.y pnpm test:e2e --project acceptance` runs it plus every shipped ticket, add `--grep @T-x.y` for only its own). Report: `pnpm --filter @repo/e2e exec playwright show-report`. CI runs it inside the `checks` job

## How work is done

Every change belongs to a ticket in `docs/roadmap.md`. Run tickets with the **run-ticket** skill, which chains:

`analyze-lesson → plan-ticket → implement-ticket → verify-change → review-change → ship-ticket`

- Each epic with user-facing behaviour starts with **write-acceptance**: end-to-end scenarios written from the course before any code, approved by the human, and never changed by the agent that implements the epic.
- Tickets are marked with a lane in the roadmap: full (default), `· light` (one short analyze-and-plan step) or `· you build` (the human writes the core code). See `docs/workflow.md → Lanes`.
- Cloud and infrastructure work also uses **infra-change**.

One ticket is one branch and one PR. The ticket file in `docs/tickets/` holds all state, so a new session can resume from it. Full rules are in `docs/workflow.md`.

## Autonomy and human gates

Autonomy: **HIGH** (since the Epic 3–4 gate, 2026-12-20). The agent plans, codes, tests, gets an independent review, opens the PR, gets CI green and merges by itself once CI is green and the review has no blocking findings. High-risk tickets also need their second-review result recorded first (`ship-ticket`). These always wait for the human's merge (`waiting-for-human-merge`): acceptance scenarios, `· you build` tickets and gated areas (infra, production, destructive migrations). The human reads the merged diffs and learning notes at the epic gate. To go back to **MEDIUM** (the human merges every PR), change this line.

Stop and ask the human only for the following. Write `BLOCKED: <reason>` in the ticket file and in `docs/progress.md`, post it to Slack (`docs/workflow.md → Notify the human in Slack`), then continue with any ticket that does not depend on the blocked one.

1. **Money**: creating cloud or AI accounts, paid API calls over the ticket budget, anything that starts a recurring cost.
2. **Secrets**: the human puts secrets into `.env` files or cloud secret stores. Never ask for a secret in chat, never print one, never commit one.
3. **Infrastructure**: `terraform apply`, console changes, DNS, production deploys.
4. **Data loss**: destructive migrations, deleting buckets, databases or user data.
5. **Product decisions** that the roadmap and ADRs do not cover, or a conflict between the course and the roadmap.
6. **Epic gates**: at the end of each epic, write `docs/tickets/EPIC-<n>-report.md` and wait for "continue".

## Conventions

- Language: code, comments, commits, PRs, ADRs and ticket files in English. Learning notes in Ukrainian.
- Conventional Commits. Branch names like `feat/T-6.3-posts-router`. Small, focused commits.
- TypeScript strict. No `any` without a comment saying why. Zod at every boundary: tRPC input and output, env, forms, external API responses.
- Client-facing errors use `TRPCError` or Nest `HttpException` with the right code, never a bare `throw new Error`.
- Database changes only through Drizzle migrations committed to git. Index foreign keys. Use unique constraints for toggles (likes, saves, follows).
- Every behaviour change comes with tests: unit tests for services, integration tests for routers and the database, Playwright for user flows.
- The main dev machine is macOS. Keep `package.json` scripts cross-platform anyway (Node scripts, not shell-only syntax) and line endings LF (`.gitattributes`), so the repo also works on Windows and Linux CI.
- Never weaken a check (lint rule, type, test, CI step) to make it pass. Fix the cause or write `BLOCKED`.

## Guards: rules enforced by code

Rules written in skills are requests; these are enforced, so do not try to work around them. If a guard stops you, change the approach or write `BLOCKED`.

| Rule | Claude Code hook (`scripts/hooks/guard.mjs`) | CI and GitHub (T-0.1, T-0.4) |
|---|---|---|
| No reading or writing `.env` files (except `.env.example`) | Edit, Write, MultiEdit, NotebookEdit and Read on an env file; Grep whose `path` is an env file or whose `glob` names one; Bash commands that mention one. The `Read(...)` deny rules in `.claude/settings.json` stay as a second layer | `guards` job: no `.env` files in a PR; secret scanning from T-15.2 |
| Acceptance scenarios are a holdout | Outside a `test/*` branch: Edit, Write, MultiEdit, NotebookEdit on `e2e/acceptance/**`; Bash commands that write (redirect, `rm`, `mv`, `cp`, `tee`, `sed -i`, `git checkout`/`restore`, Node `fs` writes, …) and name a path there. Reading and running the scenarios stays allowed | `guards` job: a PR that changes `e2e/acceptance/**` changes nothing else and comes from a `test/*` branch |
| Merged migrations never change | Edit, Write, MultiEdit, NotebookEdit on a migration file that exists on `main`; Bash commands that write and name such a file (or a glob or folder that contains one) | `guards` job: fails if a migration file from `main` is modified, renamed or deleted. Exception: `drizzle/meta/_journal.json` may only gain entries appended by `db:generate` (existing entries and other fields unchanged). The hook still blocks hand edits of the journal; `db:generate` writes it without naming it |
| pnpm release-age policy | — | `guards` job: no `minimumReleaseAgeExclude`; `checks` job: `pnpm install --frozen-lockfile` rejects lockfile entries younger than the policy |
| Conventional Commits on `main` | lefthook `commit-msg` (local commits) | `pr-title` job (the squash commit takes the PR title) |
| No direct or force pushes to `main` | Deny rules in `.claude/settings.json` | Ruleset on `main`: PR required; `checks`, `guards` and `pr-title` must pass |

The hook only acts inside Claude Code sessions; CI is the guard for everything else (manual commits, the GitHub UI). The Bash checks parse the command text (`scripts/hooks/shell.mjs`: quotes, `;`/`&&`/pipes/newlines, `$(…)`, heredocs, `cd`, redirects, `find -delete`, `xargs`) and work out which paths each simple command writes; parents of a protected folder count too. When the targets are unknown (a variable, `xargs`, `find -exec`, Node `fs` calls), every word counts. It is still a heuristic: a script file that writes gets through, and CI still catches the result. The hook's rules have unit tests in `scripts/hooks/guard.test.mjs`.

## Our code, not the author's

The course author built FotoSnap by hand, for teaching, with the shortcuts that videos need. We take **what** the course builds and **why**; **how the code looks** is ours.

- **Must match the course**: features and user-visible behaviour, and the concepts each lesson teaches (with the tools from `docs/stack.md`).
- **Ours to decide**: folder structure, naming, module and component boundaries, state handling, error handling, typing, tests, comments, formatting. Follow our conventions and current good practice even where the reference code does it differently.
- **Never port the author's shortcuts**: stub ids, bare `Error`, `any`, loading whole tables to filter or count in memory, duplicated mapping code, typos in names, unused imports.
- Once this repo has its own pattern for something (from an earlier ticket), follow our pattern, not the reference.
- In the PR, list deviations only for behaviour, tools, architecture and data model. Different code style or structure is expected and needs no justification.

## Course material rules

- Course files are read-only. Never copy transcripts, course text or reference code into this public repo. Write learning notes in your own words.
- Build the course feature first, then apply the ticket's "Commercial bar" items.
- Known course pitfalls (details in `docs/stack.md`):
  - The course errata (lessons 027, 048) say to use `nestjs-trpc-v2`. That advice is outdated: use the maintained original `nestjs-trpc` 2.x, which supports NestJS 12.
  - Next.js 16 renamed `middleware.ts` to `proxy.ts` and removed `next lint`; the course still uses both (lesson 018, `apps/web/package.json`).
  - pnpm 11+ ignores the course's `.npmrc` settings; they belong in `pnpm-workspace.yaml`.
  - Lesson 047 compiles the shared package to CommonJS because "Nest supports only CommonJS"; NestJS 12 ships ESM, so re-decide this in T-9.2.
  - The global Better Auth `AuthGuard` does not protect tRPC procedures; they need the tRPC auth middleware (lesson 040).
  - The course `buildspec.yml` uses Node 18. NestJS 12 and Next.js 16 need Node 20 or newer, and pnpm 11+ needs Node 22 or newer, so use the current Node LTS everywhere.
  - The course throws bare `Error` in services (returns 500 instead of 401/404/409) and loads every like and comment just to count them. Fix both in the relevant tickets.
  - The OpenAI Sora API was shut down on 2026-09-24, so OpenAI cannot be the video engine for Motion. See ticket T-B.1.

## Claude Code specifics

- Skills, the subagent and the settings live in `.claude/` and are edited there directly, in the ticket that needs the change (factory changes: `chore(factory)` PRs).
- For `review-change`, use the `code-reviewer` subagent (`.claude/agents/code-reviewer.md`): it runs in a fresh context and only returns its findings.
- The course root is `../course-lite`. `.claude/settings.json` adds only that folder as an extra directory; if access is still denied, run `/add-dir ../course-lite`. Never widen it to the parent folder: it holds the human's other projects.
- `.claude/settings.json` runs `scripts/hooks/guard.mjs` before edits and shell commands (see Guards above).
- Use plan mode for `plan-ticket` when the ticket touches more than one app.
- For `· you build` tickets, the human may switch the output style to Learning, so Claude leaves `TODO(human)` parts for them.
