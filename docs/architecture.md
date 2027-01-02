# Architecture

Living document. Update it in the ticket that changes the architecture. No secrets here.

## System overview

```mermaid
flowchart LR
  U[Browser] --> W[Next.js web<br/>apps/web]
  W -- "/api/* rewrite" --> B[NestJS API<br/>apps/backend]
  B --> DB[(PostgreSQL)]
  B --> S[(Media storage<br/>local / S3)]
  DB -- "jobs (pg-boss)" --> K[Worker for Motion<br/>apps/backend, worker.ts]
  K --> DB
  K --> S
  K --> P[Video provider<br/>fal, ffmpeg or mock]
```

The API and the worker are two processes of the same package. They share only the database and the storage.
The API stores loops and their jobs, and never asks a provider. The worker makes them. The web app asks the API for the state of a loop and plays the finished files.

## Monorepo

pnpm workspaces (`apps/*`, `packages/*`) with Turborepo tasks `build`, `lint`, `check-types`, `test` and `dev` (`turbo.json`). In `apps/web`, `build` waits for `check-types` (`apps/web/turbo.json`), because both write to `.next`. Workspace packages use the `@repo/*` scope and depend on each other with `workspace:*`.

| Package | Purpose | Since |
|---|---|---|
| `apps/web` (`web`) | Next.js 16 App Router UI; code in `src/`, `@/*` maps to `src/*`. Styling: Tailwind v4 with the theme in `src/app/globals.css`; shadcn/ui components (Base UI) owned in `src/components/ui/`, `cn()` in `src/lib/utils.ts` (hand-written code imports it from `@/lib/utils`; generated `components/ui` files keep the CLI's `from 'cn'`). `src/proxy.ts` (Next.js proxy) sends signed-out visitors to `/login` before a page renders: it only checks that the Better Auth session cookie exists (optimistic, user experience only; the backend validates the session on every API call). For `/api/auth/*` it does another job: it adds the client IP and the secret ([below](#the-ip-of-the-user-t-139)). It skips the rest of `/api/*`, Next.js build assets and root metadata files; `/login` and `/signup` (`src/lib/auth/routes.ts`) stay open with or without a cookie. Auth forms: one submit path (`components/form/use-form-submit.ts`: validate, call the handler, show a rejection as the form-level error, call `onSuccess`), errors mapped by Better Auth code and status in `lib/auth/errors.ts` (invalid credentials, email taken, rate limit, otherwise a generic message; the server's text is never shown), `router.replace('/')` on success, forms disabled until hydration and while busy, `method="post"`. Sign-out (`components/auth/sign-out-button.tsx`, on `/` until Epic 5) completes only when the backend confirms, then `replace('/login')` and `refresh()`. The signed-in pages live in the `(app)` route group, whose layout holds `TrpcProvider` (tRPC client with `httpBatchLink` and a React Query cache that lives as long as the signed-in area; any 401 goes to `/login`; client errors are not retried) and `SessionKeepAlive`. `PostFeed` loads `posts.findAll` in the browser; `CreatePost` uploads the photo, calls `posts.create`, puts the returned post on top of the cached feed and refetches. The signed-in user is read on the server from `GET /api/me` and kept in the same cache in the browser (`useMe`), so `ChangeAvatar` updates the profile card and "Your story" at once and refetches the feed. Photo picking, preview and upload are shared in `components/photo` and `lib/photo`. Tests: Vitest + Testing Library; `next/navigation`'s router is mocked for every test in `src/test/setup.ts` (`src/test/router.ts`) | T-0.2, T-0.3, T-4.2, T-4.3, T-6.6, T-7.1 |
| `apps/backend` (`backend`) | NestJS 12 API, an ESM app ([ADR 0002](adr/0002-backend-module-system.md)); code in `src/`, one folder per feature module (`health/`, `database/`). `main.ts` only bootstraps; `app.setup.ts` holds the HTTP setup shared with tests (global prefix `/api`, shutdown hooks); `config/env.ts` validates the environment with Zod at startup and serves it through a global, typed `ConfigService`. `database/` is a global `DatabaseModule`: a `pg` pool (bounded connect timeout, `error` listener, closed on shutdown) and a Drizzle instance injected with `@Inject(DATABASE)` as type `Database`; `database/schema.ts` is the one list of tables, read by the app and by `drizzle-kit` (`drizzle.config.ts`, migrations in `drizzle/`). `GET /api/health` pings the database: 200 up, 503 down within 2 s, both with the version; `GET /api/live` never asks it ([below](#connection-to-the-database-and-health-t-138)). `auth/` mounts Better Auth on `/api/auth` (email and password, database sessions, `trustedOrigins` from `UI_URL`, which the adapter also turns into app-wide credentialed CORS for GET, POST, PUT and DELETE; the library's origin check is forced on in every environment, so a state-changing request to `/api/auth/*` from another origin gets 403; other routes rely on the `SameSite=Lax` cookie and CORS; tRPC adds its own origin check, below) and its global guard: every route needs a session unless marked `@AllowAnonymous()`; `session.deferSessionRefresh` makes every session read read-only (guard, tRPC, server renders): only `POST /api/auth/get-session`, sent by the web app's `SessionKeepAlive`, extends a session, and it sets the new cookie in the same answer; `GET /api/me` returns the signed-in user's id, name, email and picture address (`meSchema`); `user.image` holds the storage key of the user's own upload: Better Auth's database hooks (`auth/avatar.ts`) refuse any other value on every write of a user, and `avatarUrl` turns the key into an address for `/api/me` and the feed; `auth/auth.schema.ts` holds the `user`, `session`, `account` and `verification` tables. `database/columns.ts` holds the shared column builders (`primaryId()`: UUIDv7 from PostgreSQL 18, [ADR 0003](adr/0003-primary-keys-uuidv7.md); `createdAt()`, `updatedAt()`). `posts/posts.schema.ts` holds `post` (author FK with `on delete cascade`, `image` is a storage key, a check that a blank caption is `''`, ascending indexes `(created_at, id)` for the feed and `(user_id, created_at)` for profiles, read backwards for newest first) and both sides of the user–posts relation; feature schemas declare their own side of `relations(user, …)`, which Drizzle merges. `trpc/` serves tRPC on `/api/trpc` through `nestjs-trpc` ([ADR 0004](adr/0004-trpc-in-nestjs.md)): mounted on the raw Express app, so the global `AuthGuard` does not cover it (routers get auth from `TrpcAuthMiddleware` in `auth/`, set with `@UseMiddlewares`: 401 `UNAUTHORIZED` without a session, otherwise `user` and `session` on `ctx`; a test fails when a procedure outside the public list answers without a session); routers are `@Router()` providers in `<feature>/*.router.ts` (first: public `health.ping`); `AppContext` builds `ctx` (`req`, `res`) and refuses any non-GET tRPC request whose `Origin` is not `UI_URL` with 403 `FORBIDDEN` (CSRF: `SameSite=Lax` does not stop same-site subdomains, and tRPC's form-data and octet-stream mutations skip the CORS preflight; queries and subscriptions, both GET, must therefore stay side-effect free); unexpected errors reach the client as a generic 500 without stack and are logged with their stack (`TrpcErrorLogger`). Tests: Vitest `unit` (next to the code) and `integration` (`test/`, PostgreSQL in Testcontainers with the migrations applied; `test/support/auth.ts` signs up test users; `auth-flow.http.test.ts` covers sign-up, sign-in, session, sign-out and origins; `trpc.http.test.ts` uses a test-only router). `uploads/` serves `POST /api/upload/image` (T-6.4): one file in the multipart field `image`, kept in memory by Multer (5 MiB → 413, wrong field or a second file → 400), behind the global auth guard (401) and `TrustedOriginGuard` (`common/`, the same origin rule as tRPC: 403); `ImageProcessor` reads the format from the bytes with sharp (JPEG, PNG, WebP, GIF only; SVG refused), refuses more than 40 MP, turns the image upright, shrinks it to 2048 px and re-encodes it as WebP without metadata ([ADR 0006](adr/0006-image-upload-processing.md)); the key `<random uuid>.webp` is stored through the `StorageProvider` (`storage/`: interface + `STORAGE_PROVIDER` token; `LocalStorageProvider` writes to `UPLOAD_DIR`, S3 in T-14.1) and recorded with its uploader in the `upload` table; the answer is 201 `{ key, url }` (`uploadedImageSchema`). `posts.create`, `stories.create` and the profile picture accept only a key their user uploaded (`uploads/upload-ownership.ts`). `configureApp` serves `UPLOAD_DIR` at `/api/uploads/<key>` with Express static (before Nest's router, so public and without the auth guard; `nosniff`, immutable one-year cache, no dot files, unknown keys fall through to a JSON 404). Post image addresses come from `StorageProvider.publicUrl`. `worker.ts` is a second entry point, without HTTP (see Motion below) | T-2.2, T-2.3, T-3.1, T-3.2, T-6.1, T-6.2, T-6.4, T-6.6, T-7.1, T-7.2, T-10.1, T-B.4 |
| `packages/trpc` (`@repo/trpc`) | The tRPC contract: `src/server/server.ts` is generated from the backend's routers by `pnpm --filter backend trpc:generate` (never edited by hand, committed, excluded from ESLint and Prettier; `pnpm dev` regenerates it through the `trpc:watch` task; CI fails when it is stale); `src/index.ts` exports the types `AppRouter`, `RouterInputs`, `RouterOutputs`. Compiled to ESM in `dist` ([ADR 0008](adr/0008-shared-package-build.md)): Turbo builds it before the apps, the root entry exports types only, and in `pnpm dev` a schema edit rebuilds it and restarts the backend; `@trpc/server` and `zod` are peer dependencies. `@repo/trpc/proxy-headers` is no part of tRPC: the names of the two headers between the web app and the API, and the form of `PROXY_SECRET`, only for code on the server. Shared Zod schemas in `src/schemas` (`@repo/trpc/schemas`) | T-6.2, T-6.3, T-9.2 |
| `packages/typescript-config` (`@repo/typescript-config`) | tsconfig presets: `base.json` (strict, NodeNext), `nextjs.json`, `nestjs.json` (base + decorator options) | T-0.2, T-2.2 |
| `scripts` (`@repo/scripts`) | Repository tooling with Vitest tests: CI guards (`ci/guards.mjs`), the `prepare` script, the Claude Code guard hook (`hooks/guard.mjs`), the acceptance filter (`acceptance-grep.mjs`), the agent's sandbox, GitHub identity and merge gate (`agent/`) | T-0.4, T-4.3, T-F.2, T-F.6 |
| `e2e` (`@repo/e2e`) | Playwright 1.66.1 (Chromium) against the real web app, backend and database. `playwright.config.ts` starts the backend (ready when `/api/health` is 200), the worker of Motion (ready when it prints `Worker ready`) and the web app, and never reuses a running one. `MOTION` in `scripts/e2e-stack.mjs` holds the settings of Motion for every run: the mock provider, a time limit of 20 seconds, a budget out of reach and no real key. Projects: `e2e` (`tests/`: full auth journey, auth errors, focus, busy states, server failures simulated with `page.route`) and `acceptance` (`acceptance/**/*.spec.ts`, filtered by `scripts/acceptance-grep.mjs` to the tags of shipped tickets in `docs/progress.md`, plus the tickets in `ACCEPTANCE_TICKETS` during verify). `support/auth.ts`: fresh emails, form helpers that wait for hydration, sign-up through the backend | T-4.3 |
| `packages/eslint-config` (`@repo/eslint-config`) | Flat config factories: `base` (typed `typescript-eslint`, turbo env rule, Prettier), `next` (adds `eslint-config-next`) | T-0.2 |

## Key flows
<!-- Add sequence diagrams as features land: auth, create post, like (optimistic), stories, Motion job. -->

### Auth (Epics 3–4)

```mermaid
sequenceDiagram
  participant Browser
  participant Web as Next.js (proxy, rewrites)
  participant API as NestJS (Better Auth)
  participant DB as Postgres
  Browser->>Web: GET / without cookie
  Web-->>Browser: 307 to /login (proxy, cookie check only)
  Browser->>Web: POST /api/auth/sign-in/email
  Web->>API: rewrite, with the secret and the client IP (proxy)
  API->>DB: check password, insert session
  API-->>Browser: 200, Set-Cookie session token (HttpOnly)
  Browser->>Web: router.replace to /, cookie present
  Web-->>Browser: home page
  Browser->>Web: POST /api/auth/sign-out
  Web->>API: rewrite
  API->>DB: delete session
  API-->>Browser: 200, cookie cleared, replace to /login
```

**The age at sign-up** ([ADR 0014](adr/0014-motion-safety-check.md)): a sign-up must send `isAdult: true`. The form has a checkbox for it, and `hooks.before` of Better Auth (`auth/adult.ts`) refuses every other `POST /api/auth/sign-up/email` with 400 `ADULT_CONFIRMATION_REQUIRED`, before the body is validated or the database is asked. Both use `isAdultSchema`. It is not a `databaseHooks` rule like the name, because the library drops unknown fields before those run. The answer is not stored, and signing in does not ask.

A refused sign-in or sign-up comes back as `{ error: { status, code } }`; `lib/auth/errors.ts` turns the code into the message above the form.

### The IP of the user (T-13.9)

In production Better Auth allows 3 sign-in attempts in 10 seconds for one IP. Between the browser and the API are Vercel and CloudFront, and the address of CloudFront is public, so anybody can go past Vercel and invent an IP.

- **The web app** (`proxy.ts`, `lib/auth/client-ip.ts`) adds two headers to `/api/auth/*`: `x-loopsnap-proxy-secret` and `x-loopsnap-client-ip`. What the browser sent under these names is removed. The IP comes from `X-Forwarded-For`, and only when `VERCEL` is `1`: Vercel overwrites that header, `next start` does not. Uploads and tRPC do not pass the proxy, because of its limits for a body.
- **The API** (`auth/client-ip.ts`) lets the IP count only when the secret came exactly once and is right. Otherwise the request goes on without an IP, and all such requests share one limit. Both headers leave the request before anything can log them. Better Auth reads no other header for the IP, and stores it with the session.
- **When the web app has no secret or an old one**, all users share one limit and most cannot sign in. Then the log of the API has a warning from `ClientIp`, at most once a minute, with the number of requests and the reasons, and without values. Somebody who calls the API directly causes the same one.
- **In production the API does not start without `PROXY_SECRET`.** The worker, the migrations and the seed do, and must not get it.
- **In development** there is no secret, and Better Auth has no limit.
- **The limit is counted in memory**, for each API process alone. A second one needs `rateLimit.storage: 'database'`.

**Changing the secret**, in this order, or all users share one limit in between:

1. API: the new one as `PROXY_SECRET`, the old one as `PROXY_SECRET_PREVIOUS`. Deploy.
2. Web app: the new one as `PROXY_SECRET` on Vercel, only for Production. **Deploy again**, because a deployment keeps the values it was made with.
3. API: remove `PROXY_SECRET_PREVIOUS`. Deploy.

### Create a post (Epic 6)

```mermaid
sequenceDiagram
  participant Browser
  participant Web as Next.js (rewrites)
  participant API as NestJS
  participant DB as Postgres
  Browser->>Web: POST /api/upload/image (form data)
  Web->>API: rewrite
  API->>DB: record the key and its uploader
  API-->>Browser: 201 key, url
  Browser->>Web: POST /api/trpc/posts.create (key, caption)
  Web->>API: rewrite
  API->>DB: check the key's uploader, insert post
  API-->>Browser: post
  Browser->>Browser: post on top of the cached feed
  Browser->>Web: GET /api/trpc/posts.findAll (background refetch)
```

### Like a post (Epic 8)

`posts.likePost` is a toggle. The unique `(user_id, post_id)` constraint decides whether the like existed, so requests at the same moment never count one user twice. `posts.findAll` counts likes in SQL and tells each reader whether one is theirs.

In the browser the heart is computed when rendering: the posts as the server knows them, plus the likes still on their way (`useWithPendingToggles`). A pending like holds what the user wants, not "the other way round", so the posts can be read again at any moment. Clicks on one button are sent one after another, and when a toggle ends the wrong way round, it is sent once more. A success is written into every cached list of posts (`usePostLists`: the feed, each profile and the saved posts), a failure only shows a message, and the lists are read again after the last like or save in flight.

```mermaid
sequenceDiagram
  participant Browser
  participant API as NestJS
  participant DB as Postgres
  Browser->>Browser: show the posts plus the pending like
  Browser->>API: POST /api/trpc/posts.likePost (postId)
  API->>DB: insert like, on conflict do nothing
  opt the like was already there
    API->>DB: delete like
  end
  API-->>Browser: isLiked (404 when the post does not exist)
  opt the request failed
    Browser->>Browser: undo the click
  end
  Browser->>API: GET /api/trpc/posts.findAll (after the last like or save in flight)
```

### Comment on a post (Epic 9)

`comments.create`, `comments.findByPostId` and `comments.delete` live in `comments/`. An unknown post is recognised by the violated foreign key (`database/foreign-key-violation.ts`, shared with likes) and answers 404. Only the author can delete a comment: the delete matches the id and the user in one statement, and anything else answers 404. `posts.findAll` counts comments in SQL.

In the browser `PostComments` loads the comments of a post when its section is opened. A new or deleted comment shows after the server's answer, not before it: `use-comments.ts` changes the cached pages, writes the post's new count, which `create` and `delete` answer with, into every cached list of posts, and reads them again. The first page has the newest comments, shown oldest first; "View earlier comments" above the list loads the page before. While a like or a save is in flight it leaves the posts to `usePostToggle`. A new profile picture makes every cached comment list stale.

### Follows and profiles (Epic 11)

`users.follow`, `users.unfollow`, `users.getFollowers` and `users.getFollowing` live in `users/`. A row of `follow` means that `follower_id` follows `following_id`; the pair is the primary key, and a check refuses a follow of oneself. As with likes, the insert comes first and the key decides: a second follow answers 409, an unknown user 404. The lists hold public fields only, newest follow first.

`users.getUserProfile` adds the numbers of posts, followers and followed users. They are counted in SQL, one subquery each, never stored and never joined together (joins would multiply the rows). `isFollowing`, there and in the lists, is about the user who asks. `bio` and `website` are columns of `user` that Better Auth does not know.

In the browser `/users/<id>` is `UserProfile` (loads the profile; "not found" and a failed load are different states) with `ProfileHeader`. `useFollow` shows a follow after the server's answer and then reads the profiles again, because a follow changes the numbers of two users. Clicks while a change is on its way are ignored; the button is never disabled, so it keeps the focus. A 409, or a 404 on unfollow, means that another tab was faster and is not an error.

Users edit their own profile with `users.updateProfile`, which always changes the user of the session. The website must be an `http` or `https` address, because it becomes a link on a page that others open. The rule for a name (`userNameSchema`, 2–100 characters) is shared: Better Auth's `databaseHooks` apply it too, so sign-up and `update-user` are no way around it. The answer goes into the cached profile and `me`, and everything that shows names is read again.

Names and pictures lead to profiles through `UserLink`. In a dialog the link also closes it, because the profile may be the page behind it.

The numbers of followers and followed users open `FollowListDialog`, which loads its list when it opens. A follow from any place is written into the cached profile of the followed user and into every cached list; the other profiles are read again. After a success the lists are only marked stale and are read again at the next opening (a list that was still loading asks again at once), so an entry does not vanish under the user's hands.

The tabs below come from `ProfileTabs`. The posts are `posts.findAll` with a `userId`: the same query as the feed, under a cache key of their own below the feed's. A click opens a post in `PostDialog`, which shows it from that list, not from a copy, so likes and comments made there show in the grid too.

### The home page (Epic 12)

`posts.findAll` without a `userId`, and `stories.getStories`, show the users whom the reader follows and the reader. Both filter with one subquery, `followedAndSelf` (`users/followed-users.ts`). It is a `union all`, not an `or`, so that PostgreSQL can start from the authors instead of walking through everybody's rows. This is what the reader is shown, not what they may see: profiles, with their posts, stay open to every signed-in user.

`users.getSuggestedUsers` returns at most five users the reader does not follow, those with the most followers first. `SuggestionsCard` loads them in the side column; its entries use `useFollow`, as the profile and the lists do. After a follow or unfollow `useFollow` reads the feed, the stories and the suggestions again when the home page is open. Otherwise it drops them from the cache, so that the home page never opens with the old feed.

### Saved posts (T-12.2)

`posts.savePost` is a toggle on `saved_post`, built like `likePost`: insert first, and let the unique `(user_id, post_id)` decide. `posts.getSavedPosts` takes no user id, because saved posts are private: it answers for the user of the session. Every post says `isSaved` for its reader, by `exists`, so no list loads the saved posts to find out. The feed and the saved list select posts with the same query (`selectPosts`).

In the browser a save works as a like does (`usePostToggle`). The "Saved" tab is only on one's own profile. `SavedPosts` shows the posts of its cached list that have `isSaved`, so a post taken out in the open dialog loses its tile but stays in the dialog, and can be put back. The query is paused while the dialog is open, and reads the list again when it closes.

### Long lists (T-12.3)

The feed, a profile's posts, saved posts, comments, followers and followed users come in pages of 24, `{ items, nextCursor }`, by a cursor of time and id ([ADR 0009](adr/0009-cursor-pagination.md)). `stories.getStories` is not paged: it has at most 30 users, those with the newest stories, and always the reader.

In the browser the lists are infinite queries. `LoadMore` stands below a list and asks for the next page 600 px before its end comes into view. After a failure it waits for "Try again" and keeps the focus. Code that writes to a cached list goes through `lib/trpc/pages.ts`.

A change cancels a page that is on its way, because React Query would add that page to the list as it was before the change. `LoadMore` and the button of the comments then ask for it again by themselves.

### Connection to the database, and health (T-13.8)
- **All connections come from `createPool`** (`database/database.pool.ts`): the API, the worker, pg-boss, which has no connection of its own, the migrations (`database/migrate.ts`) and the seed.
- **`DATABASE_CA_FILE` switches TLS on**: the absolute path of the CA that signed the certificate of the database. Certificate and host name are checked, and there is no way back to plain text. In production the API, the worker, the migrations and the seed do not start without it.
- **Nothing outside of the code can weaken the check.** `pg` prefers TLS parameters in the address to the options in the code (`?sslmode=no-verify`), so such parameters are refused next to a CA file (`config/database-settings.ts`). `NODE_TLS_REJECT_UNAUTHORIZED=0` has no effect.
- **The CA of Amazon RDS in Frankfurt** is in `apps/backend/certs/` and in the images under `/app/certs/`. Its source, its checksum and how to update it: [T-13.8](tickets/T-13.8.md#the-ca-bundle). A test knows its three certificates and fails a year before one ends.
- **drizzle-kit** makes its own connection, so it refuses to run when `DATABASE_CA_FILE` is set. It is only for development.
- **`/api/live` or `/api/health`**: a load balancer replaces a task that fails its check, so it asks `/api/live`, which needs no database and is answered before the session check. A deploy and a person ask `/api/health`: a wrong CA shows only there, because the API connects with its first query.
- **The version** in `/api/health` is the build argument `APP_VERSION` of the image, and `unknown` without it.
- **All settings**, which are secrets and who sets them: [`apps/backend/SETTINGS.md`](../apps/backend/SETTINGS.md). A test compares it with the code.

### Stored files (T-6.4, T-14.1)

`StorageModule` picks the `StorageProvider` by `STORAGE_TYPE`, for the API, the worker and the seed: a folder (default) or a private S3 bucket. Both pass the same tests (`test/storage.int.test.ts`). The database keeps only keys, and with both the address is `/api/uploads/<key>`.

With S3 the API passes the files on ([ADR 0018](adr/0018-serving-stored-files.md)): `storage/serve-s3-files.ts` streams them, with parts for videos (`Range`), 304 and a cache time of a year. An unknown key is a 404, a failure of S3 a 502 that nobody caches. There is no setting for an access key; the SDK finds the role of the ECS task. Saving, reading and deleting end after 30 seconds, because `StoriesCleanup` deletes the file inside a transaction. Their errors (`S3OperationError`) have only the operation, the name and the status: the message of AWS can name the account, the role and the bucket, and the callers log it. The seed refuses S3.

Tests never reach a real bucket. The integration tests and `pnpm test:e2e` use the folder, whatever `STORAGE_TYPE` says. `E2E_STORAGE=s3` in the shell runs the end-to-end tests with S3, and `scripts/e2e-stack.mjs` stops unless `AWS_ENDPOINT_URL_S3` is a server on this machine.

### Demo data (T-12.1)

`pnpm db:seed` runs `apps/backend/src/seed/main.ts`: a Nest application context with the app's own config, database and storage. `demo-data.ts` makes the same users, follows, posts and stories at every run (a random generator with a fixed seed, fixed ids), `pictures.ts` draws their photos, and `seed.ts` inserts what is missing. It is compiled into `apps/backend/build`, not `dist`, which a running `pnpm dev` uses.

The passwords of the demo users are public, so `production-guard.ts` lets only a local database through: not with `NODE_ENV=production`, not with a host other than this machine (as the `pg` client resolves it), not when `UI_URL` or `BETTER_AUTH_URL` is a public address, and not when the server has the roles of a managed database, which would mean a tunnel. `seed()` runs these checks itself, so no caller can skip them. A tunnel to a provider that is not listed, or to a PostgreSQL of our own, is not noticed. **When production moves to another provider, add its role to `MANAGED_ROLES`.**

### Stories (Epic 10)

`stories.create` adds a photo for exactly 24 hours, by the app's clock. `stories.getStories` returns the stories of followed users that have not expired, one group per user: the user with the newest story first, the oldest story first inside a group.

`StoriesCleanup` runs every hour inside the backend (`@nestjs/schedule`). It deletes expired stories, and the photo and its `upload` row when no other story, no post, no profile picture and no open loop uses it ("open" is explained under Motion). **Whatever starts to use uploaded photos in a new place must be added to `isUsed` in `stories/stories.cleanup.ts`, and must call `requireOwnUpload` in the transaction that stores the use.** Both sides lock the `upload` row, so a photo cannot be deleted while a post or a story with it is being stored. The profile picture is the exception: the auth library writes it itself, outside that lock.

In the browser `StoriesBar` loads the groups. "Your story" comes from the signed-in user, not from the list, so it is there while the list loads and after it failed. `AddStory` uploads the photo and creates the story in one mutation, puts the returned story into the cached list and reads the list again. Its dialog and the one for the profile picture share their state (`components/photo/use-photo-dialog.ts`): one photo, empty at every opening, locked while sending.

The row has one `StoryViewer`, a dialog that `StoriesBar` opens at the entry the user clicked and that goes on along the row from there (T-12.4). At the opening `StoriesBar` hands over a copy of the row, users and stories, so a refetch neither moves the reader nor closes the viewer, also when it removes the user who was opened. The viewer plays the stories of all users as one list of slides, and takes the name, the picture and the progress bars from the user of the current slide. `useSlideshow` holds the current story and its time in one reducer, and its interval exists only while nothing pauses it: the "Pause" button (for everybody who cannot hold the photo, until "Play"), the primary mouse button or a finger held on the photo, or a photo that has not loaded yet. The hold starts on the photo and ends wherever the pointer is released, so the release is heard on the window. After the last story of the last user the hook reports the end once and the viewer closes. The focus goes back to the entry that opened it, or to the row when that entry is gone. "Your story" takes the name and picture from the signed-in user, because a new profile picture does not reach the cached groups.

```mermaid
sequenceDiagram
  participant Job as StoriesCleanup (hourly)
  participant DB as Postgres
  participant Files as Storage
  Job->>DB: photos of expired stories
  loop each photo, one transaction
    Job->>DB: lock its upload row
    Job->>DB: delete its expired stories
    opt nothing else uses the photo
      Job->>DB: delete the upload row
      Job->>Files: delete the file
    end
    Job->>DB: commit, or roll back and try again next hour
  end
```

### Motion (Epic B)

The data (T-B.2): the tables `animation` and `motion_consent` in `animations/animations.schema.ts`, the columns `media_type` and `animation_id` of `post`, and the contracts in `@repo/trpc/schemas`. T-B.3 added the providers that make the clips, T-B.4 the queue and the worker (both below), T-B.6 the API with its limits (next section), T-B.8 the safety check, the reports and taking the consent back.

```mermaid
stateDiagram-v2
  [*] --> queued: created, highest price reserved
  queued --> processing: handed to the provider (started_at)
  queued --> canceled
  queued --> failed: gave up, or the safety check said no (reserved price back to 0)
  processing --> queued: surely not taken, try later
  processing --> succeeded: files stored (finished_at)
  processing --> failed
  processing --> canceled
  state "succeeded, waits" as succeeded
  state "succeeded, closed" as closed
  succeeded --> closed: shared, discarded or expired (closed_at, closed_reason)
```

- **Open** means `queued`, `processing`, or `succeeded` and not closed. A user has at most one open loop. `isOpenAnimation` is the one place with this condition: the partial unique index, `AnimationsService` and `StoriesCleanup` use it.
- **Times**: `created_at` decides which day a loop and its price count for. A canceled loop counts for the user only when it has a `started_at`. The 24 hours to share a loop start at `finished_at`.
- **Costs**: a loop costs `coalesce(billed_cost_usd, reserved_cost_usd)`. An empty bill means unknown, not free. The reserved price goes back to 0 only when it is certain that nothing was sent to the provider.
- **Files**: the keys are set together when the loop is ready, and can be emptied after it was discarded or expired. The row stays, because limits and budget are counted from it.
- **Posts**: an animated post has the type `animation` and a loop of its own. `post.image` is still the uploaded photo; the still picture of the loop is `animation.poster_key`.
- **Consent**: one row per user and version of the text. When the companies in `MOTION_CONSENT` change, its version must change, too: then everybody is asked again. Taking the consent back deletes all rows of the user, of every version.
- **The safety check**: `check_result` is null (not checked yet, or older than T-B.8), `allowed`, `refused`, `unreachable` or `not_needed` (free styles). `check_categories` has the names of what was flagged, never the text.
- **Reports**: `post_report` has one row per user and post, with the first reason. Nobody reads them in the app; the [runbook](runbooks/motion-safety.md) has the queries.

The database checks refuse states that contradict each other. They cannot see everything, so the code follows these rules, too:

- **The worker** writes `processing` and `started_at` in one update, before it sends the request.
- **Creating a loop** goes through `AnimationsService.request`, which has all limits. `create(tx, …)` alone only stores the loop and its job.
- **Canceling** only changes the row: `canceled`, `finished_at`, and the reserved price back to 0 when the loop was still in the queue. The worker sees that at its next look and tells the provider.
- **The files**: `LoopFiles` stores the MP4, the GIF and the still picture that `LoopMedia` makes from the clip (see "From the clip to the files").
- **Sharing** (`animations/share-loop.ts`, called by `PostsService.create`) is one transaction: `requireOwnUpload` for the photo of the loop, so that `StoriesCleanup` cannot delete it meanwhile, close the loop as `shared`, only if it belongs to the user, waits and is younger than 24 hours, then insert the post. The database does not check that the post and the loop have the same user.
- **Times come from the app's clock**, not from the default in SQL, so that tests can move it over midnight and the 24 hours.
- **Never log the message, the stack or the detail of a failed query on `animation`**: the user's prompt is private. Drizzle puts the parameters of the query into the message, which the stack repeats, and PostgreSQL puts the whole row into the detail of a check error. The error code and the name of the constraint are safe: `describeError` (`database/describe-error.ts`) gives only those and the place in the code. `TrpcErrorLogger`, the two cleanups and the worker log errors only through it.

#### The API and the limits

`animations.*` (`animations/animations.router.ts`) has `create`, `get`, `list`, `cancel`, `discard`, `consent`, `withdrawConsent` and `limits`, always for the user of the session. A loop of somebody else answers 404, like one that does not exist. The page polls `get` until a final status (see "The UI" below); there is no push. `posts.create` takes `{ animationId, caption }` instead of a photo and shares the loop. Every post says `animation`: the addresses of the video, the GIF and the still picture, or null. The queries of posts never load a prompt.

`create` refuses with the first of these reasons that is true. The order is fixed by `e2e/acceptance/epic-b.md`; a refused request stores nothing.

| Reason | Code | Styles |
|---|---|---|
| no session | 401 | all |
| wrong input, or not the user's own photo | 400 | all |
| the budget is 0: all of Motion is off | 412 | all |
| `ANIMATION_FAL_ENABLED=false` | 412 | fal |
| no consent to the current version | 428 | fal |
| the user has an open loop | 409 | all |
| no loops left today | 429 | all |
| too many attempts: 10 in the last 10 minutes | 429 | all |
| the budget of the day is used up | 429 | fal |

```mermaid
sequenceDiagram
  participant API as animations.create
  participant DB as PostgreSQL
  API->>DB: lock the row of the user
  API->>DB: own photo, consent, open loop, loops of today, attempts
  opt style of fal
    API->>DB: lock of the budget, for the whole app
    API->>DB: spent today + highest price ≤ budget?
  end
  API->>DB: loop with its reserved price, and its job
  API->>DB: commit, both locks end
```

- **The limits are counted from the rows** of the UTC day ([ADR 0013](adr/0013-motion-limits-in-postgresql.md)), in `animations/motion-limits.ts`. The locks are always taken in this order: user, photo, budget. The free styles never wait for the budget.
- **An attempt is a row in `animation`** ([ADR 0015](adr/0015-safety-check-in-the-worker.md)), whatever became of it: canceled, failed and stopped by the safety check count, too. A request that `create` refuses stores no row, so it is no attempt and does not make the wait longer. `tryAgainAt` of `limits` says when the next one is allowed.
- **`isFalPreset`** decides which styles need the switch, the consent, the safety check and the budget, also with the mock.
- **`withdrawConsent`** takes the lock of the user first, so no request from before can start a loop after its answer. Loops that exist go on.
- **Why a loop failed**: the stored code stays private. `toAnimation` turns it into `failure`, a short list that the page has a text for; what it does not know is `other`.
- **`posts.reportPost`** takes somebody else's loop and one of `REPORT_REASONS`. A second report changes nothing and says so. The post stays visible, and its author is not told.
- **`limits`** is for showing only, without any amount of money. `create` checks everything again.
- **After 24 hours** (`animations/loop-lifetime.ts`) a loop that nobody shared is shown as `expired` at once and stops nobody. `AnimationsCleanup` runs every hour, closes such loops, and deletes the files of expired and discarded ones: the files first, then the keys, so that a failure is tried again. The row, its price and the uploaded photo stay.
- **`test:fail-once`** of the mock depends on the user, whom a provider does not know. So `create` stores the model `test_fail` for the first request, and the mock fails every job with it.

#### The safety check

Before a photo and a prompt go to fal, OpenAI's moderation API looks at them ([ADR 0014](adr/0014-motion-safety-check.md), with its gaps). It runs in the worker, while the loop is still `queued` ([ADR 0015](adr/0015-safety-check-in-the-worker.md)). The free styles are not checked: their photo stays with us.

```mermaid
flowchart TD
  Q[queued] --> D{already checked, or a free style?}
  D -- yes --> C["claim, then submit"]
  D -- no --> O[ask the check]
  O -- allowed --> S[store it] --> C
  O -- refused --> R["failed: prompt_refused, photo_refused<br/>or photo_and_prompt_refused, price 0"]
  O -- no valid answer --> U["failed: check_unavailable, price 0"]
  O -- the worker stops --> A[the queue runs it again]
```

- **Only a valid answer can mean "allowed".** A wrong key, a strange body or a timeout is `unreachable`. There is one more try after a network error, a timeout, 429 or 5xx. The queue does not repeat it after that: "Try again" is a new attempt of the user.
- **Who is to blame**: one request with the photo and the prompt decides between allowed and refused. Its `category_applied_input_types` says which inputs the score of a category applies to, not which one was flagged: for violence that is both, also with a harmless photo. So when a flagged category applies to the photo, too, the prompt and the photo are each checked alone, at the same time, with one try of 5 seconds. That only chooses the message. Without two clear answers it blames both, and the refusal stays, also when the worker stops. A request that failed leaves a warning in the log, with the part and the short code only.
- **`claim` takes only loops with `allowed` or `not_needed`**, so no path in the code can send an unchecked photo.
- **One switch**: `ANIMATION_PROVIDER` chooses the provider and the check together, so a paid provider never runs with the fake check. `real` needs `OPENAI_API_KEY`, too.
- **What leaves the app**: the prompt and a smaller JPEG of the photo without metadata. What stays out of errors and logs is the same as for the providers, below.
- **The fake check** refuses `test:refuse` and a photo that is all #ff00ff, and is down for `test:check-down`.
- **A loop that the check stopped** does not count as a failure of the fal model, because it was never there.
- The key, the first real check and what to do when OpenAI is down: [runbook](runbooks/motion-safety.md).

#### Who makes the clips

`animations/providers/` has one interface, `AnimationProvider`, with `submit`, `getStatus`, `fetchResult` and `cancel`, and three adapters. All pass the same tests (`testing/animation-provider.contract.ts`).

```mermaid
flowchart LR
  W[Worker] --> C["AnimationProviders<br/>choose(preset), get(name)"]
  C -- ANIMATION_PROVIDER=mock --> M[mock<br/>one small clip, at once]
  C -- "real: Slow zoom, Parallax" --> F[ffmpeg<br/>on this machine, free]
  C -- "real: the other styles" --> A[fal<br/>model of ANIMATION_FAL_MODEL]
  A --> O[Omni Flash 1.2]
  A --> H[H3 Max Turbo]
```

- **`mock` is the default**, so nothing leaves the machine and nothing costs money without having been asked for. `real` needs `FAL_KEY`. In production the API and the worker refuse to start with the mock, because every user would get the same clip: so a production API needs `FAL_KEY` and `OPENAI_API_KEY` even while Motion is switched off (T-B.12).
- **A loop keeps its provider and model.** `choose` is for a new loop; its answer goes into the row, with the highest price. `get(name)` is for a stored one. So a changed setting does not touch loops that have started.
- **"Completed" is not success.** It means that the provider has stopped working. Only `fetchResult` proves that there is a clip.

Every failure is an `AnimationProviderError`. Its `kind` says what the caller may do:

| `kind` | From | What to do |
|---|---|---|
| `refused` | `submit` | Nothing was taken, the reserved price goes back to 0. Send again only when `retryable` is true (fal: too many requests) |
| `unknown` | `submit` | **Never send again**: the answer was lost, and the job may run and be billed. Keep the reserved price |
| `unavailable` | the others | Ask again, that is free. The caller's own time limit ends it |
| `failed` | `fetchResult` | There will be no clip. `billedCostUsd` is its bill, or null when that is unknown |

- **ffmpeg jobs live in the memory of the process.** After a restart they are `failed` with the reason `job_lost`. They cost nothing, so they may be started again (`canRestart`). Status, result and cancel must go through the process that submitted the job: any other one answers `job_lost` or `canceled` while ffmpeg goes on. A canceled job leaves no process and no folder. The mock survives a restart, because a job is described by its id, but only the process that canceled a mock job knows about the cancel.
- **What stays out of errors and logs**: the key, the prompt, the photo and the text of an answer, because an answer can quote the prompt. `reason` is always a short code. ffmpeg gets only `PATH` from our environment.
- **The key goes only to `queue.fal.run`**, and in the live check also to `api.fal.ai` for the price list. Files come from `*.fal.media`, without the key and without following redirects.
- **The live check** (`animations/live-check/`) sends real requests under a limit of $0.50 over all runs. Only a person starts it: [runbook](runbooks/motion-live-check.md).

#### From the clip to the files

`animations/media/loop-media.ts` turns the clip of a provider into three files, with ffmpeg in a folder of its own. **So the worker needs ffmpeg for every loop, also with `mock`.**

```mermaid
flowchart TD
  C[clip of the provider] --> L{makesLoops?}
  L -- "yes: ffmpeg" --> E
  L -- "no: fal, mock" --> S["cut to the shape of the photo, 24 fps"]
  S --> M{too short or a hard cut?}
  M -- yes --> X[refused]
  M -- no --> B[blend the last half second into the first]
  B --> E["MP4 under 2 MB: H.264, no sound, no metadata"]
  E --> G["GIF under 8 MB: 12 fps, own palette, mark AI"]
  E --> P["still picture: the first frame"]
```

- **`makesLoops`** of a provider says that its clips close and have the shape of the photo. Such a clip is only encoded again.
- **The filling**: Omni makes only 9:16 and 16:9, so `providers/fill-frame.ts` puts other photos into the middle of such a frame. `LoopMedia` cuts every clip in the middle to the shape of the photo, so it need not know whether the photo was filled.
- **Too big**: the MP4 is encoded again with more loss, then at half the size. The GIF gets 360 and then 240 pixels wide.
- **A refused clip** (`ClipRefusedError`: `hard_cut`, `too_short`, `too_large`) ends the loop as `failed` with that reason. The bill, or the reserved price, stays in the global budget, and nothing is sent again.
- **Any other error**, for example a full disk, is not the clip's fault: the queue repeats the run, which fetches the same clip again for free.
- **No ffmpeg, no request**: the worker starts `ffmpeg -version` before it claims a loop. If that fails, nothing is sent and nothing is paid, and the queue tries again until the loop ends as `gave_up`.
- **One clip at a time** in each worker, because encoding takes all cores.
- **The limits for a hard cut** (`media/measure-loop.ts`) were set on 33 clips, of which one has a cut. What is unproven stands in [ADR 0011](adr/0011-motion-video-provider.md).

#### The queue and the worker

[ADR 0012](adr/0012-job-queue.md) has the choice of pg-boss. The queue only wakes the worker up; **the row in `animation` decides what may happen**, because a queue can hand out a job twice, and a request to fal costs money.

```mermaid
sequenceDiagram
  participant Q as pg-boss
  participant W as Worker
  participant DB as animation
  participant P as Provider
  Q->>W: job (only the id of the loop)
  W->>DB: safety check done? else ask, store the result
  W->>DB: queued → processing, started_at
  Note over W,DB: crash before this: may still be sent
  W->>P: submit
  Note over W,P: crash here: nobody knows, never sent again
  P-->>W: job id
  W->>DB: provider_job_id
  Note over W,DB: crash after this: go on with the id
  loop until a result or the time limit
    W->>DB: canceled meanwhile?
    W->>P: getStatus, fetchResult
  end
  W->>DB: succeeded, files, bill
```

- **Parts** (`apps/backend/src/animations/`): `queue/animation-queue.ts` adds jobs, in the transaction that stores the loop and only on its connection. `worker/animation-worker.ts` takes them out and gives them to `worker/loop-runner.ts`, which has all the rules and knows nothing about pg-boss. `worker/loop-store.ts` has every change of a row, each with a condition on the old status.
- **Queues**: `animation` (fal and mock, 5 at once in each worker), `animation-ffmpeg` (one at a time, because it takes all cores) and `animation-dead` (retries ran out: the loop fails as `gave_up`, so that it does not block its user).
- **A dead worker** is noticed by its missing heartbeat, 30 to 60 seconds later. After a short pause its job goes to another one.
- **The time limit** (`ANIMATION_TIME_LIMIT_SECONDS`, 5 minutes) counts from `started_at`, so a restart does not extend it. The last question comes at the limit, or at once when a worker finds the loop after it, and gets 15 seconds for its answer: the clip may have become ready while no worker ran, and it is paid for. A request that is just being sent is not cut off, because its answer has the id of a paid job; the fal adapter ends it after a minute.
- **What the reserved price does**: it goes back to 0 only when nothing was sent, or fal refused the request. After a lost answer, the time limit or a cancel it stays, unless a bill is known. A cancel does not hide a refusal: when a loop is canceled, or failed by another worker, while its request is on its way, its price stays reserved until the answer comes, and goes back to 0 if fal refuses. The loop still counts for its user's day.
- **A failure without a bill**: the worker asks for the bill for 30 seconds, then the loop fails with an unknown bill, because its user can make no other one meanwhile. The live check asks until its own limit of 15 minutes.
- **What a loop without a clip leaves behind** is cleaned up when it ends, and again by each later run for it: its job is canceled at the provider, and its files are deleted by the id of the loop, because its row has no keys. When fal does not answer, the run fails and the queue repeats it. When no later run may come for the job, the same run tries 5 times, over at most 40 seconds (5 for each answer, 15 for the pauses): the loop ended while its request was on its way (then another worker may have completed the job of the queue), the user was deleted, or the job id could not be stored. The files of a loop that succeeded are never deleted here.
- **Warnings for the human**, in the log of the worker: 3 of the last 5 finished loops of a fal model failed, or a bill is over its reserved price. When their query fails, that is only logged. Alarms come in T-B.10.
- **Nothing private in the queue**: a job holds only an id, and the worker gives pg-boss only a short code when a job fails, because pg-boss stores an error with all its properties.
- **The tables of pg-boss** are in the schema `pgboss`, made by our migration `0011_job_queue`. After an update of pg-boss, `test/job-queue.int.test.ts` says whether they changed. Then: `pnpm --filter backend exec drizzle-kit generate --custom --name=<name>`, and put in the SQL of `getMigrationPlans('pgboss', <old version>)` without `BEGIN;`, `COMMIT;` and the word `CONCURRENTLY`.
- **Starting it**: `pnpm dev` runs it next to the API (`apps/backend/dev.mjs`). Alone, after a build: `pnpm --filter backend start:worker`. On SIGTERM it takes no more jobs, waits up to 110 seconds for a request on its way (`STOP_TIMEOUT_MS`: a request may take 60, and canceling its job when the loop has ended meanwhile 40), and leaves its loops to the next worker.

#### The UI (T-B.7, T-B.8)

The "Create new post" dialog (`components/posts/create-post-dialog.tsx`) has four views. `useCreatePost` holds the state and decides which one is on screen; `useLoop` (`components/motion/`) holds the requests and the cache.

```mermaid
stateDiagram-v2
  [*] --> photo
  photo --> motion: Animate
  motion --> photo: Use photo without motion
  motion --> making: Create loop
  making --> motion: canceled, failed or refused
  making --> preview: ready
  preview --> motion: discarded
  preview --> [*]: shared
  preview --> photo: no longer kept
  making --> photo: New photo
  preview --> photo: New photo
  photo --> making: Show loop
  making --> photo: Show other photo
  preview --> photo: Show other photo
```

- **Two drafts, and nothing is copied between them.** A loop stays with the draft it was made from; "New photo" goes to the other one. When a loop ends without a post, its draft is on screen again with everything the user typed. Each draft has its own step. When the user is at the other draft at that moment, a message there leads back (`endedElsewhere`). Otherwise "Show other photo" leads to the draft that is not on screen, as long as it holds something. A loop from another tab takes an empty draft, or asks before it replaces one.
- **The view follows from the loop**, not from events: a loop that is being made or waits is shown, otherwise the step that the user chose.
- **The open loop is found when the dialog opens** (`animations.list`), never when the page loads. The answer switches the view at most once in each opening, and only when nothing has been entered.
- **Lost answers**: without an answer to `create`, the page reads the list, and tries again for about ten seconds. It sends `create` again only after it could read the list and found no new loop of this photo there, also no failed one: the safety check can end a loop within a second, and then the server would count the same request as another attempt. For a photo that was stored before, it reads the newest loop before the first `create`, so that an old loop is not taken for the new one. After a failed share it reads the loop: `closedReason: 'shared'` means that the post exists.
- **Old answers**: every change stops the requests on their way before it writes the cache, and of two answers about one loop the one further on counts (`laterOf`).
- **What the user is told** comes from `animations.limits` through `lib/motion/messages.ts`, also after a refusal. The list of fal styles there only decides when to ask for the consent first; the server decides whether it is needed (428).
- **After a failure** the text and the button follow from `failure`. When the same request can work later, the button is "Try again". After a refusal it is "Create loop", disabled until the style or the prompt has changed, because the same request would be refused again.
- **A loop closed from outside** (expired, or discarded or shared in another tab) is handled in one place, whether the page learns it at the next opening or while the loop is on screen: the photo with a message, or an empty draft when it was shared.
- **"Motion" in "Edit profile"** (`components/motion/consent-settings.tsx`) shows who gets the photos and takes the consent back. It stands outside the form of the profile.
- **"Report"** (`components/motion/report-loop.tsx`) is in `LoopDetails`, so the feed and the dialog of a post both have it, only on loops of others. Its dialog closes after success, and the thanks stand beside the post: what lies behind an open dialog is hidden from a screen reader.
- **`LoopPlayer`** plays a loop while at least half of it is in view, or while it fills half of the height of the window, without `autoPlay`, because that ignores "reduce motion". Its button follows the events of the video, so it is right when a browser refuses to start it.
- **"Download GIF"** loads the file with `fetch`, so that an error page is never saved. Files on another domain will need CORS (T-14.1).

## CI (GitHub Actions)

| Workflow / job | Runs on | What it does |
|---|---|---|
| `ci.yml` → `code` | PRs, pushes to `main` | Composite `.github/actions/setup` (Node from `.nvmrc`, pnpm from `packageManager` with a store cache, `pnpm install --frozen-lockfile`), `pnpm format:check`, the compose database from `.env.example` with `db:migrate` run twice and a `db:generate` drift check on `apps/backend/drizzle`, a `trpc:generate` drift check on `packages/trpc/src/server`, then one `turbo run lint check-types test build` (backend integration tests start their own PostgreSQL container) with `.turbo/cache` kept in `actions/cache` |
| `ci.yml` → `e2e` (1/2 and 2/2) | PRs, pushes to `main`, next to `code` | Two halves of the Playwright tests (`playwright test --shard=N/2`), each on its own runner: the same setup, a migrated compose database, a build of `backend` and `web` (reads the Turbo cache of `code`, writes none), Chromium cached by Playwright version, ffmpeg 7.1.1 from the image of the integration tests (`scripts/ci/install-ffmpeg.mjs`, which also checks the encoders and filters of our recipes), then the tests against the built apps and the worker. Report and traces are uploaded on failure, one artifact per half; a test that passes only on the retry fails the run |
| `ci.yml` → `images` | PRs, pushes to `main`, next to `code` | On an arm64 runner: builds the images of the API and the worker, then `scripts/images/check.mjs` and `scan.mjs` ([Container images](#container-images)). Installs no packages |
| `ci.yml` → `checks` | PRs, pushes to `main`, after `code`, `e2e` and `images` | Fails unless `code`, both halves of `e2e` and `images` ended with "success". It runs even when they failed, were cancelled or skipped, because GitHub counts a skipped required check as passed. Only a documentation-only PR (`scripts/ci/docs-only.mjs`) skips all of them |
| `ci.yml` → `guards` | PRs | `node scripts/ci/guards.mjs` (Node built-ins only, no install): acceptance holdout, merged migrations, env files, `minimumReleaseAgeExclude`, paths that differ from another one only by letter case. Also a warning that blocks nothing (`runs-code`) for changed `package.json` scripts or `packageManager`, `turbo.json` and the pnpm config |
| `pr-title.yml` → `pr-title` | PR opened, edited, synchronized | commitlint on the PR title |

`checks`, `guards` and `pr-title` are the required checks in the `main` ruleset, which also requires the owner's approval for the paths in `.github/CODEOWNERS` (the factory's own rules, the acceptance scenarios, and the scripts and configs that run code but rarely change). That `main` itself is green before a merge is not in the ruleset: `scripts/agent/merge-pr.mjs` checks it (`docs/workflow.md → The merge gate`). Actions are pinned to commit SHAs; Dependabot (`.github/dependabot.yml`) updates npm packages, actions and the images in the `Dockerfile` and `docker-compose.yml` weekly with a 3-day cooldown. Workflows get read-only `contents` permission.

## Container images

One `Dockerfile`, decisions in [ADR 0017](adr/0017-container-images.md). `api` and `worker` are the images for AWS; `web` exists only for `pnpm stack:up`.

```mermaid
flowchart LR
  B[build<br/>pnpm, TypeScript] --> D[backend<br/>pnpm deploy, without build tools]
  D --> R[runtime<br/>Node.js, user node, no npm]
  R --> A[api]
  R --> W[worker]
  F[static ffmpeg 7.1] --> W
  B --> N[web<br/>only on our own machine]
```

- **Migrations** run from the API image as a program of their own, `node dist/database/migrate.js`, before the API starts. It keeps the same list as `db:migrate`.
- **`scripts/images/check.mjs`** starts the finished images with a read-only file system, and makes a real "Slow zoom" and "Parallax" with 0.5 vCPU and 1 GB (`node dist/animations/loop-check/main.js <style>` in the worker image).
- **`scripts/images/scan.mjs`** fails for known holes of HIGH and CRITICAL that have a fix. It sees neither ffmpeg nor Node.js itself, because both are programs without a package. Dependabot proposes updates of the base image, and so of Node.js.
- **CI runs both** in the job `images`, on GitHub's arm64 runner. The required check `checks` needs it.
- **The profile `stack`** of `docker-compose.yml` belongs to `scripts/images/stack.mjs`, which always names the project `loopsnap-stack`.

## Where the agent works

```mermaid
flowchart LR
  subgraph Mac[The human's Mac]
    H[Human<br/>own GitHub login]
    subgraph SB[Docker Sandbox, no host folders]
      A[Claude Code] --> K[App key → one-hour token]
      A --> D[own Docker, own ports]
    end
  end
  K -- "branches, PRs, merges" --> G[GitHub repo]
  H -- "approves protected paths,<br/>pushes workflow changes" --> G
```

The agent acts on GitHub as the App `loopsnap-agent`, never as the human ([ADR 0007](adr/0007-agent-github-identity.md), [runbook](runbooks/agent-identity.md)).

## Environments
| Env | Web | API | DB | Media |
|---|---|---|---|---|
| local | localhost:3000 | localhost:4000 | Docker Postgres | `./uploads` |
| end-to-end tests in an extra git worktree | own port, 21000–21999 | web port + 1000 | own Docker Postgres, web port + 2000 | `./uploads` of the worktree |
| `pnpm stack:up`, all in containers | localhost:3000 | only inside Docker | own Docker Postgres, on a free port that Docker chooses | a Docker volume |

`scripts/e2e-stack.mjs` computes the row of the worktree from the path of the worktree. Only `pnpm test:e2e` uses these values; `pnpm dev` and `docker compose` in an extra worktree still use the ports and the database of the main checkout.

## Decisions
See `docs/adr/`.
