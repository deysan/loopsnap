# Epic 0 report — Foundation and agent workflow

Repository: https://github.com/deysan/loopsnap (public). Name **Loopsnap** confirmed by the human in T-0.1.

## What shipped
| Ticket | PR | Summary |
|---|---|---|
| T-0.1 | [#1](https://github.com/deysan/loopsnap/pull/1) | Public repo, factory docs and skills, ruleset on `main` (PR required, linear history, no force push), lefthook + commitlint, Claude Code guard hook |
| T-0.2 | [#2](https://github.com/deysan/loopsnap/pull/2) | pnpm 12 workspaces + Turborepo; shared `@repo/typescript-config` and `@repo/eslint-config`; Next.js 16 app `web`; Prettier |
| T-0.3 | [#3](https://github.com/deysan/loopsnap/pull/3) | Tailwind CSS v4 + shadcn/ui (Base UI, Nova preset; ADR 0001), pinned `ui:add` script, `saveExact` |
| T-0.4 | [#4](https://github.com/deysan/loopsnap/pull/4) | CI: `checks` (format, lint, types, tests, build with Turbo cache), `guards` (holdout, merged migrations, env files, release-age policy), `pr-title`; all three are required checks; Dependabot for actions and npm |
| T-0.5 | [#8](https://github.com/deysan/loopsnap/pull/8) | Guard hook covers Read/Grep on env files and shell writes to holdout scenarios and merged migrations (small shell parser), fails closed, 168 unit tests; root scripts linted; Dependabot title fix and TypeScript 7 held back |

## Demo
- CI on `main` after the last merge: [run 50115533068](https://github.com/deysan/loopsnap/actions/runs/50115533068), success in 51 s.
- Red CI proven on purpose (T-0.4): PR #5 (`checks` red on a type error, `pr-title` red on a bad title), PR #6 (`guards` red on acceptance files mixed with app code). Both closed.
- `pnpm dev` serves the Next.js start page on port 3000 with shadcn/ui styles. No user-facing feature yet.
- Skills in use: `run-ticket`, `analyze-lesson` (skipped: every Epic 0 ticket is beyond course or setup), `plan-ticket`, `implement-ticket`, `verify-change`, `review-change` (`code-reviewer` subagent), `ship-ticket`. Not used yet: `write-acceptance`, `infra-change`.

## Deviations from the course
- Next.js 16 (`proxy.ts`, no `next lint`; ESLint CLI instead), pnpm 12 with settings in `pnpm-workspace.yaml` instead of `.npmrc`, Node 26 from `.nvmrc`.
- shadcn/ui on Base UI with the Nova preset instead of the course's Radix setup: [ADR 0001](../adr/0001-shadcn-base-library.md).
- CI, guards, Dependabot and the ruleset are beyond course.

## Quality
- Tests added: unit 168 (`@repo/scripts`: guard hook, shell parser, CI guards, prepare script); integration 0; e2e 0 (Epic 0 has no app behaviour).
- CI status on main: green.
- Open follow-ups:
  - T-2.2: CommonJS backend needs a Nest tsconfig preset without `verbatimModuleSyntax` (roadmap, follow-up of T-0.2).
  - T-15.5: Docker install must not run `scripts/prepare.mjs` or must copy it (follow-up of T-0.4).
  - Before HIGH autonomy: CODEOWNERS and a required owner review for `scripts/ci/**`, `scripts/hooks/**`, `.github/**` (follow-up of T-0.4).
  - Dependabot `pr-title` auto-fix is not proven live yet; the first Dependabot PR after #8 is the test.
  - Known gap in the guard hook's shell parser: `cd` inside a subshell, `popd` (CI `guards` still catches the result).
  - Left to the human from T-0.1: an optional live `git push origin HEAD:main` outside Claude to see GitHub reject it; the squash commit message setting (`PR_BODY` makes `git log` noisy).

## Cost
$0. GitHub (public repo, Actions) is free. No cloud or AI accounts yet; no recurring cost.

## Agent process
- Tickets (by lane): 5 (full 4, light 1, you build 0).
- Acceptance scenarios: none (Epic 0 has no user-facing behaviour).
- Review rounds total: 9 (1, 2, 1, 2, 3). Findings blocker / major / minor / nit: 0 / 5 / 27 / 11. Second reviews: none needed; skipped by the human's choice on T-0.4.
- Rescue interventions: 1 (T-0.4: the `gh` token had no `workflow` scope; GitHub answered HTTP 500 to opening a PR with workflow files; the human ran `gh auth refresh -s workflow`).
- Learning interventions: 0.
- Gate approvals (not interventions): name and roadmap (T-0.1), required checks on the ruleset (T-0.4), guard changes (T-0.5), the Dependabot title fix approach (T-0.5).

## Retro
| Rescue intervention or repeated finding | Root cause | Fix (guard, CI check, skill edit, roadmap change) | PR |
|---|---|---|---|
| `gh pr create` failed with HTTP 500 (T-0.4, rescue) | Token without `workflow` scope; GitHub hides the real reason | Skill edit: `ship-ticket` step 3 checks the scope when the branch touches `.github/workflows/**` and asks the human instead of retrying | this PR |
| Unseen generated files committed: `minimumReleaseAgeExclude` from pnpm, `AGENTS.md` from `next dev` (T-0.2) | `git add -A` | CI guard against `minimumReleaseAgeExclude` (T-0.4); skill edit: `implement-ticket` stages files by name | #4, this PR |
| Review majors that were regressions of the author's own fixes (T-0.5, round 2) | A regex heuristic for shell writes patched case by case | Replaced with a parser plus tests; the hook fails closed on its own errors | #8 |
| Guard blocks shell commands whose text mentions env files (T-0.1–T-0.4, 6 times) | The env rule matches command text on purpose (fail safe) | No change: the cost is one switch to Write/Edit, a false negative would leak secrets. Kept as a known trade-off (in the agent's memory) | — |
| `pr-title` red on Dependabot PRs | Dependabot capitalizes the subject because our trailers match its heuristic | `pr-title` job lowercases Dependabot titles before linting | #8 |

- Autonomy: keep **MEDIUM**. `CLAUDE.md` keeps it until the Epic 3–4 gate, and the guard code is not yet protected by CODEOWNERS. The numbers are good for this stage (1 rescue in 5 tickets, 0 blockers, CI green on the first run after T-0.4).

## Learning notes
- [T-0.1 repo bootstrap](../learning/T-0.1-repo-bootstrap.md)
- [T-0.2 monorepo](../learning/T-0.2-monorepo.md)
- [T-0.3 Tailwind and shadcn](../learning/T-0.3-tailwind-shadcn.md)
- [T-0.4 CI baseline](../learning/T-0.4-ci-baseline.md)
- [T-0.5 guard hook coverage](../learning/T-0.5-guard-hook-coverage.md)

## Decision needed
- Epic 1 needs its acceptance scenarios (`e2e/acceptance/epic-1.md`) merged before T-1.1 starts. They must be written by `write-acceptance` in a **separate session** from the one that implements Epic 1, then approved and merged by the human.
- Otherwise none: merge this PR and reply "continue".
