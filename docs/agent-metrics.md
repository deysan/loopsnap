# Agent metrics

One row per shipped ticket, added by `ship-ticket`. These numbers back the README, the case study and the CV, so record them honestly.

Interventions come in two kinds (definitions in `docs/workflow.md → Metrics`): **rescue** (the factory could not continue without the human) and **learning** (the human chose to do it to learn, for example `· you build` code). Write the count and a short reason, for example `1 (wrong env name in plan)`. Manual console steps go in Notes.

| Ticket | Lane | Model | Second review | Started | Shipped | Review rounds | Findings B/M/m/n | CI runs to green | Rescue interventions | Learning interventions | Lines +/- | Notes |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| T-0.1 | full | claude-opus-5-5 | not needed | 2026-12-17 | 2026-12-17 (PR open) | 1 | 0/0/4/2 | n/a (no CI yet) | 0 | 0 | +3014 / -2 (mostly the factory docs) | Agent blocked from testing a live push to main (correct). Guard false positives on the text of shell commands mentioning env files, 3 times; used Write/Edit instead |
| T-0.2 | full | claude-opus-5-5 | not needed | 2026-12-17 | 2026-12-17 (PR open) | 2 | 0/1/4/0 | n/a (no CI yet) | 0 | 0 | +5038 / -353 (+779 / -42 without `pnpm-lock.yaml`) | Major found by review, not by the author: pnpm 12 wrote a `minimumReleaseAgeExclude` list itself, and the author committed it unseen (`git add -A`); `next dev` also generated an `AGENTS.md` that was swept into a commit. Retro: guard for exclusions (T-0.4), stage named files. Guard false positive on env-file text in a shell command once more; used Edit |
| T-0.3 | full | claude-opus-5-5 | not needed | 2026-12-17 | 2026-12-17 (PR open) | 1 | 0/0/2/1 | n/a (no CI yet) | 0 | 0 | +2507 / -35 (+848 / -9 without `pnpm-lock.yaml`) | A trial `shadcn init` outside the repo before planning exposed the new base/preset choice (ADR 0001: Base UI, Nova). Review caught that a pinned CLI does not freeze registry content and that `pnpm add` wrote `^` ranges, so `saveExact: true` was added. Guard false positive on env-file text in a shell command once more. A stray `next-server` from an earlier session held port 3000, so verification used 3100 |
