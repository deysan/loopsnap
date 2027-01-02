# Loopsnap

An Instagram-style social app: post photos and stories, like, comment, follow and save.

**In progress:** Motion, which turns a photo into a short AI-animated loop. The data model, the adapters for the video providers, the job queue, the worker process, the pipeline that makes the MP4, the GIF and the still picture, the API with its daily limits and the UI exist: choose a style in the "Create new post" dialog, wait for the loop, then share it or download it as a GIF. Reports, the safety check and the deployment are still to come. The worker needs [ffmpeg](https://ffmpeg.org/) 7.1 in `PATH` for every loop, also with the free `mock` provider.

**Not deployed yet:** the app runs locally. AWS for the API and Vercel for the web app are planned.

Built with Next.js, NestJS, tRPC, Better Auth, Drizzle and PostgreSQL in a Turborepo monorepo, and developed mostly by AI agents through a ticket workflow with automated verification and independent review.

## What we deliberately did not use

- **Redis and BullMQ**: the queue for Motion is pg-boss on the PostgreSQL we already have. No extra service to pay for, secure and monitor, and a loop and its job are saved in one transaction ([ADR 0012](docs/adr/0012-job-queue.md)).
- **Radix**: our shadcn/ui components use Base UI, shadcn's current default, which new components and docs target first.
- **Jest**: we use Vitest, the default of NestJS 12 for new ESM projects.
- **fal.ai's client library**: it repeats requests by itself, and every request for a clip costs money, so our adapter uses plain `fetch` and sends each one once.

The downsides, what would change our mind, and more tools: [docs/technology-choices.md](docs/technology-choices.md).

## Quick start

Needs Node.js 26 (`nvm use` reads `.nvmrc`) and pnpm 12 (`npm install -g pnpm@12.29.0`; Node 25+ no longer ships Corepack).

The local database runs in Docker, so you also need Docker with Compose v2 (Docker Desktop or Docker Engine). No local PostgreSQL install is needed.

```sh
cp .env.example .env           # dev-only defaults; works as is
docker compose up -d --wait    # PostgreSQL 18 on localhost:5432, waits until healthy
pnpm install                   # dependencies and git hooks
pnpm dev                       # web on http://localhost:3000, API on http://localhost:4000/api
pnpm build && pnpm lint && pnpm check-types
```

### Demo data

```sh
pnpm --filter backend db:migrate   # once, and after every new migration
pnpm db:seed                       # ten users with follows, posts, likes, comments and stories
```

Then sign in as `maya@demo.example.com` with the password `loopsnap-demo`; the command prints the other users. The data is the same in every database, and your own users stay as they are. Running it again adds only what is missing, such as the stories, which expire after a day. The passwords are public, so the command refuses to run with production settings, against a database on another host, and against the managed databases it recognises behind a tunnel (Amazon RDS, Google Cloud SQL, Azure, Neon, Supabase). It cannot recognise every tunnel: never run it while one to a real database is open.

### Everything in Docker

```sh
pnpm stack:up      # builds the images and starts web, API, worker and database; then http://localhost:3000
pnpm stack:down    # removes the containers and their data
```

This needs Docker, Node.js and pnpm, but no ffmpeg, no `pnpm install` and no env file. It has a database of its own, on a free port that Docker chooses, so your development data stays as it is and its port does not matter. Loops come from the free mock provider. Stop `pnpm dev` first, because both use port 3000. The first build takes some minutes and several GB of Docker's disk. To check the finished images, also with two real loops: `node scripts/images/check.mjs` (arm64 only) and `node scripts/images/scan.mjs`.

### Good to know

`curl http://localhost:4000/api/health` answers `{"status":"ok",…}` when the database answers, too; `/api/live` only says that the backend runs. The backend checks its settings at startup and refuses to start, naming the variable, if `DATABASE_URL` is missing or invalid. All settings are listed in [`apps/backend/SETTINGS.md`](apps/backend/SETTINGS.md).

`docker compose down` stops the database and keeps its data; `docker compose down -v` wipes it back to an empty database. If another PostgreSQL already uses port 5432, set `POSTGRES_PORT` in `.env` (and the port in `DATABASE_URL`).

`pnpm test` needs Docker, and `openssl` in `PATH` for the tests of TLS (macOS and Linux have it; on Windows, Git brings one).

`pnpm test:e2e` runs the browser tests against the database above, which must be migrated. It starts its own servers with the free mock provider, so stop `pnpm dev` first. In an extra git worktree the same command starts its own servers and database, so several worktrees can run it at the same time; `pnpm test:e2e:clean` then removes that database.

> Work in progress. See `docs/roadmap.md` and `docs/progress.md`. This README is rewritten in ticket T-P.1.
