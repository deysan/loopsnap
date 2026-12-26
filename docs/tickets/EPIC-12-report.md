# Epic 12 report — Home page, saved posts and long lists

The home page now belongs to its reader: the feed and the stories come from the users they follow. Posts can be saved and found again in a private tab. Every long list loads in parts. The story viewer goes on from one user to the next. One command fills a local database with demo data.

## What shipped
| Ticket | PR | Summary |
|---|---|---|
| Epic 12 acceptance | [#99](https://github.com/deysan/loopsnap/pull/99) | 28 scenarios |
| T-12.1 | [#100](https://github.com/deysan/loopsnap/pull/100) | Feed and stories of followed users, suggestions, `pnpm db:seed` with a guard against production |
| T-12.2 | [#101](https://github.com/deysan/loopsnap/pull/101) | Saved posts, private to their user |
| T-12.3 | [#102](https://github.com/deysan/loopsnap/pull/102) | Six lists in pages, by a cursor of time and id |
| T-12.4 acceptance | [#108](https://github.com/deysan/loopsnap/pull/108) | 7 more scenarios, A12.29–A12.35 |
| T-12.4 | [#109](https://github.com/deysan/loopsnap/pull/109) | The story viewer goes on to the next user of the row. Added after the first version of this report, by a product decision of the human |

## Demo
The screenshots show the seeded data unless noted.
- Home page: `docs/tickets/assets/T-12.1-desktop.png`, `T-12.1-mobile-dark.png`; a paused story: `T-12.1-paused.png`.
- Saved posts: `docs/tickets/assets/T-12.2-tab.png`, `T-12.2-dialog.png`.
- Long lists: `docs/tickets/assets/T-12.3-comments.png`; a failed page with "Try again": `T-12.3-error.png`.
- Story viewer on the second user of the row (test accounts, not the seeded data): `docs/tickets/assets/T-12.4-desktop.png`; while a finger holds the photo: `T-12.4-mobile-dark.png`.

To see it locally:
1. `pnpm --filter backend db:migrate` (new migrations `0008_saved_posts`, `0009_follow_list_indexes`).
2. `pnpm db:seed`, then `pnpm dev`.
3. Sign in as `leo@demo.example.com` with the password `loopsnap-demo`.
4. Scroll the feed to its end, save a post, and find it in the "Saved" tab of Leo's profile. The demo data has no saved posts of its own.

**The seed script and production.** It refuses to run with `NODE_ENV=production`, with a database on another machine, with a public address in `UI_URL` or `BETTER_AUTH_URL`, and on a server with the roles of a known managed database. `seed()` runs these checks itself, so no caller can skip them. One gap is left: a tunnel to a provider that is not on the list, or to a PostgreSQL server of our own, looks like a local database. Amazon RDS, the plan of T-13.3, is on the list.

## Deviations from the course
- The feed, the stories and the suggestions follow a follow without a reload.
- The database refuses a second save of the same post. A failed save goes back with a message.
- Lists come in parts; the course loads them whole. Comments start with the newest, with "View earlier comments" above them ([ADR 0009](../adr/0009-cursor-pagination.md)).
- The story viewer goes on to the next user and closes after the last one; in the course it shows one user.
- Demo data comes from a script that gives the same result at every run.

## Quality
- Tests at the end of the epic: backend 494 (unit and integration), web 495, shared contract 143, scripts 312. End to end: 188, all passing in the last full run.
- CI status: green on every PR of the epic before its merge, but **red on `main` after [#100](https://github.com/deysan/loopsnap/pull/100) and [#101](https://github.com/deysan/loopsnap/pull/101)**, and green after #102, #103 and #109 (T-12.4). Both times the test "lets every demo user sign in…" in `seed.int.test.ts` ran into its limit of 5 s; in CI it took 4.1–4.9 s even when it passed. The agent had looked only at the runs of the PRs; the human found it. It is now one test for each user.
- Speed with 200,000 posts: first page of the feed 19 ms, a profile's posts 1.4 ms, comments and follow lists about 1 ms. To reach row 150,000, a cursor takes 0.04 ms and an offset 14.7 ms.
- Known limits:
  - After a like, save or comment the browser reads all loaded pages of the open list again.
  - On a phone the round "Create post" button can cover the "Post" button of a comment, depending on the scroll position.
- Fixed after the first version of this report: A9.17 and A7.15 failed now and then, because they scanned a dialog while it still faded in. They now wait for the end of the animation ([#105](https://github.com/deysan/loopsnap/pull/105)). Six more scenarios scan a dialog without this wait; none has failed so far (T-15.1).
- Open follow-ups: T-13.3 (role of the production database, if it is not RDS), T-14.1 (demo data and the production bucket), T-15.1 (the six scenarios, the button on a phone), T-15.3 (suggestions with many users, reading many pages again).

## Cost
$0. No cloud or AI calls; no new recurring cost.

## Agent process
- Tickets (by lane): 3 full, 1 light.
- Acceptance scenarios: 35 total, 35 passing: 34 automated and A12.10 by hand. None changed after approval, and none was BLOCKED.
- Review rounds: 7 in total, two for each full ticket and one for T-12.4; findings 0 blocker / 3 major / 10 minor / 8 nit. No ticket was high-risk, so there were no second reviews.
- Rescue interventions: 1, after this report: the human found that CI on `main` was red (see Quality).
- Learning interventions: 0.

## Retro
| Rescue intervention or repeated finding | Root cause | Fix (guard, CI check, skill edit, roadmap change) | PR |
|---|---|---|---|
| Lists that miss a change (T-12.2 and T-12.3, both major) | The code relied on React Query's "stale" mark, which something else cleared: a second save, or a further page | Both have tests that fail on the old code. `plan-ticket` now asks, for every list that is only marked stale, what else can clear the mark before it is read | [#101](https://github.com/deysan/loopsnap/pull/101), [#102](https://github.com/deysan/loopsnap/pull/102), [#104](https://github.com/deysan/loopsnap/pull/104) (skill) |
| The production guard worked, but no test noticed when the call was missing (T-12.1, major) | The guard was tested alone, not where it is used | `seed()` runs the guard itself; three tests fail without the call | [#100](https://github.com/deysan/loopsnap/pull/100) |
| A9.17 and A7.15 failed once each in local runs | They scan a dialog during its 100 ms fade-in. Probes: 20 of 25 and 10 of 25 scans at once fail, none after 400 ms | Both scenarios wait until the animations are over, and `write-acceptance` asks for that in new scenarios | [#105](https://github.com/deysan/loopsnap/pull/105), [#104](https://github.com/deysan/loopsnap/pull/104) (skill) |
| CI on `main` was red after #100 and #101, and the agent did not notice (found by the human after this report) | Ten slow sign-ins in one test, close to the 5 s limit in CI; and nobody looked at the run on `main` after a merge | One test for each user. `ship-ticket` gets a step that checks the run on `main` after every merge, before the next ticket | [#104](https://github.com/deysan/loopsnap/pull/104) (skill) |
| Prettier reformatted eight ADRs and a generated file (T-12.3) | It ran from `apps/web`, where the root ignore list does not apply; the author noticed the number of files after the commit | Undone before the PR. CI would have refused the generated file | [#102](https://github.com/deysan/loopsnap/pull/102) |

- Autonomy: keep HIGH. The one rescue became a step of `ship-ticket` with [#104](https://github.com/deysan/loopsnap/pull/104), and all three major findings were fixed before the merge.

## Learning notes
- `docs/learning/T-12.1-followed-feed.md`
- `docs/learning/T-12.2-saved-posts.md`
- `docs/learning/T-12.3-pagination.md`
- `docs/learning/T-12.4-story-viewer-next-user.md`

## Decisions
- **Epic 12 is accepted** (human, 2026-12-26).
- **The factory tickets come before Epic 13** (human, 2026-12-26). T-F.5 is first, in parts, starting with the CI race.
- The edits to `plan-ticket` and `write-acceptance` from the retro: approved and merged with [#104](https://github.com/deysan/loopsnap/pull/104).
- A9.17 and A7.15: fixed at once with [#105](https://github.com/deysan/loopsnap/pull/105), not left for T-15.1.

## Decision needed
None for this epic. When Epic 13 starts: it is the first with cloud accounts and running costs, and it needs no acceptance scenarios. It begins with T-13.0, where the agent writes the steps, a cost estimate and the ADR for the API hosting, and the human does the console work and chooses the hosting.

## Autonomy review (T-F.4, 2026-12-26)

The roadmap puts this review at the Epic 9 gate. That gate has passed, so it is here and covers Epics 0–12 and the two factory tickets.

**Proposal: keep HIGH**, with three improvements (below). **Decided by the human on 2026-12-26: HIGH stays**, see [Decision on autonomy](#decision-on-autonomy).

### Numbers per epic

The switch was [#33](https://github.com/deysan/loopsnap/pull/33), merged on 2026-12-20 at 14:07 UTC, after Epic 4 and before Epic 5. T-7.2 counts for Epic 7, although it shipped before T-6.6.

| Epic | Tickets | Rescues | Findings: blocker / major / minor / nit | Review rounds | CI runs to green, per ticket |
|---|---|---|---|---|---|
| 0 | 5 | 1 | 0 / 5 / 27 / 11 | 9 | T-0.1 to T-0.3: no CI yet; 1, 1 |
| 1 | 3 | 0 | 0 / 0 / 3 / 8 | 3 | 1, 1, 1 |
| 2 | 3 | 1 | 0 / 0 / 7 / 4 | 3 | 1, 1, 1 |
| 3 | 2 | 1 | 0 / 0 / 5 / 5 | 2 | 3 (T-3.1), 1 |
| 4 | 3 | 0 | 0 / 0 / 3 / 7 | 3 | 1, 1, 1 |
| **Before HIGH** | **16** | **3** | **0 / 5 / 45 / 35** | **20** | **12 of 13 green on the first run** |
| 5 | 3 | 0 | 0 / 0 / 3 / 7 | 3 | 1, 1, 1 |
| 6 | 6 | 0 | 0 / 1 / 9 / 12 | 7 | 1 each |
| 7 | 2 | 0 | 0 / 0 / 4 / 6 | 2 | 1, 1 |
| 8 | 2 | 0 | 0 / 0 / 2 / 3 | 2 | 1, 1 |
| 9 | 3 | 0 | 0 / 0 / 5 / 4 | 3 | 1, 1, 1 |
| 10 | 4 | 1 | 0 / 1 / 8 / 3 | 5 | 1 each |
| 11 | 7 | 1 | 1 / 1 / 20 / 14 | 9 | 2 (T-11.6), the others 1 |
| 12 | 4 | 1 | 0 / 3 / 10 / 8 | 7 | 1 each |
| **After HIGH, Epics 5–12** | **31** | **3** | **1 / 6 / 61 / 57** | **38** | **30 of 31 green on the first run** |
| Factory (T-F.2, T-F.5) | 2 | 1 | 0 / 8 / 32 / 26 | 17 | 1 for each of 14 merged PRs |

| Per ticket | Before | After, Epics 5–12 |
|---|---|---|
| Rescues | 0.19 (3 in 16) | 0.10 (3 in 31) |
| Blocker and major findings | 0.31 (5 in 16; all in Epic 0, none in the 11 tickets of Epics 1–4) | 0.23 (7 in 31) |
| Review rounds | 1.25 | 1.23 |
| Red runs on `main` after a merge | 0 of 27 | 3 of 84, up to and including #123 |

How the numbers were made:
- Tickets, rounds, findings and rescues are sums over `docs/agent-metrics.md`. A script compared them with the findings tables in the ticket files. Tickets with one review round match exactly; later rounds list old findings again, so there the ticket's own total was used.
- 31 rows say "see PR" for CI. For every ticket, the runs come from GitHub: finished `CI` runs of the PR up to the first green one. A run cancelled by a newer push does not count.
- The factory row stands alone: these two tickets change the rules, not the app. It counts only the findings of the independent reviewer. The human's major finding and one medium finding of `/security-review` on T-F.2 come on top, and so does the review of #71, which was not a ticket. One later push to #59 failed after its first green run.
- The last row of the second table counts all pushes to `main`, factory work included. The three red runs came after #77, #100 and #101, all merged by the agent.
- No number had to be marked "unknown", apart from the three tickets without CI. What nobody recorded is in "What the numbers cannot show".

**Mistakes in the record**, found by this review and corrected in the same PR after the decision. The tables above have the corrected numbers:
- T-3.1 needed 3 runs, not 2: `guards` failed twice for the same reason (runs [1](https://github.com/deysan/loopsnap/actions/runs/50320786532) and [2](https://github.com/deysan/loopsnap/actions/runs/50321135626)). The metrics, the ticket and the Epic 3 report all said 2.
- The rescue of Epic 12 (red `main`) is in this report, but the row of T-12.1 said 0, so the sum for Epics 5–12 was 2 instead of 3. No step puts a rescue that is found after the merge into the table.

### Problems the ticket's own checks missed

Found after the merge, or by the human or their adviser. "Counted" means counted as a rescue.

**Found by the human or their adviser**

| Problem | Came with | Counted | Which check could have caught it |
|---|---|---|---|
| `main` was red after #100 and #101, and the agent went on: it merged #101 and #102 on top of it. The cause was a test close to its 5 s limit | T-12.1 | Yes. In the metrics only since this review | A merge gate that reads the last run on `main` |
| Wrong claim: the first version of this report said that CI was green | Epic 12 report | Same rescue | The same gate; or a report that must link the run on `main` |
| In a new sandbox the guard hook could not start `node`, and commands would have run unguarded. The independent review and `/security-review` both missed it | T-F.2, before the merge of #64 | Yes | `probe.mjs` in a new sandbox, through `/bin/sh`. It does this now |
| Two findings in the guard change of #71, which was closed without a merge. The independent review found 1 blocker, 5 major and 5 minor problems in three rounds, and the last fix was not reviewed again | #71 | No: not a ticket, so none of this is in the metrics | What the human's two findings were is not recorded. The PR replayed real commands from past sessions |
| The second review of both auth tickets had not run before their merge. It ran later at the human's request, with 0 findings | T-3.1, T-3.2 (before HIGH) | No, though it is close to one | A step that refuses to hand over without a result. `ship-ticket` has it since #28 |
| `pr-title` failed on Dependabot's first PR (#7). The human asked for a check of that PR | T-0.4 (before HIGH) | No | A test of the title rule with a Dependabot title |

**Found by the factory, after the merge: the product**

| Problem | Came with | Found by | Which check could have caught it |
|---|---|---|---|
| A user could set any address as their picture and break their own home page | Epics 3–5 | The session that wrote the Epic 7 scenarios (#48) | A hostile value for each field a user can write through Better Auth. `/security-review` of T-5.3 had 0 findings |
| A caption with the character U+0000 answered 500, not 400 | T-6.1, T-6.3 | Review of T-9.1, fixed in #77 | A test of the shared text schema against a real PostgreSQL |

**Found by the factory, after the merge: tests and tools**

| Problem | Came with | Found by | Which check could have caught it |
|---|---|---|---|
| The guard rejected every new migration (rescue of T-3.1) | T-0.4, T-2.3 | CI of T-3.1 | A guard test with real `drizzle-kit generate` output |
| A focus test looked too early; `main` was red after #77 | T-4.3 | The agent, minutes after the merge (#79) | Repeating new tests under load |
| A12.34 read a photo's address too early. **It failed in CI on #112 and passed on the retry, so the run was green** and the PR was merged | T-12.4 | Fixed in #114; who saw it first is not recorded | CI that fails on a flaky test |
| A6.12 failed with slow photos, and A6.16 could pass for the wrong reason (same cause) | Epic 6 scenarios | Work on #114 | Breaking the app on purpose for each scenario |
| A7.15 and A9.17 scanned a dialog while it faded in | Epics 7 and 9 scenarios | Local runs of T-12.2 and T-12.3, fixed in #105 | Repeating new scenarios. Six similar ones are open in T-15.1 |
| A5.10 and A5.15 also matched a second button (rescue of T-11.6) | Epic 5 scenarios | CI of T-11.6 | Exact names in locators; in `write-acceptance` since #98 |
| A5.11 did not allow "1,284" | Epic 5 scenarios | The agent, in the Epic 5 report | A scenario with a large count |
| A helper read a loading picture as `/` | Epic 7 scenarios | T-7.1 | A slow picture in the test of the helper |
| Scenarios left browser contexts open, up to 71 in one run | Epics 11 and 12 scenarios | T-F.5, part 4 | A check after each test. A fixture closes them since #120 |
| A test helper dropped a database while connections were closing | Before T-11.2 | A full run in T-11.2 | Repeating the integration tests |
| `checks` failed on #60 because two tasks used `.next` at once. The run was started again and passed; the fix came four days later (#112) | Before T-F.2 | CI | A rule that a rerun needs a cause. For `main` it exists since #104, for PRs it does not |
| `pnpm lint` failed on a fresh clone | T-11.3 | Review of T-F.5, part 1 | Lint in CI before anything generates `.next/types` |
| `pnpm dev` failed without a root env file, although `CLAUDE.md` described that way | T-3.1 | T-9.2 | The documented start commands, run on a fresh clone |
| Servers of old sessions held port 4000 (rescue of T-10.3) | Earlier sessions | T-10.1, T-10.3 | A check for leftover servers at the end of a session |
| `implement-ticket` had a command that ran all 494 tests instead of one file | The skill | T-F.5, part 7 | Running every command in a skill once |

**A mistake that no table shows**: in T-6.2 the agent stopped the human's running `pnpm dev`, because it took the servers for its own. It noticed and told the human; no data was affected, and no rescue was counted. No check stopped it. The rule against it came with #119, and it is text, not a guard.

**Never done, found in this review**: the 59 scenarios of Epics 1–4 are still only Markdown. Playwright specs for them were part of the "Done when" of T-4.3, which is marked shipped, in a separate session started by the human. `docs/workflow.md` says that CI runs the scenarios of all shipped tickets. Our own end-to-end tests cover A4.10–A4.18; the others were walked by hand or are covered by other tests. T-15.1 asks for Playwright tests of the main flows, auth included, but does not name these scenarios. A check that each shipped ticket has a tagged spec, or a written reason, would have caught it.

What this says about "rescue 0":
- One rescue was missing from the metrics. It changed 2 to 3 for Epics 5–12.
- "Rescue 0" means that nobody had to help. It does not mean that nothing was wrong: Epics 5, 6, 7 and 9 have 0, and each left something in the tables above.
- Most of these problems are in tests, scenarios and tools. Two reached the product; no user was affected, because nothing is deployed.
- Most of them were found by later work, not by a check meant to find them.

**What only using the app shows.** The human found two gaps in the story viewer by using it: it did not pause while the photo is held and did not close after the last photo (T-10.4), and it did not go on to the next user (T-12.4). They are recorded as product decisions, not defects, so no count above has them. The viewer did what its scenarios asked, so neither CI nor reading a diff would show such a gap. **The epic gate therefore needs a short hands-on check by the human, under both levels.**

### What the numbers cannot show
- **How much the agent really merged alone.** "After HIGH" is a period, not a count of the agent's merges. Of the 31 tickets, 17 were certainly merged by the agent. Five were merged by the human or had to wait for them (T-6.3, T-7.2, T-8.2, T-10.1, T-11.6). For the other 9, all in Epics 5–7, it is unknown: until T-F.2 the agent used the human's GitHub login.
- **Few tickets before the switch.** 16 against 31. With 3 rescues on each side, one more or less changes the picture. The difference between 0.19 and 0.10 proves nothing.
- **Different work.** Before: set-up, forms, auth. After: features with caches, uploads and long lists. More major findings per ticket than in Epics 1–4 can mean harder work, a stricter reviewer or weaker code.
- **Another change at the same time.** The model went from Opus 5.5 to 5.6 with T-7.2, and the instructions were rewritten for it (#51). All 7 blocker and major findings of Epics 5–12 come from tickets on 5.6. The skills also got new rules after most epics.
- **The agent counts its own mistakes.** It writes the metrics, decides what is a rescue, and its reviewer is the same model in a fresh context. The one missing rescue was a mistake in its own favour.
- **Corrections in chat.** This review used the repo and GitHub. Help that was given only in a chat and never written down is unknown.
- **Who read the diffs.** How often the human read one, before or after a merge, is not recorded.
- **What HIGH saved.** Nobody measured how long PRs waited for the human or how much time they spent.
- **Production.** There are no users, so problems that only real use shows are not in any count.

### Proposal: keep HIGH

**For HIGH**
- **The checks that found serious problems do not depend on the level.** The blocker and all 6 major findings of Epics 5–12 were found by the review and fixed before the merge. Review, scenarios and CI are the same under MEDIUM.
- **The PRs that caused the red `main` were green.** A human who merges #100 sees the same green PR as the agent. A gate on `main` works on the cause; an extra click may not.
- **Two of the three rescues do not point at the level**: leftover servers, and two scenarios that contradicted each other. The third, red `main`, does (below).

**Against HIGH**
- **When the human or their adviser looked, they often found what the agent's checks had missed**: the hook, the findings on #71, the missing second reviews (before HIGH, and noticed only after the merge), red `main`. HIGH takes this look away from ordinary PRs. The first two were in factory PRs, which still wait for the human under HIGH.
- **Red runs on `main` went from 0 of 27 to 3 of 84**, all after merges by the agent. More and slower tests are one possible reason, but the numbers cannot show that it is the only one.
- **A person might have stopped #101 and #102.** `main` had been red for 23 minutes when the agent merged #101, and for 31 minutes after the second red run when it merged #102. The human found it up to two hours after #102, when `main` was green again by luck.

**Why still HIGH.** The strongest case against it, a merge on a red `main`, can be stopped by a machine, and a person can miss it. The numbers do not prove that HIGH is safe. They show no serious problem that a second look at a green PR of an app ticket is known to have caught. The one known catch on a ticket, the hook, was in a factory PR, which waits for the human under both levels. Without improvement 1 the case for HIGH is clearly weaker.

Epic 13 does not change under either level: infrastructure, money and production always wait for the human.

**When to go back to MEDIUM**, counted from the date of the decision: the agent merges on a red `main` again, or a blocker or major problem in the product is found after its merge.

**Past cases already meet this rule**, so it is a choice to start from zero:
- #101 and #102 were merged on a red `main`. Since then `ship-ticket` has a step for it.
- The caption that answered 500 is **major** by the table in `docs/workflow.md` ("wrong error codes"), although the review of T-9.1 called it minor. It came with T-6.1 and T-6.3, after the switch. The human wrote the caption schema in T-6.3, a `· you build` ticket, from the agent's plan, so MEDIUM would not have changed this case.
- The picture address that broke a user's own home page is wrong behaviour, so a **blocker** by the same table. It came partly from before the switch.

Whoever finds these cases too serious for a new start should choose MEDIUM until improvement 1 is done.

### Three improvements (accepted, not started)

1 and 2 are T-F.6, 3 is T-F.7 in `docs/roadmap.md`.

| # | Change | Why | Cost |
|---|---|---|---|
| 1 | **A gate on `main` before a merge.** A small script merges only when the last `CI` run on `main` is green, except for a PR that fixes it. The guard hook refuses a direct `gh pr merge`, so that the script cannot be forgotten. A merge through the GitHub API needs its own rule | #101 and #102 were merged on a red `main`. Since #104 a step in `ship-ticket` asks for the check. It has held for the 8 merges by the agent since then, but it is only text | One script and one hook rule with tests, both with the owner's approval; a merge waits up to 10 minutes for the run before it |
| 2 | **CI fails on a flaky test.** `failOnFlakyTests` in the Playwright config for CI. The retry stays, because its trace helps to find the cause | On #112 a scenario failed and the run was green. It is the only such run among the 173 green ones with browser tests since the switch, so few PRs would be stopped | One line; needs the owner's approval |
| 3 | **Playwright specs for Epics 1–4**, through `write-acceptance`. Scenarios that no browser test can check get a written reason | HIGH relies on the scenarios, and CI runs none of those of Epics 1–4 (sign-up, sign-in, route protection). Later scenarios and our own tests cover a part, and the agent may change our own tests | One session and one PR that the human merges |

### Decision on autonomy

> **DECISION OF THE HUMAN, 2026-12-26: keep HIGH**
>
> - **Level**: HIGH stays. The count for going back to MEDIUM starts on 2026-12-26, with the rule above.
> - **Improvements**: 1, 2 and 3. First 1 and 2 (T-F.6), before any other new work; then 3 (T-F.7).
> - **Records**: T-3.1 and T-12.1 are corrected, also where the T-3.1 ticket and the Epic 3 report repeated the number.
> - **Reason**: the independent review found the serious problems before the merge and is the same under both levels. The strongest case against HIGH, a merge on a red `main`, can be stopped by a machine.
