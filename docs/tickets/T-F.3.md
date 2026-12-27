# T-F.3 — Factory dashboard

Status: todo
Lane: full
Branch: chore/T-F.3-factory-dashboard
PR: —
Learning note: docs/learning/T-F.3-factory-dashboard.md

## Roadmap entry
- **When**: with T-F.1 or right after it, so the per-step tokens, cost and time it records are on the page. Before that, the human writes down in the Epic reports which questions about the factory they actually ask; the dashboard answers those.
- **Build**: `scripts/factory/dashboard.mjs` reads `docs/progress.md`, `docs/agent-metrics.md`, the ticket files (`Status:`, Metrics) and the epic reports, and writes one static page `docs/factory/dashboard.html` (git-ignored, or published with the case study). No server and no database. Shows: tickets by status and epic; the current ticket and step; review rounds and findings by severity; CI runs to green; rescue vs learning interventions per epic (trend); lanes; tokens, cost and wall time per ticket and per step (from T-F.1 data). Command `pnpm factory:dashboard`.
- **Learn**: observability for an agent pipeline: which signals show the factory is getting better (fewer rescue interventions, fewer review rounds, first-pass CI) and which are vanity numbers; why the data lives in the repo next to the work.
- **Commercial bar**: the parser fails loudly on a malformed metrics row (names the file and line) instead of skipping it; unit tests on fixture files.
- **Done when**: the page builds from the real `docs/` of the repo with one command and its numbers match the tables by hand check for one epic.

## Course findings
<!-- analyze-lesson -->

## Plan
<!-- plan-ticket: Goal · Scope / Out of scope · Design · Tasks · Test plan · Acceptance criteria · Risks · Deviations from course -->

## For the human
<!-- only for `· you build` tickets: the parts the human writes, their files and tests, and pointers -->

## Verification (round 1)
<!-- verify-change: commands and results · acceptance criteria table · screenshots · verdict -->

## Review (round 1)
<!-- review-change: findings table · verdict -->

## Metrics
- Model:
- Second review (`/security-review` or `/code-review`, high-risk tickets only):
- Started / shipped:
- Review rounds:
- Findings (blocker / major / minor / nit):
- Acceptance scenarios run (passed / total):
- CI runs until green:
- Rescue interventions (count, reasons):
- Learning interventions (count, what):
