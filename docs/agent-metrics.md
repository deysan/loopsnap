# Agent metrics

One row per shipped ticket, added by `ship-ticket`. These numbers back the README, the case study and the CV, so record them honestly.

Interventions come in two kinds (definitions in `docs/workflow.md → Metrics`): **rescue** (the factory could not continue without the human) and **learning** (the human chose to do it to learn, for example `· you build` code). Write the count and a short reason, for example `1 (wrong env name in plan)`. Manual console steps go in Notes.

| Ticket | Lane | Model | Second review | Started | Shipped | Review rounds | Findings B/M/m/n | CI runs to green | Rescue interventions | Learning interventions | Lines +/- | Notes |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| T-0.1 | full | claude-opus-5-5 | not needed | 2026-12-17 | 2026-12-17 (PR open) | 1 | 0/0/4/2 | n/a (no CI yet) | 0 | 0 | +3014 / -2 (mostly the factory docs) | Agent blocked from testing a live push to main (correct). Guard false positives on the text of shell commands mentioning env files, 3 times; used Write/Edit instead |
