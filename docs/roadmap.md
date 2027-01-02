# Roadmap

Paths in **Reference** point into the reference code (`fotosnap/` in the course folder, see `CLAUDE.md`): relative to `apps/backend/` for `src/…`, `drizzle/…` and backend configs, to `apps/web/` for `app/…`, `components/…` and `lib/…`, and to the `fotosnap/` root otherwise.

Each ticket lists:
- **Lessons**: course lessons to analyze (folder `NN - Section/` in the course root from `CLAUDE.md`, file prefix `NNN`). "Beyond course" means no lessons.
- **Reference**: the author's files, to understand how the course solved it. Not a target to match; our code follows `CLAUDE.md → Our code, not the author's`.
- **Build**: the feature and behaviour to reproduce.
- **Learn**: concepts the learning note must explain, with links to the exact place in our code.
- **Commercial bar**: what we add on top of the course in this ticket.
- **Done when**: ticket-specific acceptance criteria, on top of the Definition of Done in `docs/workflow.md`.

Lanes (details in `docs/workflow.md → Lanes`): no mark = full lane; `· light` = small, low-risk ticket with one short analyze-and-plan step; `· you build` = the human writes the core code, the agent plans, writes the tests first, verifies and reviews.

Epics 1–12 and B start with `write-acceptance`: the epic's end-to-end scenarios in `e2e/acceptance/epic-<n>.md`, written from the course before any code and approved by the human.

Run tickets in order unless stated otherwise. Epics end with a human gate (epic report).

Tools and versions follow `docs/stack.md`, not the course. Where this roadmap names a course tool that `docs/stack.md` replaces, use the replacement.

---

## Epic 0 — Foundation and agent workflow

### T-0.1 Repository bootstrap and agent workflow · beyond course
- **Build**: `git init` on `main`; `.gitignore` (including `.env`, `.env.*` but not `.env.example`), `.gitattributes` (LF), `.editorconfig`, `.nvmrc` (current Node LTS); commit `.claude/` (skills, subagent, shared settings with the hook) and `.github/`, and git-ignore `.claude/settings.local.json`; create the GitHub repository with `gh` (human gate: `gh auth login`, repo visibility); branch protection on `main` (PR required, no direct or force pushes, no deletion, CI required once T-0.4 exists); PR template; commit message lint (commitlint + a git hook tool such as lefthook or husky).
- **Learn**: why agent instructions live in the repo (CLAUDE.md, skills, ticket files as state); Conventional Commits; branch protection; prose rules vs enforced rules (`scripts/hooks/guard.mjs`, CI, branch protection) and why a factory needs both.
- **Done when** (in addition): the guard hook is tested by hand once per rule (edit a fake `.env`, edit `e2e/acceptance/x.md` on a `feat/` branch) and both attempts are blocked; result recorded in the ticket.
- **Done when**: first PR "chore: bootstrap repository" is merged through the full workflow; the human confirmed the project name and the roadmap.

### T-0.2 Turborepo + pnpm workspaces
- **Lessons**: 001 Prerequisites, 002 GitHub Repository, 003 Repository & Support, 004 Project Setup (+ `004 - Project Setup - Resources.md`)
- **Reference**: `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `.npmrc`, `packages/typescript-config/*`, `packages/eslint-config/*`, `apps/web/package.json`
- **Build**: monorepo with `apps/web` (Next.js 16), `packages/typescript-config`, `packages/eslint-config`; Turbo tasks `build`, `lint`, `check-types`, `dev`.
- **Learn**: workspaces and the `workspace:*` protocol; Turbo task graph (`dependsOn: ["^build"]`), caching, `inputs`/`outputs`/`env`; what `node-linker=hoisted` and `inject-workspace-packages` change, why the course needed them, and whether we still do; how pnpm 11+ settings (`pnpm-workspace.yaml`, `allowBuilds`, minimum release age) differ from the course's pnpm 10.
- **Commercial bar**: pnpm 12, TypeScript 6 and ESLint CLI flat config per `docs/stack.md` (no `next lint`); `engines` and `packageManager` pinned; root scripts `lint`, `check-types`, `test`, `build`, `format`; Prettier config.
- **Done when**: `pnpm build` and `pnpm lint` pass from a clean clone.

### T-0.3 Tailwind CSS v4 + shadcn/ui
- **Lessons**: 005 Tailwind + Shadcn
- **Reference**: `apps/web/components.json`, `apps/web/app/globals.css`, `apps/web/lib/utils.ts`, `apps/web/components/ui/*`
- **Build**: Tailwind v4 (CSS-first config), shadcn/ui initialized, `cn()` helper, first components (button, card, input, label).
- **Learn**: Tailwind v4 `@theme` and CSS variables vs the old `tailwind.config.js`; how shadcn copies components into the repo (you own the code); `class-variance-authority`.
- **Done when**: a demo page renders shadcn components in light theme; build passes.

### T-0.4 CI baseline · beyond course
- **Build**: GitHub Actions workflow on PR and push to `main`: pnpm install with cache, `lint`, `check-types`, `test`, `build` through Turbo. A separate `guards` job (a small Node script in `scripts/ci/`, cross-platform, with its own unit tests) that fails the PR when:
  - it changes `e2e/acceptance/**` and anything outside `e2e/acceptance/`, or it changes `e2e/acceptance/**` from a branch not named `test/*`;
  - it modifies or deletes a migration file under `apps/backend/drizzle/` that exists on `main`;
  - it adds a `.env` or `.env.*` file other than `.env.example`.
  Make both jobs required checks.
- **Learn**: CI as the agent's safety net; Turbo caching in CI; why the agent must never bypass a red pipeline; why guards live in CI as well as in the Claude hook (the hook only acts inside Claude Code sessions; CI also covers manual commits and the GitHub UI).
- **Commercial bar**: Dependabot or Renovate for dependencies; concurrency group to cancel outdated runs.
- **Done when**: a PR shows the green required checks; a deliberately broken branch shows red, and a PR that touches both `e2e/acceptance/` and app code fails `guards` (both then deleted).
- **Follow-up of T-0.1**: lint the PR title with Conventional Commits as a required check (the squash commit on `main` takes the PR title, which the local `commit-msg` hook never sees). Make the root `prepare` script (`lefthook install`) safe for CI and Docker: skip when `CI` is set or there is no `.git`, and when lefthook is not installed (`pnpm install --prod`), with a small cross-platform Node script.
- **Follow-up of T-0.2**: add a `guards` rule that fails when `pnpm-workspace.yaml` contains `minimumReleaseAgeExclude` (pnpm 12 can write one by itself and silently skip the release-age check). Lint the PR's dependency changes against the same policy with `pnpm install --frozen-lockfile`.

### T-0.5 Guard hook coverage · light · follow-up of T-0.1 · beyond course
- **Build**: (1) block reading env files other than `.env.example` with the Read and Grep tools too: add `Read|Grep` to the hook matcher and check `file_path`/`path` in `guard.mjs`, or widen the deny rules; (2) in the Bash branch of the hook, block commands that touch `e2e/acceptance/` outside a `test/*` branch and commands that touch migrations already on `main`; (3) unit tests for `guard.mjs` (feed it tool-input JSON on stdin and assert the exit code), run in `pnpm test` and CI; (4) **follow-up of T-0.2**: lint the root-level scripts (`scripts/**`, `commitlint.config.mjs`) with `@repo/eslint-config/base` through a root lint task.
- **Done when**: each new rule is blocked in a hand test and in the unit tests; the guard table in `CLAUDE.md` says exactly which tools each rule covers. Needs the human's OK (it changes the agent's own guards).

**Epic 0 gate**: report with repo link, CI screenshot, the skills in use, and the confirmed name.

---

## Epic 1 — Auth forms (UI)

### T-1.1 Auth pages and cards · light
- **Lessons**: 006 Auth Pages, 007 Cards
- **Reference**: `apps/web/app/login/page.tsx`, `apps/web/app/signup/page.tsx`, `components/ui/card.tsx`
- **Build**: `/login` and `/signup` routes with the card layout.
- **Learn**: App Router segments, layouts and pages; Server vs Client Components and when `"use client"` is needed.

### T-1.2 Form primitives · light
- **Lessons**: 008 Form Components (+ resources)
- **Reference**: `components/ui/form.tsx`, `components/ui/input.tsx`, `components/ui/label.tsx`
- **Build**: shadcn Form on React Hook Form with the Zod resolver.
- **Learn**: how RHF registers fields without re-rendering everything; `zodResolver`; accessible labels and error messages (`aria-invalid`, `aria-describedby`).

### T-1.3 Signup and login forms
- **Lessons**: 009 Signup Form, 010 Login Form
- **Reference**: `components/auth/signup-form.tsx`, `components/auth/login-form.tsx`, `lib/auth/schema.ts`
- **Build**: both forms with Zod schemas, validation messages, submit handlers stubbed until Epic 4.
- **Commercial bar**: component tests (Vitest + Testing Library) for validation rules; test runner wired into `pnpm test` and CI.
- **Done when**: invalid input shows field errors; tests cover both schemas.

---

## Epic 2 — Database and backend bootstrap

### T-2.1 PostgreSQL with Docker Compose
- **Lessons**: 011 Postgres (+ resources). The course installs Postgres and pgAdmin locally; we use Docker instead and record that under "Course vs now".
- **Build**: `docker-compose.yml` with Postgres (pinned major), named volume, healthcheck, port 5432; `.env.example` with DB variables.
- **Learn**: images, containers, volumes, healthchecks; why a disposable local DB helps agents (reset to a known state).
- **Done when**: `docker compose up -d` gives a healthy DB; `docker compose down -v` resets it.

### T-2.2 NestJS app in the monorepo · you build
- **Lessons**: 012 NestJS Init
- **Reference**: `apps/backend/package.json`, `nest-cli.json`, `tsconfig*.json`, `src/main.ts`, `src/app.module.ts`, `src/app.controller.ts`
- **Build**: `apps/backend` with NestJS 12, `ConfigModule`, global prefix `/api`, root health route, port 4000, Vitest, Turbo tasks. ADR: ESM or CommonJS app (check that Better Auth, Drizzle and the tRPC adapter work with the choice).
- **Learn**: modules, providers and dependency injection; decorators; the request lifecycle (middleware → guards → interceptors → pipes → handler).
- **Commercial bar**: env validation with Zod at startup (fail fast with a clear message); `GET /api/health` that pings the DB (after T-2.3).
- **Follow-up of T-0.2**: `@repo/typescript-config/base.json` sets `verbatimModuleSyntax`, which breaks CommonJS packages. A CommonJS backend needs a Nest preset with it turned off and the decorator options on (`experimentalDecorators`, `emitDecoratorMetadata`).

### T-2.3 Drizzle ORM and DatabaseModule · you build
- **Lessons**: 013 Drizzle ORM (+ resources)
- **Reference**: `src/database/database.module.ts`, `src/database/database-connection.ts`, `drizzle.config.ts`, `drizzle/`
- **Build**: `DATABASE_CONNECTION` factory provider with `pg` Pool + Drizzle, merged schema object, `drizzle.config.ts`, scripts `db:generate`, `db:migrate`, `db:studio`.
- **Learn**: factory providers and injection tokens; schema-as-code; `generate` + `migrate` vs `push` and why we commit migrations.
- **Done when**: an empty migration pipeline runs on a fresh DB in CI (Postgres service container).

**Epic 1–2 gate**: short report; screenshots of the forms; `docker compose` + health check output.

---

## Epic 3 — Auth backend

### T-3.1 Better Auth in NestJS
- **Lessons**: 014 NestJS Better Auth (errata `.md`), 015 Better Auth (+ resources)
- **Reference**: `src/app.module.ts` (AuthModule.forRootAsync), `src/main.ts` (`bodyParser: false`), `src/auth/auth.ts`
- **Build**: `@thallesp/nestjs-better-auth` with the Drizzle adapter, email + password, `trustedOrigins` from `UI_URL`, global `AuthGuard`. Keep one small private route, `GET /api/me` (the signed-in user's id, name and email), so the guard is testable before Epic 6 (acceptance A3.2, A3.11). Also the auth tables and their first migration (moved here from T-3.2: Better Auth 1.7 refuses requests until its Drizzle schema exists; see the T-3.1 ticket).
- **Learn**: session-cookie auth vs JWT; why Nest's body parser is disabled for Better Auth; how a global guard works and how routes opt out.
- **Commercial bar**: `BETTER_AUTH_SECRET` required by env validation; cookie flags documented (HttpOnly, Secure, SameSite).

### T-3.2 Auth schema and migrations
- **Lessons**: 016 Auth Schema (+ resources)
- **Reference**: `src/auth/schema.ts`, `drizzle/0000_*.sql`
- **Build**: the tables and migration already landed in T-3.1; this ticket proves the flow end to end (sign up, sign in, session, sign out), fixes error codes (4xx not 500) and checks trusted origins (A3.4–A3.15).
- **Learn**: Better Auth data model; `$defaultFn` vs SQL defaults; cascade deletes.
- **Commercial bar**: integration test: sign up, sign in, get session, sign out against a test database (Testcontainers or the CI Postgres service).
- **Done when**: the integration test passes in CI.

---

## Epic 4 — Auth frontend

### T-4.1 Auth client and API rewrites
- **Lessons**: 017 Auth Client (+ resources)
- **Reference**: `apps/web/lib/auth/client.ts`, `apps/web/next.config.js` (rewrites)
- **Build**: `createAuthClient` with `basePath: "/api/auth"`; Next rewrites `/api/*` → backend; forms call sign-up and sign-in.
- **Learn**: why rewrites make the API same-origin (cookies work without CORS); what changes in production.
- **Follow-up of T-1.3**: with a real network wait, check in a real browser where focus goes during and after a submit (the forms disable a `<fieldset>` while submitting, which drops focus to `<body>`): focus the first invalid field after a validation error, and the alert or the submit button after a failed submit.

### T-4.2 Route protection
- **Lessons**: 018 Middleware
- **Reference**: `apps/web/middleware.ts`
- **Build**: protect all pages except `/login` and `/signup` using the session cookie check. Use `proxy.ts` (Next.js 16) instead of the deprecated `middleware.ts`.
- **Learn**: the proxy only checks that a cookie exists (optimistic); real authorization happens on the backend. Matcher syntax.

### T-4.3 Redirects and error handling
- **Lessons**: 019 Redirect + Error Handling
- **Build**: redirect after sign-in and sign-up, server error messages in the form, loading states, sign-out.
- **Commercial bar**: Playwright set up in the monorepo and CI; e2e: sign up → land on home → sign out → protected page redirects to login. Playwright also picks up `e2e/acceptance/**/*.spec.ts`, and `scripts/acceptance-grep.mjs` builds the `--grep` of shipped ticket tags from `docs/progress.md`, so CI runs the acceptance scenarios of every shipped ticket.
- **Follow-up of T-1.3**: server error mapping goes into one shared submit helper (both forms now repeat `try { await onSubmit } catch { setError('root') }`); a Playwright check for focus after an invalid and a failed submit.
- **Done when**: the e2e test runs green in CI against the real backend and DB. Then, as a separate PR through `write-acceptance` on a `test/` branch, the approved Markdown scenarios of epics 1–4 become Playwright specs and pass in CI.

**Epic 3–4 gate**: demo report with the e2e run and a short explanation of the auth flow (sequence diagram in the learning note).

---

## Epic 5 — Dashboard UI (mock data)

### T-5.1 Layout, sidebar and dark mode · light
- **Lessons**: 020 Layout, 024 Dark Mode (+ resources)
- **Reference**: `app/layout.tsx`, `components/dashboard/sidebar.tsx`, `components/theme/*`
- **Build**: app shell with sidebar; theme toggle with `next-themes`.
- **Learn**: class-based dark mode; why `suppressHydrationWarning` is needed and what a hydration mismatch is.

### T-5.2 Stories bar and feed (mock) · light
- **Lessons**: 021 Stories, 022 Feed
- **Reference**: `components/dashboard/stories.tsx`, `components/dashboard/feed.tsx`
- **Build**: stories row and post cards with typed mock data.
- **Learn**: component boundaries and props shaped like the future API (the `Post` type).

### T-5.3 Profile card and suggested users (mock) · light
- **Lessons**: 023 User Profile, 025 Suggested Users
- **Build**: right column with the current user and suggestions.
- **Commercial bar**: responsive layout check at mobile width; an accessibility scan (axe in Playwright) with no serious violations.

---

## Epic 6 — tRPC and posts

### T-6.1 Posts schema
- **Lessons**: 026 Posts Schema
- **Reference**: `src/posts/schemas/schema.ts`
- **Build**: `post` table and relations to `user`.
- **Learn**: Drizzle `relations()` (query-builder metadata) vs foreign keys (database constraints); serial vs UUID ids.
- **Commercial bar**: index on `post.user_id` and on `created_at` for the feed order.

### T-6.2 tRPC server inside NestJS
- **Lessons**: 027 NestJS tRPC v2 (errata), 028 tRPC Server (+ resources)
- **Reference**: `src/app.module.ts` (TRPCModule.forRoot), `src/app.context.ts`, `packages/trpc/src/server/server.ts` (generated)
- **Build**: `nestjs-trpc` 2.x (not the course's `nestjs-trpc-v2`, see `docs/stack.md`) with `basePath: /api/trpc`, `AppRouter` type generated into `packages/trpc` (use the library's current mechanism: its CLI or `autoSchemaFile`), `AppContext`.
- **Learn**: what tRPC gives (shared types, no REST schemas); how the router type file is generated from decorators and when; internal packages in Turborepo.
- **ADR**: why `nestjs-trpc` 2.x, and the fallback if it stops being maintained (tRPC mounted directly on the Nest HTTP adapter, or oRPC).
- **Follow-up of T-3.2**: Better Auth's origin (CSRF) check covers only `/api/auth/*`. Decide how tRPC mutations are protected from cross-site requests: `SameSite=Lax` plus CORS alone, or an `Origin` check against `UI_URL` in the tRPC context or a middleware, with a test.

### T-6.3 Posts router and shared Zod schemas · you build
- **Lessons**: 029 Posts Router, 030 Create & Find Posts (+ resources)
- **Reference**: `src/posts/posts.router.ts`, `src/posts/posts.service.ts`, `packages/trpc/src/schemas/post.schema.ts`
- **Build**: `create` and `findAll` procedures with input and output schemas from `@repo/trpc/schemas`; Drizzle relational queries.
- **Commercial bar**: `TRPCError` codes; unit tests for `PostsService`; integration test for the router through a tRPC caller.
- **Follow-up of T-6.1**: post ids are UUID strings (ADR 0003), so the web app's placeholder `Post.id: number` (`apps/web/src/lib/dashboard/types.ts`) becomes a string validated with `z.uuid()`; the table stores the photo's storage key in `image`, and the API returns a URL built from it.
- **Follow-up of T-6.2**: tRPC turns a Nest `HttpException` thrown inside a procedure (e.g. `NotFoundException` from a service shared with a controller) into a 500 with a generic message. Decide: procedures and their services throw `TRPCError`, or a small mapping turns `HttpException` into the matching `TRPCError` code; test it.

### T-6.4 Upload pipeline (backend)
- **Lessons**: 032 Multer Uploads, 033 File Interceptor, 037 Serve Static (+ resources)
- **Reference**: `src/upload/*`, `src/upload/storage/*`, `src/main.ts` (static assets)
- **Build**: `POST /api/upload/image` with Multer memory storage, size and type validation pipes, `StorageProvider` interface + `LocalStorageProvider`, static serving of `/uploads`.
- **Learn**: `multipart/form-data`; interceptors vs pipes; the strategy pattern behind `StorageProvider` (Motion reuses it).
- **Commercial bar**: check the real file type by magic bytes, not the extension; re-encode with `sharp` and strip EXIF (GPS location is a privacy leak); limit pixel dimensions; tests for rejected files.
- **Follow-up of T-6.3**: return keys that match `imageKeySchema` (`@repo/trpc/schemas/media`: a bare lower-case `<name>.<avif|gif|jpg|png|webp>`, no folders; widen the pattern there if needed); replace `publicUrl` (`apps/backend/src/storage/public-url.ts`) with the storage provider; record which user uploaded each key so `posts.create` can refuse a key the caller did not upload.

### T-6.5 Post dialog and file upload UI
- **Lessons**: 031 Post Dialog, 034 UI File Upload (+ resources)
- **Reference**: `components/dashboard/photo-upload.tsx`, `components/ui/file-upload-area.tsx`, `components/ui/fab.tsx`
- **Build**: create-post dialog with drag and drop, preview, caption, upload with `FormData`.
- **Commercial bar**: use `URL.createObjectURL` and revoke it on cleanup; disable double submit; show upload errors from the API.

### T-6.6 tRPC client and create-post mutation
- **Depends on T-7.2** (decided in T-6.3, 2026-12-21): `posts.create` needs the signed-in user, and no stub or stand-in author is allowed. Run order: T-6.3, T-6.4, T-6.5, Epic 7 acceptance scenarios (separate session), T-7.2, then T-6.6.
- **Lessons**: 035 tRPC Client (+ resources), 036 Create Post Mutation
- **Reference**: `lib/trpc/client.ts`, `components/trpc/trpc-provider.tsx`, `app/page.tsx`
- **Build**: tRPC client with the TanStack React Query integration (`@trpc/tanstack-react-query`; the course uses the classic `createTRPCReact`), `httpBatchLink` to `/api/trpc`, provider; feed from `findAll`; create post then invalidate.
- **Learn**: React Query cache keys, batching, `invalidate` vs `setData`; `next/image` remote patterns.
- **Done when**: e2e: sign in → create a post with an image → it appears at the top of the feed.
- **Follow-up of T-4.2**: the proxy lets any request with a session-cookie-shaped cookie through (expired, revoked or forged). When a tRPC call answers `UNAUTHORIZED`, send the user to `/login` (`LOGIN_PATH` from `src/lib/auth/routes.ts`) instead of showing a broken feed; e2e: a forged cookie on `/` ends on `/login` once the feed loads. Any server component, route handler or Server Function that reads user data must check the session itself, never rely on the proxy.
- **Follow-up of T-5.3**: the dashboard reads the session on the server with `disableRefresh=true` (a server render cannot set cookies), so nothing extends the browser's session cookie yet. Decide where the sliding refresh happens (a browser-side `get-session` call, or a Route Handler or Server Function that can set cookies) and test that an active user stays signed in past `updateAge`. tRPC calls do not refresh either (`disableRefresh`, T-7.2). Check whether the global `AuthGuard` on REST routes (`/api/me`, uploads) forwards the refreshed cookie: if it only extends the database row, the browser's cookie runs out under an active user.
- **Follow-up of the Epic 7 acceptance scenarios (A7.16)**: Better Auth's `update-user` accepts any text as the user's `image`, and an address on another website already breaks that user's own dashboard. Once the feed shows real authors, one user could break it for everybody. Until T-7.1 makes A7.16 pass, either show the default picture for every author, or accept only the user's own uploads as `image` (sign-up included) in this ticket.

### T-6.7 Optional caption · light · follow-up of T-6.6 · beyond course
- **When**: before T-14.1. First its acceptance scenarios have to be merged.
- **Why**: product decision of the human (2027-01-02): a photo and a loop can be shared without a caption, as on Instagram. The course requires a caption, so this is a deliberate deviation. The scenarios tagged `@T-6.7` in `e2e/acceptance/` define the behaviour.
- **Build**:
  - The forms: with a photo or a finished loop, "Share" is enabled also when the caption is empty or only spaces.
  - The shared schema and the API: both kinds of post accept such a caption and store it in one way; the plan decides which. The limit of 2,200 characters and the refusal of the NUL character stay. The rule for a required text is shared with comments: change it for captions only. **Comments stay required.**
  - The database: a new migration for the check `post_caption_not_blank`. It changes no rows: existing posts stay as they are. The migration that made the check is not edited.
  - Every place that shows the caption: the feed, the post dialog, the grids of "Posts" and "Saved", for a photo and for a loop. Without a caption there is no empty line and no author name standing alone under the photo, and every accessible name that contains the caption still makes sense. Search for other places; this list may not be complete.
- **Tests**: the current tests expect a blank caption to be refused (form, router, database check). Change them to the new rule. The scenarios do not see an empty line in the post dialog: cover it with a component test.
- **Done when**: A6.22–A6.24 pass; a post with a caption looks as before, and a blank comment is still refused by the form, the API and the database.

**Epic 5–6 gate**: demo report with a recording or screenshots of creating a post.

---

## Epic 7 — Profile picture and tRPC auth

### T-7.1 Profile picture upload
- **Lessons**: 038 User Profile Picture, 039 Profile Upload
- **Reference**: `components/dashboard/avatar-upload.tsx`, `lib/image.ts`
- **Build**: upload and show the user avatar everywhere the user appears.
- **Follow-up of T-6.6**: `toPost` (`posts/post.mapper.ts`) answers `user.image: null` for every author, because `user.image` can hold any text. Once A7.16 is enforced, return the real picture there and refetch the feed after an update (A7.9).

### T-7.2 tRPC auth middleware · you build
- **Runs before T-6.6** (see T-6.6). T-6.3 leaves `user: null` on the tRPC context and an inline `UNAUTHORIZED` check in `posts.create`; T-7.2 resolves the session there and replaces the inline check with the middleware.
- **Lessons**: 040 tRPC + Better Auth
- **Reference**: `src/auth/auth-trpc.middleware.ts`, `src/app-context.interface.ts`, any `@UseMiddlewares` usage
- **Build**: middleware that reads the session from request headers and puts `user` and `session` on the context; all routers use it; remove any stub user id.
- **Learn**: why the global HTTP guard does not cover tRPC; tRPC context vs request object.
- **Commercial bar**: throw `TRPCError({ code: "UNAUTHORIZED" })` (the course throws a plain Error, which becomes a 500); test that an anonymous call gets 401.

---

## Epic 8 — Likes

### T-8.1 Likes schema and backend
- **Lessons**: 041 Likes Schema, 042 Likes Backend
- **Reference**: `src/posts/schemas/schema.ts` (like), `src/posts/posts.service.ts` (likePost)
- **Build**: toggle like; `likes` and `isLiked` on posts.
- **Commercial bar**: unique `(user_id, post_id)`; toggle safe under double clicks (unique constraint + `onConflictDoNothing`); counts with SQL aggregates instead of loading every like row.

### T-8.2 Likes UI and shared types · you build
- **Lessons**: 043 Likes UI, 044 Shared Types
- **Build**: like button with optimistic update; types inferred from shared Zod schemas.
- **Learn**: optimistic updates with `onMutate`; `z.infer` as the single source of types.
- **Commercial bar**: roll back on error (`onError` with the saved snapshot) and refetch on settle; the course has no rollback.

---

## Epic 9 — Comments and compiled packages

### T-9.1 Comments backend
- **Lessons**: 045 Comments Schema, 046 Comments tRPC, 050 Comments Router, 051 Comments Service
- **Reference**: `src/comments/*`, `packages/trpc/src/schemas/comment.schema.ts`
- **Build**: comment table, create and list procedures.
- **Commercial bar**: max length, trimming, index on `post_id`; tests.

### T-9.2 Compiled internal package and monorepo imports
- **Lessons**: 047 Compiled Packages, 048 NestJS tRPC v2 (errata), 049 Fix Monorepo Imports
- **Reference**: `packages/trpc/package.json` (exports map), `packages/trpc/tsconfig.json`, `.npmrc`, `apps/web/next.config.js` (`transpilePackages`)
- **Build**: `@repo/trpc` as an internal package that both apps can import, with an `exports` map, building before the apps through Turbo. The course compiles it to CommonJS because NestJS 11 was CommonJS-only; with NestJS 12 decide between compiled ESM, compiled CJS or bundling (ADR).
- **Learn**: just-in-time vs compiled internal packages; ESM vs CommonJS and `require(esm)`; how `exports` conditions resolve. Draw the dependency graph in the note.

### T-9.3 Comments UI
- **Lessons**: 052 Comments Component, 053 Comments UI tRPC
- **Reference**: `components/dashboard/comments.tsx`, `components/dashboard/post-comments.tsx`
- **Build**: comment list and form under a post; counts update.
- **Follow-up of T-9.1**: `captionSchema` lets through a NUL character and a caption of only U+0085, which PostgreSQL refuses, so `posts.create` answers 500 instead of 400. `commentTextSchema` has the fix; share it.

**Epic 7–9 gate**: demo report.

---

## Epic 10 — Stories

### T-10.1 Stories backend
- **Lessons**: 054 Stories Schemas, 055 Stories Router + Service
- **Reference**: `src/stories/*`, `packages/trpc/src/schemas/story.schema.ts`
- **Build**: stories that expire after 24 hours, grouped by user.
- **Commercial bar**: index on `expires_at`; scheduled cleanup of expired stories and their files (`@nestjs/schedule`), with a test using a fake clock.

### T-10.2 Stories UI and upload
- **Lessons**: 056 Stories UI, 057 Stories Upload
- **Reference**: `components/dashboard/stories.tsx`, `components/dashboard/story-upload.tsx`

### T-10.3 Story viewer and slideshow
- **Lessons**: 058 Stories Viewer Modal, 059 Stories Slideshow
- **Reference**: `components/dashboard/story-viewer.tsx`
- **Build**: modal viewer with progress bars and auto-advance.
- **Follow-up of T-10.2**: a new profile picture does not reach the user's own group in the cached stories; show it in the viewer too.
- **Learn**: timers in effects and cleanup; keyboard navigation; pausing on hover or hold.

### T-10.4 Story viewer: pause on press, close at the end · light · follow-up of T-10.3 · beyond course
- **Why**: product decision of the human after Epic 10 shipped. The amended scenarios A10.16–A10.20 define the behaviour.
- **Build**: the slideshow waits only while the primary mouse button or a finger is held on the photo, also when it is released somewhere else; a mouse that only rests there changes nothing. After the last story the viewer closes, by itself or through "Next" and the right arrow key, and the focus goes back to the entry.
- **Commercial bar**: a component test that the other mouse buttons do not pause.
- **Learn**: a press that ends outside its element; hover vs hold; closing a dialog from inside.

---

## Epic 11 — Followers and profiles

### T-11.1 Follow model and users router
- **Lessons**: 060 Followers DB Schema, 061 Users tRPC Schema, 062 Users Router, 063 Followers Backend
- **Reference**: `src/auth/schema.ts` (follow), `src/auth/users/*`, `packages/trpc/src/schemas/user.schema.ts`
- **Build**: follow and unfollow; followers and following lists.
- **Commercial bar**: composite primary key plus a CHECK that a user cannot follow themselves; `CONFLICT` and `BAD_REQUEST` error codes instead of plain errors.

### T-11.2 Profile backend
- **Lessons**: 064 Profile Backend, 065 User Cleanup
- **Reference**: `src/auth/users/users.service.ts` (`profileSelect`)
- **Build**: profile with follower, following and post counts and `isFollowing`.
- **Learn**: correlated subqueries vs JOIN + GROUP BY; read `EXPLAIN ANALYZE` for this query on seeded data and add the indexes it asks for.

### T-11.3 User page and profile header
- **Lessons**: 066 User Page, 067 Profile Header - Part 1, 068 Profile Header - Part 2
- **Reference**: `app/users/[userId]/page.tsx`, `components/users/profile-header.tsx`

### T-11.4 Posts grid and tabs
- **Lessons**: 069 User Posts - Part 1 (+ resources), 070 User Posts - Part 2
- **Reference**: `components/users/posts-grid.tsx`, `components/users/profile-tabs.tsx`, `components/users/empty-state.tsx`

### T-11.5 Post modal
- **Lessons**: 071 Post Modal - Part 1, 072 Part 2, 073 Post Modal Comments, 074 Post Modal Likes & Cleanup
- **Reference**: `components/users/post-modal.tsx`
- **Learn**: keeping the feed cache and the modal in sync after likes and comments.
- **Follow-up of T-8.2** (review findings 1 and 2): `useLikePost` undoes a failed like by flipping the cached post again. If the feed was read again while the like was pending, the flip lands on new data, and the heart stays wrong until the next successful read. Compute the heart when rendering instead (the server's state plus the pending likes, `useMutationState`), for the feed and the modal together, with a test that refreshes the feed while a like is pending. Also tell the user when a like fails: today the heart only goes back.

### T-11.6 Profile routing and edit profile
- **Lessons**: 075 Profile Routing, 076 Edit Profile
- **Reference**: `components/users/profile-navigation.tsx`, `components/dashboard/edit-profile-modal.tsx`
- **Commercial bar**: validate `website` as a URL and limit `bio` length in the shared schema.
- **Asked by the human** (2026-12-24): limit the user's name to 100 characters on the server, at sign-up and in `updateProfile`, with tests; both forms show the limit as a field error.

### T-11.7 Followers and following modal
- **Lessons**: 077–079 Followers Modal - Parts 1–3
- **Reference**: `components/users/followers-following-modal.tsx`
- **Done when**: e2e: user A follows user B from B's profile → counts change on both profiles → A's feed shows B's posts.

**Epic 10–11 gate**: demo report.

---

## Epic 12 — Real data and saved posts

### T-12.1 Feed and stories from followed users; seed data
- **Lessons**: 080 Suggested Users, 081 Posts & Stories
- **Reference**: `src/posts/posts.service.ts` (`getFollowedUserIds`), `src/stories/stories.service.ts`, `src/auth/users/users.service.ts` (`getSuggestedUsers`)
- **Build**: feed and stories only from followed users and yourself; suggested users exclude people you follow.
- **Commercial bar**: deterministic seed script (fixed random seed) with demo users, follows, posts and stories; `pnpm db:seed`.
- **Follow-up of T-10.3** (review finding 3): the story viewer pauses only while a mouse button or a finger is held on the photo, and since T-10.4 it closes by itself after the last story. Give keyboard and screen reader users a way to pause too (a pause button or the Space key, with a visible state; WCAG 2.2.2).

### T-12.2 Saved posts
- **Lessons**: 082 Saved Posts Backend, 083 Saved Posts UI
- **Reference**: `savedPost` in `src/posts/schemas/schema.ts`, `src/posts/posts.service.ts`, `components/users/profile-tabs.tsx`
- **Commercial bar**: unique `(user_id, post_id)`; avoid loading all saved posts just to compute `isSaved` (use a subquery or EXISTS).

### T-12.3 Feed pagination · beyond course
- **Build**: cursor pagination (`createdAt`, `id`) in `findAll`; `useInfiniteQuery` with load-on-scroll.
- **Follow-up of T-9.1**: `comments.findByPostId` returns every comment of a post; page it the same way.
- **Follow-up of T-11.4**: a profile shows the newest 50 posts of its user; page them the same way.
- **Follow-up of T-11.1**: `users.getFollowers` and `users.getFollowing` return every follow; page them the same way.
- **Follow-up of T-10.1**: `stories.getStories` returns every active story; limit the number of groups, but always keep the reader's own.
- **Follow-up of T-10.2**: the stories and the feed load in one batched request, so the feed waits for the slower of the two; check this when both load in parts.
- **Follow-up of T-9.3**: `use-comments.ts` sets the comment count of a post to the length of its full list; with pages the count has to come from the server. "Try again" in `PostFeed` disappears with the error and drops the keyboard focus; keep it as `PostComments` does.
- **Follow-up of T-12.2**: `posts.getSavedPosts` returns the 50 posts saved last; page it the same way, by the time of the save.
- **Follow-up of T-12.2**: a post taken out in the dialog of the "Saved" tab comes back when the request fails, but without a message if the dialog is closed by then. Say it in the tab.
- **Learn**: offset vs cursor pagination and why the cursor is stable while new posts arrive.

### T-12.4 Story viewer: go on to the next user · light · follow-up of T-10.4 · beyond course
- **Why**: product decision of the human after Epic 12 shipped. The scenarios tagged `@T-12.4` in `e2e/acceptance/` define the behaviour.
- **Build**: after a user's last story the viewer goes on to the next user in the order of the stories row, by itself, with "Next" and with the right arrow key; "Your story" goes on to the others too. It closes only after the last story of the last user. "Previous" on a user's first story goes back to the previous user's last story, and is disabled only on the very first story of the row.
- The header, the viewer's name and the progress bars always belong to the user on screen.
- The order is fixed when the viewer opens, so a refetch does not move the reader. A pause by the button stays on for the next user.
- While the photo is held, the pause button shows the Play icon, and after the release Pause again. This is visual only: its accessible name does not change, because the hold is not a pause by the button.

**Epic 12 gate**: demo report with seeded data.

---

## Epic 13 — AWS + Vercel

Decided in T-13.0 ([ADR 0016](adr/0016-api-hosting.md)): ECS on Fargate for the API and the Motion worker, RDS PostgreSQL, Frankfurt, GitHub Actions with OIDC, no domain of our own. The system runs only while we work on it: start, check, record, delete. Only the credits of AWS's free plan pay for it. The first setup is made by hand, Epic 16 builds it with Terraform.

### Order of the tickets that lead to AWS
The free plan ends 6 months after the sign-up, so what needs no account comes first. This order counts, not the order in this file:

| # | Ticket | What | Runs in AWS |
|---|---|---|---|
| 1 | T-15.5 | Docker images of the API and the worker | no |
| 2 | T-14.1 | S3 storage provider, tested against a local S3 server | no |
| 3 | T-B.12 | Motion ready for production: the follow-ups that need no account | no |
| 4 | T-13.8 | TLS to the database, liveness, version, list of settings | no |
| 5 | T-13.9 | Real client IP behind Vercel and CloudFront | no |
| 6 | **T-13.6** | Demo seed and the run as in production. **The last ticket before the sign-up** | no |
| 7 | T-13.5 | **Sign-up**, safe account, budgets, credits. The 6 months start | $0 |
| 8 | T-13.1 | Network and image registry | about $0 |
| 9 | T-13.2 | GitHub Actions pushes images with OIDC | about $0 |
| 10 | T-13.3 | RDS PostgreSQL | $0.55 a day |
| 11 | T-13.7 | API on ECS, with HTTPS | $2.06 a day, with the database |
| 12 | T-13.4 | Web on Vercel | the same |
| 13 | T-14.2 | Lessons about the custom domain: a note, nothing is built | no |
| 14 | T-14.3 | S3 bucket and the role of the task | the same |
| 15 | T-B.10 | Motion worker on ECS | $2.87 a day, all of it |
| | | Epic 13–14 gate, Epic B gate | |
| 16 | T-16.1 | Terraform for all of it | while testing |
| 17 | T-16.4 | Private media | while testing |
| 18 | T-16.2 | Deploy from GitHub Actions | while testing |
| 19 | T-16.3 | Second environment and rollback | while testing, twice the price |
| 20 | T-16.5 | Record it, delete everything | one last day |

- T-6.7 (optional caption) is not about AWS, but it comes before T-14.1.
- T-B.10 comes before Epic 16, so that everything was built by hand once.
- Do 10 to 15 close together: each new session builds by hand what the last one deleted.
- The other tickets of Epic 15, and T-B.9, need no account. Do them before T-13.5 or after T-16.5, not in between.

### Rules for every ticket that creates something in AWS
- All console work is a human gate. The agent writes the runbook with exact steps into the ticket file. **It has no access to AWS**: the human runs the read-only checks and pastes the output without the account number.
- Before the first step, the ticket states the cost per day and the credits left.
- **Deleting is part of the ticket**: its own list, made from [the runbook](runbooks/aws-delete.md#delete-in-this-order), in the right order.
- **Done only when** the [check that nothing is left](runbooks/aws-delete.md#check-that-nothing-is-left) is in the ticket, with the credits used. What stays on purpose is named with its price.
- **Proof for the portfolio** is saved before deleting ([list](runbooks/aws-delete.md#what-we-keep-as-proof)).
- Only demo data and no real users: the terms of the free plan forbid sensitive data.
- No AWS role can be used from a pull request. Deploys run from `main`, in a GitHub environment that the human approves.

### T-13.0 Cloud account safety · beyond course
- **Build**: ADR for the hosting and the deploy tool, costs, the runbooks for the account and for deleting, and the order of the tickets. The account itself is made in T-13.5.

### T-13.8 TLS to the database, liveness, version, list of settings · beyond course
The first of three parts of T-13.6, which was too large for one PR. Needs no account.
- **Build**:
  - TLS to the database with the CA bundle of RDS, switched on by a setting. In production the API, the worker and the migrations refuse to start without it.
  - `/api/live`, the health check of the load balancer. It must not ask the database: otherwise a short failure of the database restarts every API task. This is the liveness part of T-15.4. `/api/health` keeps asking the database (A2.7).
  - `/api/health` returns the version (commit) that runs.
  - A list of all settings of the API and the worker: which are secrets, which are plain, and who sets them. A test compares it with the schema.
- **Done when**: the API, the worker with pg-boss and the migrations work with a database that accepts only TLS, and refuse a wrong CA, a wrong host name and a server without TLS; `/api/live` answers 200 while the database is down; a setting that is missing in the list fails a test.

### T-13.9 Real client IP behind Vercel and CloudFront · beyond course
The second part. Needs no account. The plan is approved: [T-13.9](tickets/T-13.9.md).
- **Follow-up of T-4.1**: behind the Vercel rewrite, the backend sees Vercel's IP or `X-Forwarded-For`. Configure Better Auth's client-IP header (`advanced.ipAddress`) so its per-IP rate limit counts real users, and trust only the proxy's header. With CloudFront there is one more hop. The address of CloudFront is public, so anybody can send that header past Vercel, with a new IP for each try, and guess passwords without a limit. So the web app sends a secret header with each forwarded request, and without it the API ignores the client-IP header (or refuses the request). T-13.4 checks it for real.
- **Done when**: two users have limits of their own, a forged IP gets no new limit, and the secret reaches neither the browser nor a log line. When the web app has no secret or an old one, the API log says so, at most once a minute and without the values.

### T-13.6 Demo seed and the run as in production · beyond course
The third part, and the last ticket before the sign-up. Everything here runs on our own machine. The plan is approved: [T-13.6](tickets/T-13.6.md).
- **Follow-up of T-12.1**: the demo in AWS needs the seed, and `production-guard.ts` refuses it there on purpose: with `NODE_ENV=production`, with a `UI_URL`, `BETTER_AUTH_URL` or database that is not local, and with a managed database (`MANAGED_ROLES`). The reason is that the passwords of the demo users are public: on a public URL anybody could sign in and start loops that cost real money. So add a switch for the demo environment only, and with it take the password of the demo users from a secret; without that secret the seed refuses. Everything else stays refused, also writing demo pictures into a bucket that is not the demo's.
- **Follow-up of T-15.5**: `pnpm stack:up` starts without demo data, because the database is on the host `db` and the seed accepts only `localhost`. The switch for the seed solves this, too.
- **Follow-up of T-14.1**: both images with S3 storage use the same test server, `versity/versitygw`, in the same Docker network. Its endpoint is then a host name, so the SDK looks for the host `<bucket>.s3`. No setting of ours is needed: give the server the network alias `<bucket>.s3` next to `s3`, and its own option `VGW_VIRTUAL_DOMAIN=s3`; the containers of the app get `AWS_ENDPOINT_URL_S3=http://s3:7070` and test keys, which only the SDK reads. Somebody has to create the bucket first. Tried in [T-14.1](tickets/T-14.1.md#both-images-with-versitygw-in-docker).
- **Follow-up of T-B.12**: as in production, both images need `ANIMATION_PROVIDER=real`, or they do not start. With made-up keys and `ANIMATION_FAL_ENABLED=false` nothing is sent, and "Slow zoom" and "Parallax" work.
- **Done when**: both images of T-15.5 run together on our own machine as in production, with the settings of T-B.12, T-13.8 and T-13.9, TLS to the database and S3 storage, and the human is ready to sign up.

### T-13.5 AWS account · light · beyond course
- **Build** (human with the [runbook](runbooks/aws-account.md)): first the check that there never was an AWS account; then the sign-up on the free plan, root MFA, an admin identity that is not root, Frankfurt, three budgets, the other $100 of credits.
- **Done when**: the checks of the runbook are in the ticket; it is known whether RDS offers PostgreSQL 18 on `db.t4g.micro`; what the credit activities created is deleted.

### T-13.1 Network and image registry
- **Lessons**: 084 Elastic Beanstalk (for the concepts)
- **Learn**: VPC, public and private subnets, route tables, security groups that name each other; why there is no NAT gateway. **Compare** with Beanstalk in the learning note: what it manages (EC2, Auto Scaling, load balancer), one instance or several, and what that costs. Beanstalk is not built.
- **Build** (human gate): VPC over two zones, security groups for the load balancer, the API, the worker and the database, ECR repositories that keep only the last images, tags.
- **Delete**: may stay (network $0, images $0.10 per GB and month).

### T-13.2 Image build with GitHub Actions and OIDC
- **Lessons**: 085 CodePipeline, 086 Build & Deploy
- **Reference**: `apps/backend/buildspec.yml`, `apps/backend/Procfile`
- **Learn**: what an OIDC token says, and how a role trusts one repository, branch and environment. **Compare** CodePipeline and CodeBuild in the learning note; they are not built.
- **Build** (human gate), in this order:
  1. The human makes the GitHub environment: only the branch `main`, and the human as required reviewer. The agent checks it with `gh api`. *If a workflow names an environment that does not exist, GitHub makes one without any protection.*
  2. The OIDC provider and a role that may only push images. Its trust policy names the exact subject, with that environment. Read the real prefix first: `gh api repos/deysan/loopsnap/actions/oidc/customization/sub`. This repository has the new format, which contains the ids of the owner and the repository, so examples without ids do not work.
  3. A workflow that builds both images and pushes them to ECR, named after the commit. **No code of the repo runs in the job that holds the role**: one job builds, without `id-token: write`, and hands the images over; a second, small one only signs in and pushes. Tags in ECR cannot be overwritten. The human pushes the workflow file.
  4. The logs are public: `mask-aws-account-id: true`, and the role and the registry address come from GitHub secrets. Read the log of the first run before anything else.
- **Follow-up of T-15.5**: push exactly the images that the job `images` has checked and scanned; do not build them a second time.
- **Before each approval** the human reads what has changed on `main` since the last one: the agent merges by itself, and the code in an image gets the rights of its task.
- **Commercial bar**: Node runtime = current LTS (the course uses 18); explain the risk of running migrations on app start (Procfile). Here they are a task of their own (T-13.7).
- **Delete**: role and provider may stay ($0); old images.

### T-13.3 RDS PostgreSQL
- **Lessons**: 087 Relational Database Service, 088 Beanstalk to RDS
- **Reference**: `src/database/database.module.ts` (SSL), `drizzle.config.ts`, `global-bundle.pem` usage
- **Learn**: security group to security group rules; TLS to RDS with the CA bundle; why the DB is not public.
- **Build** (human gate): `db.t4g.micro` in private subnets, reachable only from the API and the worker; try a backup and a restore once.
- **Commercial bar**: automated backups on; credentials in Secrets Manager.
- **Follow-up of T-13.8**: when you create the password, use only letters and digits, or percent-encode its special characters in `DATABASE_URL` (`/` is `%2F`, `@` is `%40`, `#` is `%23`, `?` is `%3F`, `%` is `%25`). With an unencoded `/`, `?` or `#` the programs refuse to start.
- **Follow-up of T-13.8**: the CA file is already in the images (`DATABASE_CA_FILE=/app/certs/rds-eu-central-1.pem`). Compare it with the CA of the real instance (`aws rds describe-db-instances --query 'DBInstances[].CACertificateIdentifier'`, by default `rds-ca-rsa2048-g1`), and with a new download of the bundle.
- **Follow-up of T-6.1**: the engine must be PostgreSQL 18 or newer: our tables default their ids to `uuidv7()` ([ADR 0003](adr/0003-primary-keys-uuidv7.md)). Below 18 the migrations fail. If T-13.5 showed that 18 is not offered on this size, take 17 and create the function before the migrations (ADR 0016); run the backend tests on 17 first.
- **Delete**: the instance, its snapshots, its kept backups, the secret.

### T-13.7 API on ECS, with HTTPS · beyond course
- **Learn**: cluster, task definition, service; the role that starts a task and the role of the task itself; load balancer, target group, health check; where TLS ends; CloudFront with a VPC origin.
- **Build** (human gate), with plain ECS (ADR 0016): cluster, logs, secrets, a private load balancer, CloudFront without caching for the API, the service, and **the migrations as a task of their own before it**.
- **Follow-up of T-15.5**: the task for the migrations is the API image with the command `node dist/database/migrate.js`. It ends with exit code 1 when a migration fails; then the new API must not start.
- **Follow-up of T-B.12**: the API goes live before the worker (T-B.10), and in production it does not start without `ANIMATION_PROVIDER=real`, `FAL_KEY` and `OPENAI_API_KEY`. Set `ANIMATION_DAILY_BUDGET_USD=0` until the worker runs: otherwise loops wait in the queue for nobody.
- **Follow-up of T-13.8**: the health check of the target group is `/api/live`. It is also green when the API cannot reach the database, for example with a wrong CA file, so a deploy is good only when `/api/health` answers 200 with the new version, too.
- **Follow-up of T-13.9**: CloudFront must pass our two headers, the secret and the client IP, on to the API (origin request policy): `x-loopsnap-proxy-secret` and `x-loopsnap-client-ip`; without that every user is untrusted, and the API logs a warning from `ClientIp` once a minute. In production the API does not start without `PROXY_SECRET`; do not give it to the worker or the migrations. Do not log request headers there (real-time logs can).
- **Comparison**: run the API through Express Mode next to it for one hour (less than $0.10), compare both in the learning note, and delete it the same day.
- **Done when**: `/api/health` answers over HTTPS with the right version; the load balancer and the database cannot be reached from outside; a broken image is rolled back by itself.
- **Delete**: CloudFront and its VPC origin, service, cluster, load balancer, target group, secrets, logs, then the database.

### T-13.4 Web on Vercel
- **Lessons**: 089 Vercel UI
- **Build**: Vercel project for `apps/web`; `API_URL`; backend `UI_URL` for trusted origins.
- **Commercial bar**: preview deployments for PRs. Without a running backend they show only pages that need none; say so in the README.
- **Follow-up of T-4.1**: check that the rate limit of T-13.9 counts real users, and that a request straight to CloudFront with a forged IP header gets no new limit. `API_URL` is fixed at build time: set it per Vercel environment. It changes each time the API is made again, so write down how to set it and build again.
- **Follow-up of T-13.9**: set `PROXY_SECRET` in the Vercel project, with the same value as in the API (how to change it: [architecture](architecture.md#the-ip-of-the-user-t-139)), **only for the environment Production** and marked as sensitive: a preview runs the code of a branch that nobody has merged, and that code could read it. `API_URL` must be `https://`, or the build stops. Switch on "Enable access to System Environment Variables": the web app sends the IP only when `VERCEL` is `1`. Send a forged `X-Forwarded-For` through Vercel and check that it does not arrive: Vercel's documentation does not say it in so many words for an ordinary browser.
- **Done when**: sign up, post, like and comment work on the public URLs; e2e smoke runs against them with a test account.
- **Delete**: the AWS parts as in T-13.7. The Vercel project may stay ($0); without the API it must show an understandable message, not a broken page.

---

## Epic 14 — S3 media

### T-14.1 S3 storage provider
Needs no AWS account.
- **Lessons**: 090 S3 Bucket, 091 S3 Upload - Part 1, 092 S3 Upload - Part 2
- **Reference**: `src/upload/storage/s3-storage.provider.ts`, `src/upload/storage/storage.module.ts`, `apps/web/next.config.js` (images)
- **Build**: `S3StorageProvider` selected by `STORAGE_TYPE`, with the same tests as the local provider, run against a local server that speaks S3 (Testcontainers). Choose the server in the plan.
- **Commercial bar**: no access keys in our settings: the SDK finds the role of the task by itself. Only the local test passes keys.

### T-14.3 S3 bucket and the role of the task · beyond course
- **Lessons**: 090 S3 Bucket (the console part)
- **Build** (human gate): the bucket; two task roles, one for the API and one for the worker (T-B.10), that may read, write and delete only there. Then the demo data: the seed runs once as a task of its own, like the migrations, because nothing outside of the network reaches the database. The bucket is private: "Block all public access" stays on, and the API passes the files on ([ADR 0018](adr/0018-serving-stored-files.md)). Each role gets `s3:GetObject`, `s3:PutObject` and `s3:DeleteObject` on the files, and `s3:ListBucket` on the bucket: without it S3 answers 403 instead of 404 for a deleted file, and the app shows that as an error (502).
- **Done when**: a photo uploaded on the public URL is in the bucket, shows in the feed and opens at the address of the app (`/api/uploads/…`); the bucket's own address of the same photo answers 403; the address of a deleted photo answers 404; there is no AWS key in any setting.
- **Delete**: empty the bucket, delete it, then the rest as in T-13.7.

### T-14.2 Custom domain and HTTPS · light
- **Lessons**: 093 Custom Domain & SSL - Backend, 094 Custom Domain - UI
- **Not built**: no domain is bought (ADR 0016). Write only the learning note.
- **Learn**: DNS records involved (A/ALIAS, CNAME, validation records); how ACM proves that a domain is ours; where TLS terminates; what would change in our setup with a domain, and what it would cost.

**Epic 13–14 gate**, after T-B.10: the system shown once from sign-up to loop, credits used so far, the proof, and a runbook for redeploy and rollback. Nothing is left running.

---

## Epic 15 — Hardening to commercial level · beyond course

### T-15.1 Test pyramid
- Fill gaps: service unit tests, router integration tests (Testcontainers Postgres), Playwright for every main flow (auth, post, like, comment, story, follow, save, edit profile). Coverage threshold in CI for `apps/backend` services.
- **Follow-up of T-12.2** (`write-acceptance`, the human merges it): A6.20, A10.13, A10.20, A11.22, A11.29 and A11.34 scan a dialog with axe while it may still fade in (100 ms), so they can fail on the contrast of half-faded colours. They should wait with `expectAnimationsOver`, as A9.17 and A7.15 do with [#105](https://github.com/deysan/loopsnap/pull/105).
- **Follow-up of T-15.7** (review nit): the "Create post" bar in `apps/web/src/app/(app)/page.tsx` stays last in the DOM, so that the tab order on a desktop does not change, and `order-first` shows it on top. Say so in the comment beside it, and add a browser test for the desktop tab order: only a measurement by hand covers it now.
- **Follow-up of T-B.7**: one e2e run failed at the sign-up with a 500, "Failed to proxy … read ECONNRESET", after some idle seconds. Probably the backend closes an idle connection at the moment when the proxy of Next.js uses it again; not checked. A user could meet it, too. Reproduce it, then compare the keep-alive times of both sides.

### T-15.2 Security pass
- `helmet`, rate limiting (`@nestjs/throttler`) on auth and upload, strict CORS, cookie settings in production, dependency audit in CI, secret scanning (gitleaks), an OWASP Top 10 checklist in the ticket with each item answered. Decide email verification on sign-up and whether the sign-up response may reveal that an email is already registered (follow-up of the Epic 3 security review).
- **Follow-up of T-7.2** (security review): when a session lookup fails in the database, Better Auth logs the raw error, and Drizzle's error message includes the query parameters, so the session token could reach the server log (read in the sources, not reproduced). Reproduce it and redact tokens in the logs.
- **Follow-up of T-6.6**: Better Auth's `get-session` answer includes the session token, so `SessionKeepAlive` puts it in page memory and an injected script could read it despite `HttpOnly`. Check whether the answer can leave the token out.
- **Follow-up of T-B.8** (second review, finding 1, the part that is not closed): `animations.create` has no key for the click that sent it. A request that is still on its way while the page reads the list, and arrives and ends before the next `create`, counts as two attempts. Send a key made in the browser and store it with a unique constraint per user, so a repeated request gets the same loop.
- **Follow-up of T-B.8**: a request that Motion refuses is no attempt, so many of them at once can still hold all connections of the pool for a moment. Let the general limit cover all of the API, not only auth and upload.
- **Follow-up of T-13.9**: what a limit for the whole API needs. T-13.9 makes the client IP known only for `/api/auth/*`, because the web app adds its two headers in `proxy.ts`, and only Better Auth reads the IP.
  - Count signed-in users by their id, not by IP: that needs no header. The IP is needed only for requests without a session.
  - To send the IP with all of `/api/*`, widen the matcher of `proxy.ts`, **but not for uploads**: on Vercel a request body that passes it may have at most 4 MB, and our photos may have 5. Next.js itself keeps such a body in memory, and cuts it off without an error above 10 MB (`proxyClientMaxBodySize`). Uploads need a session, so their limit counts by user.
  - The alternative without that limit is a `request.headers` transform in the routes of `vercel.json`. It cannot be tested on our own machine.
  - Pages that the server renders ask `/api/me` from Vercel's own address, without the two headers (`lib/auth/session.ts`): all users would share one limit. Send the headers there, too, or leave that route out.
  - Requests without the secret share one limit, apart from those of real users. `/api/live` has no limit.
  - The counter of Better Auth is in memory, for each API task. With more than one task it has to move into the database.
- **Follow-up of T-15.5** (second review, finding 2): the image scan does not see Node.js itself, because the base image has it without a Debian package. Add an automatic check that compares the Node.js version of the images with the security releases of Node.js and fails when a fix of HIGH or CRITICAL is missing.

### T-15.3 Performance and data
- `EXPLAIN ANALYZE` for feed, profile and stories on seeded data with 10k posts; indexes; remove N+1; image sizes and cache headers; Lighthouse score in the ticket. Server-side `statement_timeout` for the pool, chosen from the measured slowest queries (follow-up of T-2.3 review finding 4: the health check's client-side timeout leaves a stalled query holding a pool client).
- **Follow-up of T-6.4**: uploads that no post, avatar or story uses stay on disk and in the `upload` table forever (a user can upload without posting). Add a cleanup job that removes records and files older than a day that nothing references, and removes a deleted user's files (the `upload` rows cascade, the files do not). A key may back several posts of its uploader (decided in T-6.4 review, finding 2), and later an avatar or a story too, so a file is deleted only when no post, avatar or story references its key any more. A loop that is being made or waits to be shared also counts as a reference to its photo (AB.31).
- **Follow-up of T-B.6**: the same job also covers the photo of a loop that failed, was canceled, discarded or expired. The cleanup of Motion deletes only the three files of the loop and keeps the photo.
- **Follow-up of T-B.6**, for the ticket that lets users delete their account: the rows of `animation` go with the user, and the budget of the day is counted from them, so the app would forget what it has spent today. Keep the costs (ADR 0013).
- **Follow-up of T-7.1**: replacing a profile picture leaves the old file and its `upload` row behind; the same job must treat `user.image` as a reference and remove what nothing names any more.
- **Follow-up of T-6.6**: with `deferSessionRefresh`, Better Auth no longer deletes an expired `session` row when it reads one. Delete expired rows in the same cleanup job. The feed loads in the browser after the page; measure whether prefetching it on the server is worth it.
- **Follow-up of T-7.2**: `TrpcAuthMiddleware` looks the session up once per procedure, so a batch of N calls makes N queries. Measure it on the real pages and share the lookup per request if it matters.
- **Follow-up of T-12.1**: `users.getSuggestedUsers` counts the followers of every user the reader does not follow. Measure it with many users, and keep the counts or the order somewhere if it matters.
- **Follow-up of T-12.3**: after a like, save or comment React Query reads all loaded pages of the open list again, one after another, and posts far off the screen stay in the page. Measure both after 20 pages; read only the changed post again, or draw only the visible posts, if it matters.

### T-15.4 Observability
- Structured logs (pino) with request id; `/api/live` (liveness, built in T-13.8) and `/api/health` (asks the database, A2.7); error tracking (Sentry or similar free tier) for web and backend; CloudWatch alarms for 5xx rate, CPU and RDS storage.
- **Follow-up of T-13.0**: the liveness part is built in T-13.8. The alarms need AWS: define them in Terraform (T-16.1). The rest needs no account.

### T-15.5 Docker images
The first of the tickets that lead to AWS ([order](#order-of-the-tickets-that-lead-to-aws)). Needs no account.
- Multi-stage Dockerfile for the backend (small runtime image, non-root user); `docker compose` profile that runs the whole stack; image scan in CI.
- **Moved here from T-B.10**: the image of the Motion worker with ffmpeg 7.1 (first moved there from T-B.5 by the human on 2026-12-30). A check makes a real "Slow zoom" and "Parallax" loop inside it with 0.5 vCPU and 1 GB, the size that ADR 0016 counts with, and records time and memory.
- Decide x86 or arm64: arm64 is about 10 % cheaper on Fargate, but the build on GitHub and the tests must use the same.
- **Follow-up of T-0.4**: the root `prepare` script runs `scripts/prepare.mjs`, which `turbo prune --docker` does not copy. Install with `pnpm install --frozen-lockfile --ignore-scripts` in the image (and allow only the build scripts that are needed), or copy `scripts/prepare.mjs` into the pruned tree.
- **Follow-up of T-15.5, done** in the PR `ci: build, check and scan the images`: CI builds, checks and scans the images in the job `images`, on GitHub's arm64 runner.
- **Follow-up of T-15.5**: `CLAUDE.md → Commands` does not name `pnpm stack:up`, `check.mjs` and `scan.mjs`. Add them in the next `chore(factory)` PR.

### T-15.6 Drizzle 1.0 upgrade · beyond course
- When Drizzle 1.0 is stable (`npm view drizzle-orm dist-tags`), upgrade with the official guide: new relations API (relational queries v2), migration folder conversion, tests green before and after. If 1.0 is still not stable, record that and move the ticket to the next epic.

### T-15.7 "Create post" button covers "Post" on a phone · light · follow-up of T-12.3 · beyond course
- **When**: after T-F.10. It is the second pilot of the ticket driver; the human starts it.
- **Why**: on a phone the round "Create post" button is fixed at the bottom right and can cover the "Post" button of a comment, depending on the scroll position. A tap then opens the wrong thing.
- **Build**: at phone width the user can always reach and tap "Post" while writing a comment, at any scroll position. "Create post" stays easy to reach, and nothing changes on a desktop. The same for every other control that the button can cover on the pages that have it.
- **Done when**: a browser test at phone size writes a comment, brings "Post" to the place where it was covered, and taps it; the test fails on the old code. The acceptance scenarios pass unchanged.

**Epic 15 gate**: report with test counts, coverage, security checklist and Lighthouse.

---

## Epic 16 — Infrastructure as Code and CD · beyond course

The [rules for AWS tickets](#rules-for-every-ticket-that-creates-something-in-aws) and the [order](#order-of-the-tickets-that-lead-to-aws) of Epic 13 count here, too. T-16.4 comes before T-16.2.

### T-16.1 Terraform foundation
- Build everything of Epic 13, T-14.3 and T-B.10 again, now with Terraform: remote state (S3 + locking), tagging, modules. The parts made by hand are deleted first, not imported: there is no data to keep.
- First the human adds `/infra/` to `.github/CODEOWNERS`: also a plan runs code from the repo, with the rights of the admin.
- The human runs `plan` and `apply`, and the summary of the plan goes into the PR without the account number. CI runs only what needs no account (format, validate).
- The alarms of T-15.4: 5xx rate, CPU and RDS storage.
- **Delete**: everything with Terraform, then the check. The bucket with the state stays until T-16.5 (a few cents).

### T-16.4 Private media
- Private S3 bucket behind CloudFront with Origin Access Control; long cache for immutable keys; no AWS keys in app env.
- **Follow-up of T-14.1**: the bucket is private already, and the API passes the files on ([ADR 0018](adr/0018-serving-stored-files.md)). Here CloudFront takes that over. If the files then have another address than the app, "Download GIF" needs CORS, because it reads the file with `fetch`, and Next.js needs the image host.
- Evaluate presigned direct-to-S3 uploads (the browser uploads to S3, the API only signs and validates) against the course's upload through the API; ADR.
- **Delete**: with Terraform. CloudFront takes some minutes.

### T-16.2 GitHub Actions deploy with OIDC
- Deploy the backend from GitHub Actions using an OIDC role (no long-lived AWS keys), from `main` and after the human's approval; migrations as an explicit step before the new version starts, as an ECS task and never on the runner; Vercel previews per PR.
- The rules of T-13.2 count here, too: no code of the repo next to the role, and the human reads the changes before approving. The image is deployed by its digest, and the role may pass on (`iam:PassRole`) only the exact roles of our tasks.
- The deploy prints the version, and `/api/health` returns the same. Save the log of one good run and of one failed run that rolled back.
- **Delete**: with Terraform. The role may stay ($0).

### T-16.3 Environments and rollback
- Staging and production from the same code, with promotion from staging; rollback runbook tested once on staging. Both run together only for the test: about $6 a day.
- **Delete**: both environments, then the check for both.

### T-16.5 Record it and delete everything · beyond course
At the latest 5 months after the sign-up.
- Build everything from nothing with Terraform and write down the time. Record the proof: video, screenshots, the final diagram, a deploy and a rollback, credits used by service.
- README: what was built, why it is not online, what it cost, and what would change for real users.
- **Delete**: everything for good, also state, images, logs, roles. The check shows that nothing is left. Then the human decides whether to close the account now or to let it end.

**Epic 16 gate**: architecture diagram of the deployed system and the CD pipeline, and the proof. Nothing is left in AWS.

---

## Epic B — Bonus: Motion (AI-animated photos) · beyond course

Order: T-B.1 to T-B.9 can start once Epic 12 is shipped (they need posts and uploads, not the cloud). T-B.10 comes after T-14.3 and before Epic 16 ([order](#order-of-the-tickets-that-lead-to-aws)). T-B.11 comes after T-B.8 and before real users. T-B.12 comes before T-13.8.

Goal: a user uploads a photo, chooses a motion style (or writes a short prompt) and gets a seamless 2–4 second loop. The feed plays it as a muted looping MP4; the user can download a GIF. Provider costs are controlled per user and globally.

Decided in T-B.1 ([ADR 0011](adr/0011-motion-video-provider.md)): Gemini Omni Flash 1.2 through fal is the default, MiniMax H3 Max Turbo through fal the fallback, switched by hand with a setting. ffmpeg makes "Slow zoom" and "Parallax" on our own machine, and both go on working when fal is down.

**No paid generation just for tests** (decided by the human on 2026-12-30). In T-B.4 to T-B.9 the tests, CI, the driver steps and the checks by hand use `mock`, `ffmpeg`, the fake fal server and the clips already paid for in T-B.1 and T-B.3. No ticket plans paid clips. The first real clips after that are the showcase clips of the human (under T-B.7); until then only the human starts a real generation.
- The paid clips are not in git. They are in the agent's sandbox, in `~/motion-spike/clips` (14 clips from fal, and 5 free ones) and `~/loopsnap-live-check` (2 clips). CI cannot see them.

Facts, checked on 2026-12-29. This market changes monthly, so check them again before T-B.3:
- OpenAI shut down the Sora API on 2026-09-24, so OpenAI cannot generate the video. OpenAI models are still useful for moderation and for writing a motion prompt from the image.
- Google retired the Veo 3.1 preview models in the Gemini API on 2026-10-22; Gemini Omni Flash 1.2 is the current image-to-video model there (about $0.07/s at 720p; 3–15 s, at most 10 s with an end frame; only 16:9 and 9:16; always with sound).
- fal.ai gives one SDK for many image-to-video models (MiniMax H3, Kling, Wan, Seedance, Gemini Omni Flash), most of them priced per second. A 3-second clip was billed at $0.12 (H3 Max Turbo), $0.25 (Kling 3 Standard) and $0.26 (Omni). It takes prepaid credit, $10 at least.

### T-B.1 Spike: provider comparison and ADR
- Try at least Gemini Omni Flash (direct), two fal.ai models and a local ffmpeg effect on the same five test photos (people, pets, landscape, food, a city at night). Budget $5, keys provided by the human.
- Measure latency, cost per clip, quality notes, loop seam, content refusals, terms of use, data retention.
- **Output**: ADR choosing the default provider and a fallback; sample outputs kept outside git (or tiny, licence-free ones in `docs/`).
- **Follow-up of T-B.1** (one `write-acceptance` PR for the budget, the consent and the switch, in a separate session after T-B.1 is merged; the human merges it; before T-B.6). Budget: Q1 in `e2e/acceptance/epic-b.md` still says a global budget of $2 a day, about 9 loops at $0.07 per second and $60 a month. The human decided on $1 a day at the start, about 3 Omni loops at $0.26, so at most about $30 a month. It stays a setting. Consent and switch have no scenario yet; the human decided both on 2026-12-29:
  - Consent: before the first loop with a fal style, a dialog says that the photo goes to fal and Google. The user confirms that they are 18 or older and agrees; the date is stored. "Slow zoom" and "Parallax" need no consent.
  - Switch: when fal is down, a person switches the fal styles off by a setting. The user sees that they are not available, and "Slow zoom" and "Parallax" keep working.

### T-B.2 Data model and contracts
- `animation` table: id, user, source image key, preset, prompt, provider, provider job id, status (`queued`, `processing`, `succeeded`, `failed`, `canceled`), error, MP4 key, GIF key, poster key, cost, timings. `post.media_type` (`image` | `animation`) and a link to the animation.
- Zod schemas and types in `@repo/trpc/schemas`. Migrations with indexes on `(user_id, created_at)` and `status`.
- **Follow-up of T-B.1**: store the model as well as the provider (Omni and H3 are both fal), and two costs: the reserved highest price and the bill, which is empty while it is unknown. Store for each user the date of the consent to the fal styles. Store the version of the consent text together with the date.
- **Follow-up of the Epic B scenarios** (`e2e/acceptance/epic-b.md`): the status does not say everything, so also store when the provider started (a canceled loop counts only after that, AB.4), when the loop was ready (the 24 hours start there, AB.31), and when and why it stopped waiting: shared, discarded or expired. A partial unique index allows each user one loop that is being made or waits (AB.15); it cannot look at the clock, so a new loop first closes an expired one. The row and its cost stay when the files are deleted, so the file keys can be empty again. One loop backs at most one post (unique link, AB.11). Index the source image key, because the file cleanup asks for it. Not here: T-B.8 adds the result of the safety check, what it needs to count attempts, and the table of reports (one per user and post), with its own migration.

### T-B.3 AnimationProvider and adapters
- Interface in the style of `StorageProvider`: `submit`, `getStatus`, `fetchResult`, `cancel`.
- Adapters: `mock` (deterministic, instant, for tests and CI), `ffmpeg` (free: "Slow zoom" and "Parallax", see below), and fal with the two models of [ADR 0011](adr/0011-motion-video-provider.md) (Omni Flash 1.2, H3 Max Turbo). `ANIMATION_PROVIDER` chooses between `mock` and the real ones.
- **Follow-up of T-B.1**: `fetchResult` can fail although the status says "completed"; the contract tests cover it. What a canceled job costs at fal was not tried and will not be: it counts at its highest price (T-B.4). With the real adapters, the style chooses between ffmpeg and fal, and a second setting chooses the model at fal. Take the headers from `scripts/spike/motion/fal.mjs` (keep no request, delete the file after a day, no repeat, no other model). Leave `scripts/spike/motion/` in place: T-B.5 deletes it, after the live check below has passed.
- One shared contract test suite that every adapter must pass.
- **"Parallax"** (decided by the human on 2026-12-29, after free test clips from the five spike photos): the photo as a card that tilts in front of a large blurred copy of itself, with a thin light edge so that it stays visible on dark photos. It runs on our own machine and is treated exactly like "Slow zoom": free, no consent, goes on when fal is down or the global budget is used up, counts for the user's 3 loops, and stops only when the budget is set to 0.
  - The recipe below made all five clips (720 × 1280), whose loops all close (the seam is no bigger than the steps beside it). It also ran on one photo cut to 720 × 720 and 720 × 900; those two seams were not measured. One clip takes about 7 seconds. Port it to the style of this repo and keep the numbers. "Slow zoom" was in a script of the spike, which T-B.5 deleted; both recipes are now in `apps/backend/src/animations/providers/ffmpeg-recipes.ts`.
  - Known and accepted: the photo is about 20 % smaller than the frame, and dark parts of the blurred background can show faint lines.

  ```js
  /** `width` x `height` is the size of the clip, in the shape of the photo; both even. */
  export function cardArguments(photo, clip, width, height) {
    const FPS = 24, FRAMES = 72;
    const w = 2 * width, h = 2 * height; // twice the size, scaled down at the end: smooth edges
    const wave = (name, n) => `${name}(2*PI*${n}/${FRAMES})`; // a full turn, so the loop closes
    const [sin, cos] = [wave('sin', 'on'), wave('cos', 'on')];
    const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y], i) =>
      `x${i}='W/2+(${x})*W*0.405*(1+(${y})*0.030*${cos}+(${x})*0.035*${sin})+W*0.030*${sin}':` +
      `y${i}='H/2+(${y})*H*0.405*(1+(${x})*0.045*${sin}+(${y})*0.020*${cos})+H*0.010*${cos}'`);
    const tilt = `perspective=${corners.join(':')}:sense=destination:eval=frame:interpolation=linear`;
    const drift = `x='(iw-ow)/2+${0.09 * w}*${wave('sin', 'n')}':y='(ih-oh)/2+${0.05 * w}*${wave('cos', 'n')}'`;
    const graph = [
      `[0]scale=${w}:${h}:flags=lanczos,format=gbrp,loop=${FRAMES - 1}:1,setpts=N/${FPS}/TB,split=2[a][b]`,
      // the background: larger, blurred, darker, moving against the card
      `[a]scale=${width}:${height},gblur=30,eq=brightness=-0.10:saturation=1.15,scale=${1.25 * w}:${1.25 * h}:flags=bicubic,crop=${w}:${h}:${drift},format=gbrp[back]`,
      // the card with its light edge; the mask cuts off the outer 6 pixels, so 6 of 12 stay
      `[b]format=yuv444p,drawbox=c=white@0.45:t=12,format=gbrp,${tilt}[card]`,
      `color=white:s=${w}x${h}:r=${FPS},format=gray,drawbox=c=black:t=6,${tilt},split=2[m][s]`,
      `[s]scale=${width / 2}:${height / 2},gblur=12,format=gray,geq=lum='lum(X,Y)*0.5',scale=${w}:${h},format=gbrp[shadow]`,
      `color=black:s=${w}x${h}:r=${FPS},format=gbrp[black]`,
      `[back][black][shadow]maskedmerge[under]`,
      `[m]format=gbrp[mask]`,
      `[under][card][mask]maskedmerge,scale=${width}:${height}:flags=area,format=yuv420p[v]`,
    ].join(';');
    // -framerate: without it a photo is read at 25 fps, and the loop loses a frame at the seam
    return ['-loglevel', 'error', '-y', '-framerate', `${FPS}`, '-i', photo, '-filter_complex', graph,
      '-map', '[v]', '-frames:v', `${FRAMES}`, '-r', `${FPS}`, '-an', '-c:v', 'libx264', '-crf', '20',
      '-movflags', '+faststart', clip];
  }
  ```

- **Money** (decided by the human on 2026-12-29): the steps of the ticket driver make no paid request and never open the fal key. Tests and CI use `mock`, `ffmpeg` and a fake fal server.
- **Live check**: the ticket also builds a small script that sends real requests through the new fal adapter. Only a person starts it; no test, CI job or driver step does.
  - A hard limit of $0.50 in total, over all runs. Before each request the script sets aside the highest price ($0.16 for H3, $0.27 for Omni) and refuses when the sum would pass the limit. It never sends a request again when the answer was lost.
  - Order: one H3 clip first (about $0.12), then one Omni clip (about $0.26).
  - When: in a chat session, after the driver has opened the PR and before the merge, and only after the human's yes. The human provides the fal key. The PR is not merged before the check has passed.

### T-B.4 Job queue and worker
- **Queue** (decided by the human on 2026-12-30): **pg-boss on our PostgreSQL**, not BullMQ with Redis. No extra service to pay for, secure and monitor; the loop and its job are saved in one transaction; our load is small. The price: load on the main database, and tables of its own next to our migrations. Look again with many more jobs per second, or when something else needs Redis, too.
- Write the ADR with these reasons (options: pg-boss, BullMQ + Redis, SQS), and update the queue row in [`docs/technology-choices.md`](technology-choices.md): built, with a link to the ADR. Also update the line about Redis and BullMQ in the README.
- Separate worker process, a second entry point inside `apps/backend` (a new `apps/worker` would need its own ESLint and Vitest configs, which have a code owner and would stop the driver), so long jobs never block the API. Retries with backoff, timeout, idempotency key per request, dead-letter handling, provider polling or webhook.
- **Rules for the queue and the worker** (decided by the human on 2026-12-30):
  - The loop and its job are saved in one transaction.
  - The job holds only the id of the loop, never the prompt or the photo.
  - A retry of the queue, or a worker that died, must never send a paid request a second time. The state in our `animation` table decides, not the queue. Test a crash before, during and after the request: before it, the request may still be sent; during it, nobody knows whether fal took it, so it is never sent again; after it, the worker goes on with the stored job id of the provider.
  - pg-boss keeps its tables in a schema of its own. The ADR says how they are created and upgraded next to our Drizzle migrations, and `db:generate` stays clean.
  - `pnpm dev` starts the worker, too, and the worker becomes an entry in `APPS` of `scripts/check-dev.mjs`. So scenario A2.3 is due in `verify-change`.
  - Tests use `mock`, `ffmpeg` and the fake fal server only. No file with a code owner changes.
- **Follow-up of T-B.1**: each job has a time limit, also when the provider says "completed" but has no result (1 of 5 Omni requests). It then fails, does not count for the user (AB.9), and stays in the global budget of the day at the highest price, because its bill never arrives. A canceled fal job also counts at its highest price until a bill is known; what it really costs is not tested (decided by the human on 2026-12-30). Never send a request again when its answer was lost. Count failures per model and warn the human: the switch to H3 is made by hand.
- **Follow-up of T-B.2**: the worker never logs the message, the stack or the detail of a failed query on `animation`, because they can hold the user's prompt; only the error code, the constraint and a stack without the parameters (`docs/architecture.md`, "Motion").
- **Follow-up of T-B.3**: import `AnimationProvidersModule`, store the answer of `choose` with the loop, and act on the `kind` of an error (`docs/architecture.md`, "Who makes the clips"): `unknown` is never sent again, `job_lost` of ffmpeg may be started again. Status, result and cancel of an ffmpeg job must go through the worker process that submitted it: any other process answers `job_lost` or `canceled` while ffmpeg goes on. A cancel of a mock job must go through the worker, too: only the process that made it remembers it. One "Parallax" at a time: it takes all cores for some seconds, and the adapter does not limit it. Warn when a bill is over the reserved price, because the prices are constants in `fal-models.ts`. Integration tests that start the app must set `ANIMATION_PROVIDER=mock`, because a developer's root env file may say `real`. The words `test:lost` ("completed", but no result) and `test:hang` of the mock test the time limit.
- **Follow-up of T-B.3** (review round 2, finding 1; the live check of T-B.3 passed without meeting it): in `live-check.ts`, `billOfFailure` asks for the bill of a failed job only once. When that answer is lost (`unavailable`), the entry becomes `failed` without a bill, `resume` never asks again, and every later paid request is refused. Let `unavailable` through, so that the loop in `waitForResult` asks again until its deadline. Test: a failed job whose result is cut once and then gives 422 with units. The human also decides what the runbook allows when the dashboard shows that a failed request cost nothing. The worker reads the bill of a failed job in the same way: ask again there, too.
- **Follow-up of T-B.3** (review round 2, finding 2): say in the comments of `MockAnimationProvider` and `AnimationJob` that only the process that canceled a mock job knows about it. Today they say that another process sees the same job.

### T-B.5 Media pipeline
- ffmpeg: MP4 (H.264, `faststart`, muted) for the feed, GIF with a generated palette (`palettegen` + `paletteuse`, about 12 fps, 480 px wide, infinite loop) for download, JPEG poster. Optional boomerang loop for a seamless seam.
- Size budget: GIF under 8 MB, MP4 under 2 MB; reject or downscale above it. Store through `StorageProvider`.
- Tests run the pipeline on tiny fixtures. The Docker image of the worker with ffmpeg is part of T-15.5 (moved out of this ticket by the human on 2026-12-30).
- Delete `scripts/spike/motion/`, but only after the live check of T-B.3 has passed. Take over `measure.mjs` first if the check of the seam needs it.
- **Follow-up of T-B.1** ([ADR 0011](adr/0011-motion-video-provider.md)), without paid clips (see the decision at the top of this epic):
  - Shape: Omni makes only 9:16 and 16:9. Fill a square or 4:5 photo up to the nearer of the two before the request, and cut the filling off afterwards (AB.24). Test the geometry with ffmpeg: a filled photo becomes a clip, and after the cut the clip has the shape of the photo and nothing of the filling.
  - Seam: the end frame does not guarantee a good loop. Blend the end into the start, and refuse a clip with a hard cut. The measure of the spike finds H3's cut, but not the one in Omni's coffee clip, and it gives high numbers for a good clip (Omni's lake), so set its limit on all saved clips.
  - **Fixtures and the limit** (decided by the human on 2026-12-30):
    - Small copies of three clips go into the repo: coffee H3, coffee Omni and cat Omni, without sound and metadata, with their source and licence next to them (`docs/tickets/T-B.1.md`). Not the lake: nobody has confirmed the licence of its photo. Test its case, a good clip with high numbers, with generated frames.
    - The limit for a hard cut is set on all original saved clips, also the lake. The small copies test only "refused" or "accepted", because shrinking a clip changes its numbers.
  - **A refused clip** (decided by the human on 2026-12-30): the loop fails with a reason of its own, keeps its bill in the global budget and is never sent again by itself. It does not count for the user's 3 loops, like every failed loop (Q2 in `epic-b.md`).
  - Remove the sound track, and encode every clip again: three of four Omni clips were over 2 MB.
- **Follow-up of T-B.3**: the text of `custom_prompt` goes to the model unchanged, so it does not ask for a still camera, which the filling needs. The seam of an ffmpeg loop is clean, but encoding very small clips makes the first frame visibly different from the last: check the seam after encoding again.
- **Follow-up of T-B.4**: the GIF and the still picture that `LoopFiles` stores are only stand-ins, made from the photo. Make them from the clip, before T-B.6 lets users create loops.
- **Follow-up of the live check of T-B.3**: with "Subtle motion" Omni added a bird that is not in the photo. It flies in and leaves before the end, so the seam is fine, but the style must not invent things. Add to the prompts of the preset styles ("Subtle motion", "Water and sky") that nothing new appears. The user's own text in "Custom prompt" stays as it is.
- **Unproven with the real model after this ticket.** Say so in the ticket file and in ADR 0011; the showcase clips (T-B.7) are the check:
  - what Omni does with a filled photo: whether things move in from the filling or out into it, and whether the camera stays still;
  - whether "nothing new appears" keeps birds and other things out;
  - whether the blended seam looks good, and the limit for a hard cut is right, on clips that were not used to set it.

### T-B.6 API, quotas and cost control
- tRPC `animations.create`, `get`, `list`, `cancel`; publish an animation as a post.
- Status in the UI by polling (`refetchInterval` until a final status); SSE is optional.
- Per-user daily quota, global daily budget kill switch (`ANIMATION_DAILY_BUDGET_USD`), cost recorded per job; tests for quota and kill switch.
- **Follow-up of T-B.1**: the global budget starts at $1 a day (the human, 2026-12-29). Reserve $0.27 for an Omni clip before it is sent, then record the bill: billed units × base price. Add a setting that switches off only the styles that use fal, for the time when fal is down (decided by the human, 2026-12-29). The API then refuses them, and "Slow zoom" and "Parallax" go on; a budget of 0 cannot do this, because it stops every loop (AB.18). The API also refuses a fal style when the user has no stored consent. When the global budget is used up, only the fal styles are refused: "Slow zoom" and "Parallax" cost nothing, go on, and count for the user's 3 loops (AB.17, AB.18). A budget of 0 still stops every loop. The refusals have a fixed order (`epic-b.md`, "What counts as an attempt"). The API also refuses a fal style when the stored consent is for an older version with other companies (AB.34).
- **The servers of the e2e run are ready** (`chore(factory)` PR before this ticket; the files have a code owner, so this ticket does not change them). `pnpm test:e2e` starts the worker next to the API, in CI and locally, and waits for it. Every run has `ANIMATION_PROVIDER=mock`, a time limit of 20 seconds, `ANIMATION_DAILY_BUDGET_USD=1000` and no real key (`MOTION` in `scripts/e2e-stack.mjs`). It never reuses a running `pnpm dev`. The CI job `checks` installs ffmpeg 7.1.1.
- **Settings left for this ticket**, in `apps/backend/src/config/env.ts`, with exactly these names, because the e2e run and the scenarios (`e2e/acceptance/helpers/second-app.ts`) set them. Each one also goes into `dev.passThroughEnv` in the root `turbo.json` and into `.env.example`:
  - `ANIMATION_DAILY_BUDGET_USD`: a number, 0 or more, default 1. It must accept `0` (all of Motion is off), `0.60`, `100` and `1000`. Refuse an empty value: `z.coerce.number()` turns it into 0, which would switch Motion off without a word.
  - `ANIMATION_FAL_ENABLED`: `true` or `false`, default `true`. Not `z.coerce.boolean()`, which reads `false` as true.
  - The limits per user are settings, too (Q1 in `epic-b.md`). The e2e run does not set them, so their defaults must be the numbers there: 3 loops a day here, 10 attempts in 10 minutes in T-B.8.
- **Follow-up of the Epic B scenarios**: a scheduled cleanup deletes the files of discarded loops, and of unshared loops 24 hours after they were ready. The row and its cost stay (AB.31).
- **Follow-up of T-B.2**, to be done before `animations.create` exists: for a failed query `TrpcErrorLogger` logs only the error code, the constraint and a stack without the parameters. Today it logs the message and the stack of every 500, and Drizzle puts the parameters into the message, so a failed insert would log the user's private prompt. This also protects captions and comments. Change the error log of `StoriesCleanup` in the same way, because one of its queries reads `animation`.
- **Follow-up of T-B.2** (review nit): in `apps/backend/test/stories.cleanup.int.test.ts` the test "keeps the photo of a loop that is shared while the uses are counted" gives its connection back with the table lock still held when it fails before its commit, so later tests time out and hide the cause. Close the connection in `finally` (`other.release(true)`).
- **Follow-up of T-B.3**: `isFalPreset` says which styles need consent, switch and budget; use it instead of a second list. `cancel` and `get` never ask the ffmpeg or mock adapter in the API process: it does not know an ffmpeg job and answers falsely (`canceled`, `job_lost`), and the worker would not see its cancel of a mock job: the status comes from the database, and a cancel goes to the worker process that submitted the job. Add the word `test:fail-once` of the fake provider (`epic-b.md`): it depends on the user, whom a provider does not know.
- **Follow-up of T-B.4** (review round 2, finding 1), to be done before `animations.create` exists: a late job can miss its cancel. Worker A is submitting and is taken for dead; worker B finds `processing` without a job id, writes `submit_lost` and completes the job of the queue. Then A gets its answer and cancels, but fal does not answer. A's error cannot bring the completed job back, so nobody cancels again, and the paid job runs to its end (its price stays reserved). In `LoopRunner.make`, when the status after `saveJob` is not `processing`, use the tries within the same run, as for a deleted user. Let the test "is canceled by the next run when the loop has failed and fal did not answer" expect several cancels in one run, because it calls `run` by hand today. Correct the comment of `cancel`, `docs/architecture.md` and ADR 0012 with it.
- **Follow-up of T-B.4**: create loops with `AnimationsService.create(tx, …)`, which checks nothing but the open loop.

### T-B.7 UI
- "Animate" step in the create-post dialog: style presets (subtle motion, slow zoom, parallax, water and sky, custom prompt), progress, preview, publish or discard.
- Feed and post modal play `<video autoPlay muted loop playsInline>` with a poster; "Download GIF"; an "AI-generated" badge.
- **Follow-up of T-B.1**: build the consent dialog before the first loop with a fal style (the decision is in the follow-up under T-B.1; none for "Slow zoom" and "Parallax"), be ready for a wait of about a minute with Omni, and show which styles are not available while the fal styles are switched off (T-B.6).
- **Follow-up of T-B.6**, how to use the API:
  - Poll `animations.get` until a final status. To find the open loop after a reload, read the first entry of `animations.list`.
  - After any refusal of `animations.create`, show its message and read `animations.limits` again. 428 opens the consent dialog. 409 from `animations.consent` means that the text on the page is out of date.
  - When the answer to a share is lost, the next try gets 409. Then read the loop: `closedReason: 'shared'` means that the post exists.
- **Follow-up of T-B.5**: `gif_key` is `<id>.gif`, so the file name with "ai-generated" (AB.23) has to come from the download.
- e2e with the `mock` provider: upload → animate → publish → video visible in the feed.
- **Showcase clips, after this ticket** (decided by the human on 2026-12-30; the human makes them, no agent and no driver step): a few clips for the portfolio, made in the app with the real provider, for about $4 in total, some from square and 4:5 photos. They are also the real check of the points that T-B.5 leaves unproven; write the result into ADR 0011. If square photos look bad, H3 for them is the fallback. The human made one real loop from a square photo on 2026-12-31: it looked good and cost $0.26 (ADR 0011). One clip is a good sign, not a proof.
  - **Follow-up of T-B.5** (second review, finding 2): look for quick flashes in these clips, too. Two of them within a few frames hide each other from the check for a hard cut (ADR 0011).
  - $4 is about 14 Omni clips at $0.27. The global budget of $1 a day and the 3 loops per user stop that on the first day, so raise both settings for this run, or spread it over some days.

### T-B.8 Safety
- Moderate the input image and prompt before calling the paid provider and record the result; clear refusal messages; label AI content; rate limit; a report link.
- **Decided by the human on 2026-12-31** ([ADR 0014](adr/0014-motion-safety-check.md); scenarios AB.26 to AB.29 and AB.37 to AB.39):
  - **Check**: the OpenAI Moderation API (`omni-moderation-latest`) checks the photo and the prompt before a loop with a fal style. It is free. Its gaps are in the ADR: in photos it does not look for sexual content with minors, hate, harassment or illicit content, and suspected child abuse material must not be sent to it. "Slow zoom" and "Parallax" are not checked and need no consent. Tests and CI use a fake check; the real key is the human's job.
  - **Consent**: a new version of the text names fal, Google and OpenAI, so everybody is asked again. It has the line "I have the right to use the photos I animate, and the people in them agree." as text that belongs to "Agree", not as a second checkbox. The checkbox "I am 18 or older" stays.
  - **Taking the consent back**: a part "Motion" in the settings of the user's own profile, with a confirmation (`animations.withdrawConsent`). Afterwards the fal styles ask again. Loops that are being made, wait or are shared stay. The page says that photos already sent cannot be called back.
  - **Attempts**: the limit counts requests for every style, also the free ones. An attempt is a request that passed all the earlier reasons for a refusal; it still counts when the check refuses it or is down.
- **Follow-up of T-B.6**: the limit of 10 attempts in 10 minutes goes into `AnimationsService.request` after "no loops left today" and before the budget (`epic-b.md`, "What counts as an attempt"). A refused request rolls its transaction back today, so an attempt that must be counted has to be stored in another way. Until then, many requests of one user at once can hold all connections of the pool for a moment.
- **Follow-up of T-B.1**: expect refusals of photos with children in the EEA, Switzerland and the UK, and of some recognizable people. Say honestly in the consent that we do not know how long Google keeps a photo that comes through fal.
- **Follow-up of T-B.7** (review round 3, three minor findings, read in the code and not reproduced). They are in the UI that this ticket changes anyway:
  - `use-create-post.ts`, `hasOtherDraft`: with two filled drafts and an open loop from another tab, nothing leads to the draft that is not on screen until that loop is over. Hide "Show other photo" only when the open loop belongs to the other draft, and click it in the test "asks before a loop from another tab takes the place of a photo".
  - `use-create-post.ts`: when a loop expires, or is discarded in another tab, while its preview is on screen, the preview turns into the Motion step without a message. Go to the photo with "The loop is no longer kept", as at the next opening. Test it with a loop that expires and a window that gets the focus back.
  - `loop-player.tsx`: on a phone in landscape a loop in the feed is higher than two windows, so half of it is never in view and it does not start by itself ("Play loop" works). Also count a loop that fills half of the height of the window.
- **Follow-up of T-B.7**: scan the question "Drop your other photo?" with axe in both themes; no test opens it for that.
- **Follow-up of T-B.7**, ideas that no scenario asks for, so the human decides first: a message outside the dialog when a loop is ready, and pausing the loops of the feed while a dialog lies on top of it.

### T-B.11 The app is for people who are 18 or older
After T-B.8 and before real users. Decided by the human on 2026-12-31, because Google forbids apps that people under 18 are likely to use ([ADR 0014](adr/0014-motion-safety-check.md)). It lowers the risk; nobody has confirmed that it is enough for Google.
- Sign-up gets a checkbox "I am 18 or older", not ticked, between "Confirm Password" and "Create account". The API refuses a sign-up without `isAdult: true`, whoever sends it (scenarios A1.18, A1.19 and A3.16).
- Existing accounts need no confirmation later, because there are no real users yet.
- `fillSignup` and `registerUser` in `e2e/support/auth.ts` do not know the checkbox yet: the PR with the scenarios may change only `e2e/acceptance/`. Change them here, and look for other code that signs up users, such as the seed and the integration tests.
- (Done in #169) **Follow-up of T-B.11**, after its merge, on a `test/*` branch: the helpers in `e2e/acceptance/helpers/sign-up.ts` work with and without the checkbox only until this ticket has shipped. Let them insist on it.
- **Follow-up of T-B.8** (review round 3, a nit): `askWhoIsToBlame` in `openai-safety-check.ts` drops the error when one of the two extra requests fails, so the refusal becomes `photo_and_prompt_refused` and nobody sees why. Log a warning with only the code of the `SafetyCheckError`, never the text of an answer, and name that line in `docs/runbooks/motion-safety.md`. It is here because this is the next ticket, not because it belongs to the sign-up.

### T-B.12 Motion ready for production · beyond course
What Motion still needs before it is deployed, and what needs no AWS account. Before T-13.6 ([order](#order-of-the-tickets-that-lead-to-aws)).
- **Follow-up of T-B.3**: refuse `ANIMATION_PROVIDER=mock` in production: it is the default, and every user would get the same yellow square.
- **Follow-up of T-B.6**: the worker takes up to 75 seconds to stop, with no reserve left. A request may take 60, and the 5 tries of a late cancel about 15 more, without the time that fal needs to answer them. Measure it and give the worker more time. **Fargate allows at most 120 seconds.**
- **Follow-up of T-B.11**: write the backend tests that `e2e/acceptance/checked-elsewhere.md` marks as "No test": "Parallax" is refused when the user has no loops left (AB.16); the cookie of a real session is not in the log (AB.28); the addresses of the files of a deleted loop answer 404 (AB.31); later loops change neither the date nor the version of the stored consent, and a loop can be made after agreeing to a changed text (both AB.34).
- **Follow-up of T-B.11**: the tests look for the key of fal only in errors. Check that it is not in the log either (AB.28).
- No paid request: the mock, ffmpeg and the fake servers are enough.
- **Done when**: with production settings the API and the worker refuse to start with the mock provider; the measured time to stop is in the ticket, fits into the 120 seconds and is the number that T-B.10 uses; each of the gaps above has a test that fails without the behaviour. Then the lines "No test" in `checked-elsewhere.md` are out of date: change them through `write-acceptance`.
- **Follow-up of T-B.12**, after its merge, on a `test/*` branch through `write-acceptance` (the human merges): in `checked-elsewhere.md` replace the "No test" lines for AB.16, AB.28, AB.31 and AB.34, and the sentence about the key of fal, by the names of the new tests. They are in the [ticket](tickets/T-B.12.md#acceptance-criteria), criteria 6 to 9.

### T-B.9 Prompt helper (optional)
- A vision model suggests a short motion prompt from the photo (structured output). Compare the suggested prompts with the prompts of the preset styles on the spike photos, as text, without generating clips, and record the result.
- **Follow-up of T-B.8**: "Suggest a prompt" sends the photo to a company, too, so the consent must cover it before the first photo leaves (open point in `epic-b.md`). If the companies or what they do change, raise the version in `MOTION_CONSENT`.

### T-B.10 Deploy Motion
- The worker as its own ECS service, by hand with a runbook, from the image of T-15.5 (the queue needs no service of its own: pg-boss runs on the database of T-13.3). Its security group lets nobody in, and its task role from T-14.3 reaches only the bucket. Alarms on job failure rate and daily spend. All of it is a human gate; Terraform follows in T-16.1.
- (Moved to T-B.12) the follow-ups that need no account: refusing the mock provider, the time to stop, the missing backend tests.
- **Follow-up of T-B.4**: the grace period of the host (`stopTimeout` on ECS) must be longer than the time that the worker takes at most to stop (`STOP_TIMEOUT_MS` in `animation-worker.ts`). Set it to **120**, the most that Fargate allows: the limit in the code is 110 seconds, and the worst case took 99 ([measured in T-B.12](tickets/T-B.12.md#measured)). Otherwise a deploy can kill it while a paid request is on its way, and the id of that job is lost.
- **Follow-up of T-B.6**: set `ANIMATION_DAILY_BUDGET_USD`, `ANIMATION_FAL_ENABLED` and `ANIMATION_DAILY_LOOPS_PER_USER` in production, and write into the runbook how to stop Motion: a budget of 0 stops every new loop, `ANIMATION_FAL_ENABLED=false` only the paid styles. Both need a restart of the API.
- **Follow-up of T-B.8**: set `OPENAI_API_KEY` for the API and the worker, and `ANIMATION_ATTEMPTS_PER_10_MINUTES`. Add an alarm for loops whose check is `unreachable`: while OpenAI is down, or the key is wrong, no style of fal works. Empty the queue before the first update with real users: a loop from before T-B.8 would be checked by OpenAI although its user agreed to version 1.
- **Follow-up of T-B.11**: the first real safety check (`docs/runbooks/motion-safety.md`) did not cover a refused photo, a check that is down, the row in the database and the exact bill. Check them with the real services before real users; the human starts every paid loop.
- **Follow-up of T-B.12** (review round 1, a nit): a cancel gets 5 seconds (`CANCEL_TIMEOUT_MS` in `fal-animation.provider.ts`), which is an assumption. Measure how fast fal answers one, with a paid loop that the human starts. Then correct the comment there: a repeated cancel is accepted again or gets "already completed", and where the 5 seconds come from. A longer limit must still fit into the 120 seconds; a test checks that.
- **Follow-up of T-15.5**: run `node dist/animations/loop-check/main.js parallax` in the worker image on Fargate and choose 0.5 or 1 vCPU from its numbers. With 0.5 vCPU in the sandbox the clip took 55 to 119 of at most 240 seconds, and the GIF of a photo with much detail 31 of at most 60 (`MEDIA_TIMEOUT_MS`). While a loop is made, a stop of the worker makes it start again from the beginning.
- **Done when**: a "Slow zoom" loop made on the public URL plays in the feed and its GIF downloads; a deploy of the worker while a loop is being made loses nothing; the alarms were seen to fire once.
- **Delete**: the service, its alarms, logs and secrets, then the rest as in T-13.7.

**Epic B gate**: demo video of Motion, cost per clip, failure rate, and the ADRs. The human also decides two ideas from T-B.7 that no scenario asks for: a message outside the dialog when a loop is ready, and pausing the loops of the feed while a dialog lies on top of it.

---

## Epic F — Factory evolution · beyond course

Not in order: the human starts these at an epic gate, after the retro shows a need. The workflow itself changes only through these tickets or the "What to change in the skills or workflow" part of an epic report.

### T-F.2 Guard protection and agent identity
- **When**: at the Epic 7 gate, and at the latest before Epic 13 (AWS and production). Before T-F.1, so the driver script runs under the agent's own identity from the start.
- **Build** (follow-up of T-0.4): protect the guard code itself. This was meant to happen before HIGH, which has been on since 2026-12-20. `guards` runs from the PR's own copy of `scripts/ci/guards.mjs`, so a PR could weaken it. Add CODEOWNERS for the factory's own rules (`CLAUDE.md`, `.claude/**`, `scripts/ci/**`, `scripts/hooks/**`, `.github/**`), plus a ruleset rule that requires the owner's review for those paths.
- **The agent needs its own GitHub identity first**: its PRs are opened from the human's account today, and GitHub does not let an author approve their own PR, so the CODEOWNERS rule would block every such PR for good. Use a GitHub App (free on a personal account):
  - The human creates it, installs it on this repo only and keeps the private key outside the repo. Permissions: Contents and Pull requests (write), Checks and Actions (read). No Administration, so the agent cannot change the ruleset. Add Workflows (write) only if the agent has to push changes to `.github/workflows/`.
  - A script turns the key into an installation token for `git` and `gh`; the token lives for one hour, so long runs must renew it.
  - Run the agent without the human's GitHub login (a container or a separate macOS user). While it can use that login, it can approve its own PRs as the human.
  - A second (machine) account would also work, but its token lives longer and its permissions are coarser.
- **Claude access**: the human's Claude subscription is enough; `claude -p` and the Agent SDK draw from the plan's limits when signed in with it (checked 2026-12-22, check again when the ticket starts). Where no browser login is possible, use a token from `claude setup-token` in `CLAUDE_CODE_OAUTH_TOKEN`, stored as a secret. Keep `ANTHROPIC_API_KEY` out of that environment (`-p` prefers it and bills the API) and do not use `--bare` (it ignores the subscription). Calls that Loopsnap itself makes for its users need an API key.
- **Done when**: a PR opened by the App that touches a protected path cannot merge without the human's approval, an ordinary ticket PR by the App still merges by itself, and the agent's environment has no access to the human's GitHub login.

### T-F.5 Gaps left by T-F.2 (follow-up of T-F.2)
- **When**: the CI race first, as a small fix; the rest before T-F.1 or any parallel agents.
- **Build**:
  - (Done in part 1) CI race: `next typegen` (`web#check-types`) and `next build` write to `.next` at the same time, and `checks` failed once with ENOENT on `.next/types/routes.d.ts`. Make one wait for the other.
  - (Done in part 2) Follow-up of part 1 (review): `web#lint` reads `.next/types` too, because `users/[userId]/page.tsx` uses the generated `PageProps`. Without that folder, two `no-unsafe-assignment` errors appear, so lint can fail when it runs before `next typegen` or while `next build` cleans the folder. Not seen in CI so far. Type the prop by hand, so that lint needs no generated file.
  - (Done in parts 5 and 6) Files that run code but have no code owner: `package.json` scripts, `lefthook.yml` and the pnpm config run on the human's Mac after a pull; the ESLint, Vitest, Playwright and Turbo configs decide what `checks` checks. An owner for all of them would make most ticket PRs wait, so propose a `guards` rule that reports changes to them.
  - (Done in part 2) Follow-up of T-9.2: Turbo passes only four variables to `dev`, so without a root env file `pnpm dev` fails on a missing `BETTER_AUTH_SECRET` and `UI_URL`, although `CLAUDE.md` says to load the example values in the shell. Add every variable the backend reads to `passThroughEnv`.
  - (Done in part 7) Follow-up of T-9.2: tell agents in `CLAUDE.md → Commands` that `pnpm --filter <app> …` uses the last build of `@repo/trpc`; after a schema change, run the task through Turbo (`pnpm turbo run test --filter=<app>`).
  - (Done in part 4) Parallel worktrees: `docker-compose.yml` has a fixed project name, and local e2e runs reuse any server on ports 3000 and 4000, so two worktrees share data and servers without a warning.
  - (Done in part 4: one worker) Follow-up of T-10.3: Playwright uses several workers locally and one in CI. With three, A7.10 failed once, because posts of other tests pushed its post down the feed and its lazy picture never loaded. Use one worker locally too, or make the scenario independent of the feed's order (through `write-acceptance`).
  - (Done in part 7b) Follow-up of part 4: many acceptance scenarios open a browser context for a second user and never close it. With one worker they pile up, and two whole runs at the same time use up the 6 GB of the sandbox. Close them at the end of each test (a `test/*` PR, the human merges). Two whole runs at the same time now pass; three worktrees are not tried.
  - (Done in part 8) Follow-up of part 7b: a lint rule makes the acceptance specs import `test` from `helpers/test.ts`, so that a new spec does not bring the leak back unnoticed.
  - (Done in part 7) Follow-up of T-10.3: servers started by an agent outlive its session and hold ports 3000 and 4000 (T-10.1, T-10.3). Make the skills that start servers stop them at the end.
  - (Done in parts 5 and 6) The guard hook lets a command run when it cannot start (exit 127 if `node` is missing; only 2 blocks). Add `|| exit 2` to the hook command in `.claude/settings.json`, if the human agrees.
  - (Done in part 8) Not proven in part 7: that GitHub asks the owner for the paths added in parts 5 and 6. A draft PR does not show it (#118); #121, ready for review, does for `eslint.config.*`; the other patterns were not tried one by one.
  - (Done in part 8) Not proven in T-F.2, results of 2026-12-26:
    - The App can open a PR that changes `.github/workflows/`, after the human pushed the branch (#122). The human's one approval was enough to merge it.
    - `setup.sh` works on a brand-new sandbox without the App's key: exit code 0, all tests pass. Its identity step with a key is **not proven** there.
    - The ruleset's bypass list is empty, read with the human's login.
- **Done when**: `checks` no longer depends on which of the two tasks runs first, a PR that changes one of those files is visible as such, two worktrees can run the e2e tests at the same time, a hook that cannot start blocks the command, and each unproven point has a recorded result.

### T-F.6 Merge gate on `main` and no hidden flaky tests (follow-up of T-F.4)
- **When**: next, before any other new work (the human's decision, 2026-12-26).
- **Why**: #101 and #102 were merged on a red `main`, and on #112 a scenario failed in CI but the run was green, because the retry passed. See `docs/tickets/EPIC-12-report.md → Autonomy review`.
- **Build**:
  - A script merges a PR only when the last `CI` run on `main` has finished and is green. A PR that fixes a red `main` can still be merged, and the script says so. `ship-ticket` uses the script.
  - The guard hook refuses a direct `gh pr merge` and a merge through `gh api`, so that the script cannot be forgotten.
  - Playwright gets `failOnFlakyTests` in CI. The retry stays, because its trace helps to find the cause.
- **Learn**: a rule in text vs a rule in code; why a retry hides a problem.
- **Commercial bar**: unit tests for a green, a red, a running and a missing run on `main`, and for the hook rule.
- **Done when**: the script refuses on a red and on a running `main`, the hook blocks the direct ways to merge, and a test that passes only on the retry makes the CI run red. The PR changes owned paths, so the human merges it.

### T-F.7 Playwright specs for the scenarios of Epics 1–4 (follow-up of T-F.4)
- **When**: right after T-F.6.
- **Why**: the 59 approved scenarios of Epics 1–4 are only Markdown, so CI does not run them. This is the open half of "Done when" in T-4.3.
- **Build**: through `write-acceptance`, on a `test/` branch, `epic-<n>.spec.ts` with a `@T-x.y` tag for each test. A scenario that no browser test can check gets a written reason and names what checks it instead. What the scenarios expect does not change; if the app now behaves differently on purpose, ask the human.
- **Learn**: acceptance scenarios as a regression net for old features.
- **Done when**: each of the 59 scenarios has a test that passes in CI or a written reason, and the human has merged the PR.
- **Result** (2026-12-27, #126): 59 = 52 tests + 7 written reasons (`e2e/acceptance/checked-elsewhere.md`). This also closes the open half of T-4.3.
- **Follow-ups**:
  - `verify-change` reads `checked-elsewhere.md` and repeats A2.2 and A2.3 by hand when `docker-compose.yml` or the `dev` scripts change (`chore(factory)`, the human merges).
  - Optional: an acceptance test that names the four auth tables (A3.4), on a `test/` branch.

### T-F.1 Ticket driver script
- **When**: after the Epic 3–4 gate, once at least eight tickets have run through `run-ticket` and the epic reports show which steps are reliable.
- **Build**: `scripts/factory/run.mjs`: reads `Status:` from `docs/tickets/<id>.md`, runs each step as a separate headless process with a fresh context (`claude -p` or the Claude Agent SDK; the review step in its own process with a review-only prompt and read-only tools), checks that the step wrote its section and moved the status, retries a failed step at most twice, stops on `BLOCKED` and gated states, and writes tokens, cost and wall time per step to the ticket's Metrics.
- **Learn**: why the orchestrator should be code (a state machine) and the work inside each step an LLM; context isolation between steps; idempotent steps; budgets and stop conditions.
- **Done when**: one ticket runs from `todo` to `waiting-for-human-merge` through the script with no chat session, and re-running the script on a finished ticket does nothing.

### T-F.8 Hook timeout and type check of `scripts/` (follow-up of T-F.1)
- **When**: after the pilot of the driver.
- **Build**:
  - By the docs, a hook that runs into its time limit does not block the tool call. Set `"onFailure": "block"` for the guard hook, and prove it with a hook that hangs.
  - `scripts/` has JSDoc types that nothing checks. A run of `tsc --checkJs` by hand in T-F.1 found a real bug (a missing default) that no test saw. Add a `check-types` task and fix what it reports in the older scripts.
- **Learn**: fail open vs fail closed; types as a check of code paths that tests replace.
- **Done when**: a hanging hook blocks, and CI fails on a type error in `scripts/`. The PR changes owned paths, so the human merges it.
- **Follow-ups**:
  - `preflight.mjs` and `probe.mjs` compare the version of Claude Code with 2.1.295 and fail with a pointer to the runbook. Today only the docs name it, and an older version ignores `onFailure` without a message.
  - Replace the seven older `any` in `scripts/factory/claude.mjs`, `repo.mjs` and `steps.mjs` with types of the events and answers that they read.

### T-F.3 Factory dashboard
- **When**: with T-F.1 or right after it, so the per-step tokens, cost and time it records are on the page. Before that, the human writes down in the Epic reports which questions about the factory they actually ask; the dashboard answers those.
- **Build**: `scripts/factory/dashboard.mjs` reads `docs/progress.md`, `docs/agent-metrics.md`, the ticket files (`Status:`, Metrics) and the epic reports, and writes one static page `docs/factory/dashboard.html` (git-ignored, or published with the case study). No server and no database. Shows: tickets by status and epic; the current ticket and step; review rounds and findings by severity; CI runs to green; rescue vs learning interventions per epic (trend); lanes; tokens, cost and wall time per ticket and per step (from T-F.1 data). Command `pnpm factory:dashboard`.
- **Learn**: observability for an agent pipeline: which signals show the factory is getting better (fewer rescue interventions, fewer review rounds, first-pass CI) and which are vanity numbers; why the data lives in the repo next to the work.
- **Commercial bar**: the parser fails loudly on a malformed metrics row (names the file and line) instead of skipping it; unit tests on fixture files.
- **Done when**: the page builds from the real `docs/` of the repo with one command and its numbers match the tables by hand check for one epic.

### T-F.9 Dashboard: open review findings (follow-up of T-F.3)
- **When**: before the dashboard's numbers are used in an epic report or in T-P.2.
- **Build**:
  - `checkLog` in `scripts/factory/dashboard/read.mjs` reports a driver table without its `|---|` line, and a heading or header row that is nearly the driver's. Today the first attempt, or the whole table, silently drops out of the sums.
  - The trend bars take their maximum from the app's epics only, so that Epic F does not flatten them.
  - A malformed board row gives one problem, without "not on the board" for the correct files of that ticket.
  - The text for "no notices" says only what was checked: the epic sums, and which tickets are shipped.
  - `ship-ticket` runs `pnpm factory:dashboard` after it adds the metrics row, so that a malformed row is found in the same PR.
  - The number of CI runs is recorded instead of "see PR" (by the skill, or by the driver, which sees the runs).
- **Learn**: why a check that looks at the rows must also look at the frame of the table; a scale that hides the trend.
- **Done when**: each of the first four has a test that fails on the old code, and the next shipped ticket has a number in the CI column. The PR changes owned paths, so the human merges it.

### T-F.10 Driver: polish step, and merge-pr.mjs can be read (follow-up of T-F.1)
- **When**: before the second pilot (T-15.7). Decided by the human on 2026-12-28 after the pilot report (`docs/tickets/T-F.1.md → Pilot report`).
- **Build**:
  - A step `polish` between APPROVE and `ship` fixes the minor findings of the review. At most once per ticket, only when there are minor findings (nits alone do not start it), and only when the APPROVE came in review round 1: after round 2 the new review would be round 3, and one new finding there would block the ticket because of a small fix. A finding that needs a decision or a larger change stays a follow-up. Changed code is verified and reviewed again.
  - `merge-pr.mjs` and `slack.mjs` refuse to run inside a step of the driver (`LOOPSNAP_FACTORY_RUN` is set). The driver's deny rules block only running them, so a step can read them. `prove.mjs` covers running, with the rule and without it, and reading.
- **Learn**: a budget of rounds, and why an optional step must not use up the last one; a check inside the tool vs a rule about the command that starts it.
- **Done when**: tests show the step after round 1 and none after round 2, and new proof runs pass. The PR changes owned paths, so the human merges it.

### T-F.11 Driver: undo a polish also after a broken end (follow-up of T-F.10)
- **When**: when the human names it. Each case needs two faults at once and stops the run safely.
- **Build**: go back to the ticket's branch before the undo, when a polish left another one checked out. Remember in the state that an undo is due, so that it is also done after the driver died or GitHub did not answer.
- **Done when**: tests for both cases fail on the old code. The PR changes owned paths, so the human merges it.

### T-F.12 Scenario A2.3 as a script that a driver step can run (follow-up of T-B.3)
- **When**: before T-B.4, which adds a worker process to `pnpm dev`. Decided by the human on 2026-12-30: T-B.3 stopped as `BLOCKED`, because its verify step may not run `pnpm dev`.
- **Build**:
  - One script that runs scenario A2.3 in the foreground with a hard time limit. It refuses when port 3000 or 4000 is taken, starts `pnpm dev` with the example values and without any `ANIMATION_*` variable or `FAL_KEY`, waits until both apps are ready, checks `/login` and `/api/health`, sends Ctrl+C (SIGINT), and checks that no process and no listener is left.
  - It stops only processes that it started, also after a failure, a timeout or a signal. Anything left after SIGINT fails the scenario, even if the script then cleans it up.
  - Exit code 0 only when every point passed. Short output that can be used as evidence. A new process of `pnpm dev`, such as the worker of T-B.4, is one more entry in a list.
  - The driver's step prompt, `verify-change`, `docs/workflow.md` and `checked-elsewhere.md` (in its own `test/` PR) name the script. A bare `pnpm dev` stays forbidden in a step.
- **Learn**: process groups and what Ctrl+C really does; how to know which processes are yours; why a cleanup must not turn a failure into a pass.
- **Done when**: tests with small fake apps cover success, an app that never gets ready, an app that ignores SIGINT and a taken port; one real run passes in a chat, and one in a real driver step if that works without a full ticket. The PR changes owned paths, so the human merges it.

### T-F.13 CI: the scripts tests after the backend tests (follow-up of T-F.12)
- **When**: later, no ticket waits for it. The human pushes the branch, because the App cannot push changes to `.github/workflows/`.
- **Why**: `turbo run … test` in `ci.yml` runs both at the same time, and they fight for the CPU. The scripts tests take 51 to 54 seconds when the backend tests come from the Turbo cache, and 155 to 193 seconds next to them (CI logs of December 2026). Twice this made `main` red, each time with one test over its limit of 5 seconds. The limits are higher now, but the cause is still there.
- **Build**: run the tests of `@repo/scripts` and of `backend` one after the other in CI, with every test still in the required check `checks`. Compare the time of the whole job before and after.
- **Done when**: a CI run without cached tests is green, the scripts tests take about as long as with a cached backend, and the job is not much slower than before.

### T-F.4 Autonomy review
- **When**: at the Epic 9 gate, when more tickets have run on HIGH autonomy. Split from T-F.2, because the guard protection should not wait for the metrics.
- **Build**: from `docs/agent-metrics.md` (and the T-F.3 dashboard if it exists), count rescue interventions, review findings by severity and CI runs to green per epic, before and after the switch to HIGH (2026-12-20); propose keeping HIGH or going back to MEDIUM in the epic report with the numbers. The human decides.
- **Done when**: the epic report has the numbers and the proposal, and the human's decision is recorded in it.

---

## Epic P — Portfolio packaging · beyond course

### T-P.1 README and architecture
- README: what it is, live demo link, screenshots and a Motion GIF, one-command local start, architecture diagram (Mermaid), tech stack, testing and CI/CD overview.
- Keep the section "What we deliberately did not use" and take its rows from [`docs/technology-choices.md`](technology-choices.md). Check first that the table is still true.

### T-P.2 Agentic development case study
- `docs/case-study.md`: how the agents worked (skills, gates, ticket files, acceptance holdout, guards, independent review in a fresh context), real numbers from `docs/agent-metrics.md`, what humans still had to do (rescue vs learning interventions kept apart), what went wrong and how the process changed.
- Use [`docs/technology-choices.md`](technology-choices.md) for the tools we decided against, with the downsides.

### T-P.3 CV and LinkedIn material
- Draft 3–4 CV bullets and a LinkedIn project entry from real metrics. Short, plain wording. No claims the metrics do not support.
- Use [`docs/technology-choices.md`](technology-choices.md): name the well-known tools we decided against and why, and never list them as tools we used.
- Demo account with seeded data and a low Motion quota.

**Epic P gate**: the final report of the project (`docs/tickets/EPIC-P-report.md`), with a section about what we did not use and why, taken from [`docs/technology-choices.md`](technology-choices.md).
