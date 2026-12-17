# Stack decisions

The course is a guide, not a spec. This file says what we keep, update or replace compared with the course, as of **2026-12-14** (versions for T-0.2 re-checked 2026-12-17). It overrides the course and the roadmap where they disagree.

Rules:
- At the start of each epic, re-check the versions of the tools the epic touches (`npm view <pkg> version time.modified dist-tags`) and the official changelogs. Update this file in the same PR if something changed.
- Replacing a tool listed here, or picking one of several options, needs an ADR (`docs/adr/`).
- Prefer stable releases. Release candidates only with an ADR that says why.

| Area | Course | Now (2026-12) | Decision | Ticket |
|---|---|---|---|---|
| Package manager | pnpm 10, settings in `.npmrc` | pnpm 12 (Rust rewrite, same commands and lockfile as 11). Since 11, `.npmrc` is read only for registry and auth; `allowBuilds` replaces `onlyBuiltDependencies`; new package versions must be 1 day old by default. Never commit `minimumReleaseAgeExclude`: pin an older version or wait a day (pnpm wrote such a list by itself during T-0.2, see that ticket) | **Keep pnpm, use 12** (fall back to 11 if a tool breaks). Put `nodeLinker`, `injectWorkspacePackages` and similar settings in `pnpm-workspace.yaml`, and only if still needed | T-0.2 |
| Monorepo tasks | Turborepo 2.7 | Turborepo 2.11 | Keep (2.11.16), as a root devDependency, not a global install | T-0.2 |
| TypeScript | 5.9 | 7.0 (Go compiler, about 10x faster) has no compiler API until 7.1; the Nest CLI needs that API | **TypeScript 6** (6.0.3) for now: `typescript-eslint` 8.76 and `eslint-config-next` 16.5 also require `<6.1`. `@repo/typescript-config/base.json` sets `verbatimModuleSyntax`, which only works for ESM packages: if T-2.2 picks a CommonJS backend, its preset must turn it off. Optional: `tsgo` only as a fast type check for `apps/web`. Revisit when 7.1 ships | T-0.2 |
| Lint | `next lint`, ESLint 9 | `next lint` removed in Next.js 16; ESLint 10; Nest 12 defaults to oxlint for new projects | ESLint 10 (10.17.0) flat config through the ESLint CLI in every package, with `eslint-config-next`'s flat config for the web app. `eslint-plugin-react`, `-import` and `-jsx-a11y` still declare peer `eslint <=9`, so `pnpm install` warns; `eslint-config-next` 16.5 wraps them in a compatibility shim, and T-0.2 checked that their rules fire on ESLint 10. Fallback if one breaks: ESLint 9.39 (`maintenance` tag). oxlint or Biome only with an ADR | T-0.2 |
| Web framework | Next.js 16.1 | Next.js 16.5 | Keep (16.5.2, React 19.3.1). Next 16.5 writes an `AGENTS.md` during `next dev`; we turn that off (`agentRules: false`, `experimental.agentUpgrade: false`) because agent rules live in `CLAUDE.md` and upgrades go through this file. Use `proxy.ts`, not `middleware.ts`. Turbopack is the default for `dev` and `build`, so no `--turbopack` flag | T-0.2, T-4.2 |
| UI | React 19, Tailwind 4, shadcn/ui, React Hook Form, Zod 4 | All current and maintained | Keep | Epic 0–1 |
| Backend framework | NestJS 11 (CommonJS) | NestJS 12 (2026-08): ESM packages, Standard Schema validation (Zod directly in route decorators), Vitest, Rspack. CommonJS apps still work | **NestJS 12**. ADR in T-2.2: ESM app or CommonJS app | T-2.2 |
| tRPC | tRPC 11, classic `@trpc/react-query` | tRPC 11 is current; the newer `@trpc/tanstack-react-query` integration is the one recommended for new projects | Keep tRPC 11, use the TanStack React Query integration | T-6.6 |
| tRPC in NestJS | `nestjs-trpc-v2` (course errata: the original was broken) | The situation flipped: the original `nestjs-trpc` is maintained again (2.x, supports Nest 12, Rust CLI for type generation); `nestjs-trpc-v2` has had no release since 2026-01 and supports Nest ≤11 only | **`nestjs-trpc` 2.x**. ADR in T-6.2 with a fallback (tRPC mounted directly on the Nest HTTP adapter, or oRPC if we also want OpenAPI) because this is a small community adapter | T-6.2 |
| Shared contracts package | Compiled to CommonJS because "Nest supports only CommonJS" | No longer true with Nest 12 | Re-decide in T-9.2: compiled ESM, compiled CJS, or bundled by Rspack | T-9.2 |
| Auth | Better Auth 1.4, `@thallesp/nestjs-better-auth` 2.2 | Better Auth 1.7, adapter 2.8, both very active | Keep, latest versions | Epic 3 |
| ORM | Drizzle 0.45 (relational queries v1) | 0.45.x is still the stable line; 1.0 is in release candidates and removes relational queries v1 | Use **0.45 stable** now. Upgrade to 1.0 when it is stable (T-15.6) | T-2.3, T-15.6 |
| Database | PostgreSQL + `pg` | Current | Keep (Docker locally) | T-2.1 |
| Uploads | Multer through the API | Multer 2 is fine | Keep for the course; consider presigned direct-to-S3 uploads in T-16.4 | T-6.4, T-16.4 |
| IDs | `uuid` package | `crypto.randomUUID()` is built into Node | Use the built-in | T-6.4 |
| Unit tests | Jest (Nest default in the course) | Vitest is the default for new Nest 12 ESM projects | **Vitest everywhere** + Playwright for e2e | T-1.3, T-2.2 |
| API hosting | Elastic Beanstalk, manual console setup | Beanstalk is still supported. AWS App Runner is closed to new customers since 2026-04-30; AWS points container apps to ECS Express Mode | **Decide in T-13.0** (human gate): Beanstalk (course parity, cheapest) or ECS Express Mode / Fargate with Docker (needed later for the Motion worker with ffmpeg) | T-13.0 |
| CI/CD | CodePipeline + CodeBuild | GitHub Actions is more common in job ads and already runs our CI | GitHub Actions with OIDC to AWS. Watch the CodePipeline lessons for the concepts | T-13.2, T-16.2 |
| Web hosting, media | Vercel, S3 | Current | Keep | T-13.4, T-14.1 |
| Video for Motion | — | OpenAI Sora API shut down 2026-09-24 | See Epic B | T-B.1 |
