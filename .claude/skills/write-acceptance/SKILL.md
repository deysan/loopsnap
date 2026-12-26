---
name: write-acceptance
description: Write an epic's acceptance scenarios (end-to-end user stories) from the course and the roadmap, before any code of the epic exists, on a test/ branch for the human to approve. Use at the start of every epic with user-facing behaviour (epics 1–12 and B), when asked to "write acceptance" or "write scenarios" for an epic, or to turn approved Markdown scenarios into Playwright specs.
---

# Write acceptance scenarios

Acceptance scenarios are the factory's holdout set. They say what "done" means for an epic in the user's terms, and they are written before the code, from the course, not from our implementation. The agent that implements the epic must not change them: an agent that can edit its own exam learns to pass it, not to build the feature.

## When

- At the start of each epic with user-facing behaviour: epics 1–12 and B. `run-ticket` checks for the epic's file before the first ticket of the epic.
- Infra epics (13, 14, 16) and Epic 15 do not need it; their checks are smoke tests and runbooks.

## Who

Run this in a session that will not implement the epic (a new session, or a different agent). Do not read our application code for this step: read only the course, the roadmap and the earlier scenarios. The human approves the result.

## Inputs

- The epic in `docs/roadmap.md`: every ticket's Build and Done when.
- The course lessons of those tickets (course root in `CLAUDE.md`): what the user can see and do, the error messages and edge cases the author shows.
- Earlier files in `e2e/acceptance/`, to keep the style and avoid duplicates.

## Steps

1. `git switch main && git pull`, then `git switch -c test/epic-<n>-acceptance`. The guard hook allows edits to `e2e/acceptance/**` only on `test/*` branches.
2. Write `e2e/acceptance/epic-<n>.md`, one section per scenario:
   - `### <id> <title>` with ids like `A1.3` (epic 1, scenario 3);
   - `Tickets:` the ticket ids after which the scenario must pass;
   - `Given / When / Then` lines in user terms: what the user does in the browser and what they see. No component names, selectors, tables or API calls.
   - Cover the happy path, the main error paths (wrong input, unauthenticated, someone else's data) and the "Done when" items of the roadmap.
3. Write `e2e/acceptance/epic-<n>.spec.ts`, one `test()` per scenario named with its id. Use only role- and text-based locators (`getByRole`, `getByLabel`, `getByText`), so the spec does not depend on our markup. Playwright matches a name as part of the text, so give short button names `exact: true`: "Comment" also finds "View 1 comment". Where the scenario allows several wordings, use an anchored regex instead. Then compare the new names with the locators of the earlier specs: if a new name would also match an older locator, make the older one exact in the same PR and say so there. An axe scan of a dialog first waits until its opening animation is over: visible and focused is not enough, because half-faded colours fail the contrast check now and then. Wait for the animations themselves, not for a fixed time, and never leave a rule out of the scan. Tag each test with the ticket after which it must pass, in the title: `A1.3 invalid email shows a field error @T-1.3`. Nothing is skipped in the file: CI runs only the tags of shipped tickets (`scripts/acceptance-grep.mjs` reads them from `docs/progress.md`), and `verify-change` adds the current ticket's tag.
   - Import `test` from `./helpers/test.ts`, not from `@playwright/test` (lint checks it): it closes the browser contexts that a scenario opens for other users.
4. Commit (`test(acceptance): epic <n> scenarios`), push, open a PR. Set `waiting-for-human-merge` regardless of the autonomy level: the human reads and approves every scenario. This PR changes nothing outside `e2e/acceptance/` (CI checks that).
5. Post the "waits for your merge" Slack message (`docs/workflow.md → Notify the human in Slack`), then tell the human in 2–3 lines: number of scenarios, what is deliberately left out, anything from the course you were unsure about.

## Rules

- User behaviour only. If you need to know how our code works to write a scenario, it is not an acceptance scenario.
- Keep the course's behaviour; where the roadmap's Commercial bar changes it (for example 401 instead of a 500 page), follow the roadmap.
- Never copy course text. Describe behaviour in your own words.
- Changing an approved scenario later needs the same path: a `test/` branch, a reason in the PR, the human's merge.
