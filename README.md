# Loopsnap

An Instagram-style social app where photos can come alive: post photos and stories, like, comment, follow, save, and turn a photo into a short AI-animated loop.

Built with Next.js, NestJS, tRPC, Better Auth, Drizzle and PostgreSQL in a Turborepo monorepo, deployed on AWS and Vercel, and developed mostly by AI agents through a ticket workflow with automated verification and independent review.

## Quick start

Needs Node.js 26 (`nvm use` reads `.nvmrc`) and pnpm 12 (`npm install -g pnpm@12.29.0`; Node 25+ no longer ships Corepack).

```sh
pnpm install   # dependencies and git hooks
pnpm dev       # web app on http://localhost:3000
pnpm build && pnpm lint && pnpm check-types
```

> Work in progress. See `docs/roadmap.md` and `docs/progress.md`. This README is rewritten in ticket T-P.1.
