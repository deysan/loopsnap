# Agent metrics

One row per shipped ticket.

| Ticket | Lane | Model | Second review | Started | Shipped | Review rounds | Findings B/M/m/n | CI runs to green | Rescue interventions | Learning interventions | Lines +/- | Notes |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| T-1.1 | full | model-a | not needed | 2026-01-05 | 2026-01-05 (PR open) | 2 | 0/1/3/2 | 1 | 1 (no token) | 0 | +10 / -2 | Matcher `(?!api\|static)` was wrong |
| T-1.2 | light | model-a | not needed | 2026-01-06 | 2026-01-06 | 1 | 0/0/1/0 | see PR #12 | 0 | 0 | +5 / -1 | |
| T-2.1 | you build | model-a | ran (0 findings) | 2026-01-07 | 2026-01-08 | 3 (2 + 1) | 1/0/2/4 | 2 | 0 | 2 (the human wrote the module) | +40 / -3 | |
| T-F.1 | full, in parts | model-b | not needed | 2026-01-09 | 2026-01-10 | 2 | 0/2/0/1 | n/a (no CI yet) | 1 (wrong plan) | 0 | +90 / -0 | |
