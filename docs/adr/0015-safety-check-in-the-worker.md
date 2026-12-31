# 0015 — The safety check of Motion runs in the worker

- Status: accepted
- Date: 2027-01-01
- Ticket: T-B.8

## Context
[ADR 0014](0014-motion-safety-check.md) decides what checks a photo and a prompt, and before what. It leaves open where the check runs. Three rules limit the choice:

- a transaction that holds a lock must not call another service ([ADR 0013](0013-motion-limits-in-postgresql.md));
- a request that the check refuses, or that finds the check down, still counts as an attempt, so it must stay stored;
- the attempt counts only after the reasons that come before the check, and the last of them sets the price of the loop aside.

## Options
### A. In the worker, before the loop is claimed
`animations.create` stores the loop and its job, as today. The worker checks a loop with a fal style while it is still `queued`. A refusal ends it as `failed`, with its price set back to 0.
- Pros: every attempt is a row in `animation`, so the limit is counted like the other limits, under the same lock. The open loop and the price are held during the check. When a process dies, the queue repeats the check, which is free. The user can cancel during it.
- Cons: the user reads the refusal a moment later, from `animations.get` and not from `create`, so a failed loop has to say why. The check uses a place in the queue.
- Cost: none.

### B. In the API, between two transactions
The first transaction stores the attempt, then the API asks for the check, then a second one checks all limits again and stores the loop.
- Pros: `create` itself answers with the refusal.
- Cons: a second table for attempts. Between the transactions another request can take the last loop or the budget, so a request that passed the check can still be refused for a reason that comes before it. The request of the browser waits for another company.
- Cost: none.

### C. In the API, with the loop stored first
As A, but the API runs the check and adds the job afterwards.
- Pros: one table, and `create` answers with the refusal.
- Cons: when the API stops between the two steps, a loop without a job stays open for ever and blocks its user. That needs a cleanup of its own, which the queue already is.
- Cost: none.

## Decision
A. The queue already knows how to repeat work after a crash, and the rows already hold every other limit.

An attempt is a row in `animation`. No counter and no second table.

## Consequences
- The acceptance scenarios allow it: "the check may refuse in the answer, or after it: then the loop fails" (AB.27).
- The store refuses to claim a loop whose check is not `allowed` or `not_needed`, so no code path can send an unchecked photo by mistake.
- A loop that the check stopped was never sent. It must not count as a failure of the model at fal.
- For a moment, the price of a loop that is then refused is part of the budget of the day.
- Look again when the check becomes slow, or when something other than Motion needs a check.
