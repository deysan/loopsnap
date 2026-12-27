# 0010 — A script drives a ticket through headless Claude processes

- Status: accepted
- Date: 2026-12-27
- Ticket: T-F.1

## Context
`run-ticket` runs all steps of a ticket in one chat. The context fills up, the reviewer shares a session with the author, and whether a step is finished is the model's own opinion. The driver has to start each step in a fresh context, on the human's existing Claude login (budget $0), under the guards that already exist.

## Options: how to start a step
### A. `claude -p`
- Pros: the same login, settings, hook, deny rules and skills as a chat; no dependency; a process that can be limited and killed from outside.
- Cons: a text protocol (`stream-json`) that changes with the CLI; behaviour that has to be measured.
- Cost: the plan's usage limits.

### B. Claude Agent SDK
- Pros: typed messages, permission callbacks in code.
- Cons: a dependency that starts the same program; a second version to pin next to the CLI; the callbacks would be a second set of rules next to the hook.
- Cost: the same.

### C. Keep `run-ticket`, with subagents for the steps
- Pros: nothing to build.
- Cons: the orchestrator stays a model: it can skip a step, or believe that one is done.
- Cost: the same.

## Options: long commands (the full e2e run takes 8 to 9 minutes)
### D. In the background, with higher limits for waiting
- Cons: several limits end background work (10 minutes after the last turn for subagents, a time limit for each command), and the run still ends with exit code 0.

### E. In the foreground only, background work switched off
- Pros: nothing can be lost, because Claude waits for the command. A timeout is an error that Claude sees.
- Cons: Claude cannot do something else in the meantime; no `pnpm dev`, so the smoke test needs a temporary Playwright test.

## Decision
A and E. The driver also checks for lost background work after each step, in case E is not complete (a `&` in a command, a new kind of task).

## Consequences
- The orchestrator is ordinary code with tests: which step comes next, what counts as finished, when to stop.
- The rules exist once. `scripts/factory/prove.mjs` shows with real runs that they hold in headless mode; it has to be run again after an upgrade of Claude Code.
- The reviewer cannot run a command. It gets the diff, the commits and the verification results; the pilot compares its findings with earlier reviews.
- Minor findings after an APPROVE get one step of their own (`polish`, T-F.10, after the pilot), and the changed code is verified and reviewed again. Letting `ship` change code would have been shorter, but then code that nobody reviewed goes into the PR.
- The driver runs without permission prompts and decides its own limits, so `scripts/factory/` has a code owner. The hook still stops mistakes, not intentions.
- The driver relies on fields of the event stream. No result, no token numbers, no hook run or no JSON answer: the step does not count. One check would go blind without a word: lost background work is read from the `task_*` events, so if they get another name, only the search for leftover processes and the switched-off background work remain. That is a reason to run `prove.mjs` and the pilot checks after an upgrade.
- Revisit when `--bare` becomes the default of `-p` (announced in the docs; it skips hooks and the login), when a step needs a server in the background, or when tickets should run at the same time.
