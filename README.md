# Loopsnap

An Instagram-style social app where photos can come alive: post photos and stories, like, comment, follow, save, and turn a photo into a short AI-animated loop.

Built with Next.js, NestJS, tRPC, Better Auth, Drizzle and PostgreSQL in a Turborepo monorepo, deployed on AWS and Vercel, and developed mostly by AI agents through a ticket workflow with automated verification and independent review.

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

### Good to know

`curl http://localhost:4000/api/health` answers `{"status":"ok"}`. The backend checks its settings at startup and refuses to start, naming the variable, if `DATABASE_URL` is missing or invalid.

`docker compose down` stops the database and keeps its data; `docker compose down -v` wipes it back to an empty database. If another PostgreSQL already uses port 5432, set `POSTGRES_PORT` in `.env` (and the port in `DATABASE_URL`).

`pnpm test:e2e` runs the browser tests against the database above, which must be migrated. In an extra git worktree the same command starts its own servers and database, so several worktrees can run it at the same time; `pnpm test:e2e:clean` then removes that database.

> Work in progress. See `docs/roadmap.md` and `docs/progress.md`. This README is rewritten in ticket T-P.1.
