---
name: plan-ticket
description: Turn a roadmap ticket and its course findings into a spec, design, task list, test plan and acceptance criteria in the ticket file; write an ADR when there is a real technical choice. Use as step 2 of a ticket or when asked to "plan", "spec" or "design" a ticket.
---

# Plan a ticket

Goal: a plan another engineer (or a fresh agent session) could implement without asking questions.

## Inputs

- Roadmap entry and `## Course findings` in `docs/tickets/<id>.md`.
- `docs/architecture.md`, existing ADRs in `docs/adr/`, and the current code (read the modules you will touch).

## Write `## Plan` in the ticket file

1. **Goal**: one or two sentences in product terms.
2. **Scope / Out of scope**: bullet lists. Push anything large and optional to a follow-up ticket suggestion.
3. **Design**:
   - Data: tables, columns, constraints, indexes, migration name.
   - API: tRPC procedures or HTTP routes with input and output schemas (names in `@repo/trpc/schemas`) and error codes.
   - UI: routes, components, states (loading, empty, error, success).
   - Config: new env variables (also for `.env.example` and env validation).
   - A Mermaid sequence diagram if more than two parts talk to each other.
4. **Tasks**: an ordered checklist of small steps, each one commit-sized. Put tests next to the step they cover, not at the end.
5. **Test plan**: unit, integration and e2e cases, with the main edge cases (unauthenticated, not found, duplicate, invalid input, large file). For every change to the client cache (React Query), also in the light form, plan a test with a slow answer (hold it while the user does the next thing, such as opening a list or clicking again) and one with a lost answer (the server stores the change, but the client gets an error). For every list that a change only marks as stale, write down what else can clear that mark before the list is read again (a second change, loading another page), and plan a test for each case.
6. **Acceptance criteria**: numbered, testable statements. Include the roadmap's "Done when" items and every "Commercial bar" item. Then walk the epic's acceptance scenarios (`e2e/acceptance/epic-<n>.md`) that this ticket makes pass: map every "Then" line to an acceptance criterion or a test, by scenario id, and carry its details (position on the page, exact wording, focus, redirect target) into the criterion. A detail the current code already has from an earlier ticket still gets checked. Read the scenario's test in `epic-<n>.spec.ts` too, with every helper it calls (for example `expectImagesLoaded`, a text regex, a box comparison): the helpers hold exact checks the Markdown leaves implicit (every picture must be a loaded `<img>`, the number format a regex accepts), and a design that misses them fails verification. Read the spec; never edit it. List any "Then" line left to a later ticket, with that ticket's id.
7. **Risks**: what could break, and how to roll back.
8. **Deviations from course**: differences in behaviour, tools, architecture or data model, and why. Code style and structure differences are not listed.

## Light form (`· light` tickets)

Write only: Goal, Tasks (at most 6), Test plan (one line per test), Acceptance criteria and Deviations from course. If the ticket turns out to need a data, API or config design, it is not light: say so in one line, remove the mark from the roadmap and write the full plan.

## You-build tickets (`· you build`)

Write the full plan, and mark in Tasks which parts the human writes (the core concept of the ticket) and which the agent prepares (tests first, scaffolding, wiring). Keep the human's parts small and clearly bounded: one service, one router, one middleware, one hook.

## ADR

Write `docs/adr/NNNN-<slug>.md` (template `docs/templates/adr.md`) when the choice is hard to undo or touches several modules. List at least two real options with trade-offs, cost where relevant, and the decision. Link it from the plan.

## Rules

- Keep the course's features and behaviour. Design the code our way (`CLAUDE.md → Our code, not the author's`): follow patterns already in this repo first, good practice second, the reference code last.
- Keep tickets small. If the plan has more than about 12 tasks, propose a split in the ticket file and continue with the first part.
- Open product questions: answer them yourself when the roadmap, ADRs or common sense of a social app decide it, and write down the assumption. Ask the human only for real product choices.
- Set `Status: planned` when done.
