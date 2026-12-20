# Epic 5 report — Dashboard UI

The home page `/` is now the dashboard. The main column holds a stories row and a feed of post cards. The side column holds the signed-in user's card (picture, name, email, theme switcher, sign-out) and "Suggestions for you". It is sticky on desktop and moves under the feed on mobile. The light, dark and system themes work everywhere without a flash. Posts, stories and suggestions are still typed placeholder data, shaped like the future APIs; the signed-in user is real and is checked with the backend on every render. An axe scan in Playwright reports no serious or critical problems on desktop and mobile, in both themes.

## What shipped
| Ticket | PR | Summary |
|---|---|---|
| T-5.1 | [#36](https://github.com/deysan/loopsnap/pull/36) | Dashboard shell: `main` plus a sticky `aside` (under the feed on mobile), dark mode with `next-themes` (Light / Dark / System radio menu, no flash, no hydration errors), sign-out reused from T-4.3 |
| T-5.2 | [#37](https://github.com/deysan/loopsnap/pull/37) | Stories row (keyboard-scrollable list) and post cards from typed mock data (`Post`, `Story`, `UserSummary`), tested `Intl` helpers for "2 hours ago" and "1,284 likes", local SVG pictures instead of Unsplash, server components only |
| T-5.3 | [#38](https://github.com/deysan/loopsnap/pull/38) | Profile card from the session, read on the server (`getSessionUser`, Zod, `disableRefresh=true`, a forged cookie now ends on `/login`); suggestions card with Follow buttons; default avatar image; `app/error.tsx`; `@axe-core/playwright` and the axe scan |

## Demo
- Screenshots: `docs/tickets/assets/T-5.3-desktop-light.png`, `T-5.3-desktop-dark.png`, `T-5.3-mobile-dark.png` (full dashboard); `T-5.2-desktop-light.png`, `T-5.2-desktop-dark.png`, `T-5.2-mobile-light.png`; T-5.1's theme screenshots.
- Locally: `docker compose up -d --wait`, `pnpm --filter backend db:migrate`, `pnpm dev`, sign up at `http://localhost:3000/signup`.
- CI on `main` after #38: [run 50678671729](https://github.com/deysan/loopsnap/actions/runs/50678671729), green; the `checks` job runs all 15 Epic 5 scenarios.

## Deviations from the course
- The signed-in user is read on the server and validated by the backend (course: client `useSession`, which shows an empty card first). The page now really checks the session; the proxy still only checks that the cookie exists.
- Local placeholder pictures instead of Unsplash; data types shaped like our Better Auth user and the future API (`createdAt` ISO, `name`, `image | null`).
- Stories, feed and cards are server components (course: client components with empty `onClick`s).
- Accessibility: landmarks, named icon buttons, a focusable stories list with a visible scrollbar, Follow buttons described by the user's name, the theme menu closes without its exit animation (axe `aria-hidden-focus` from Base UI's focus guards).
- Copy: "View 1 comment" instead of "View all 1 comments"; name before email on the profile card.

## Quality
- Tests added: web unit tests went from 156 (after T-5.1) to 198 (format helpers, avatar, stories, post card, feed, sidebar, session read, error page); 2 new e2e tests (forged cookie → `/login`, the user in the server HTML); 15 acceptance scenarios (A5.1–A5.15), all passing.
- CI status on main: green.
- Open follow-ups:
  - T-6.3: validate `createdAt` with the shared Zod schema.
  - T-6.6 (follow-up of T-5.3): where the session's sliding refresh happens, since a server render cannot set cookies.
  - Epic 7: `user.image` goes into `next/image`; configure `remotePatterns` / `localPatterns` with uploads (security-review note).

## Cost
$0. No cloud or AI calls; no new recurring cost.

## Agent process
- Tickets (by lane): 3 light.
- Acceptance scenarios: 15 total, 15 passing, 0 changed after approval. Holdout observation: A5.11's regex `^view all \d+ comments?$` would not match a count with a thousands separator ("1,284"); the mock counts are small, so it passes. Fixed on a `test/*` branch: [#40](https://github.com/deysan/loopsnap/pull/40) (waits for the human's merge).
- Review rounds: 3 (one per ticket); findings 0 blocker / 0 major / 3 minor / 7 nit, all minors fixed. Second review: T-5.3 (session read counts as auth), `/security-review`, 0 findings.
- Rescue interventions: 0.
- Learning interventions: 0.

## Retro
| Rescue intervention or repeated finding | Root cause | Fix (guard, CI check, skill edit, roadmap change) | PR |
|---|---|---|---|
| Verification round 1 failed on approved scenarios twice (T-5.1 A5.3/A5.5: the menu stayed open after a choice; T-5.3 A5.15: axe caught the theme menu mid-close) | Unit tests mock `next-themes` and Base UI, so real menu behaviour (open state, exit animation, focus guards) is only seen in a browser | The holdout caught both before review, which is its job. Proposal: `implement-ticket` runs the epic's acceptance scenarios for its own ticket before handing to verify, not only in verify | [#41](https://github.com/deysan/loopsnap/pull/41) |
| The same "every picture is a loaded `<img>`" scenario line shaped two designs (T-5.2 kept every mock author with a picture, T-5.3 turned the fallback icon into an image) | `plan-ticket` read the scenario lines it maps but not the helpers they use (`expectImagesLoaded`) | Skill edit for `plan-ticket`: when mapping scenario lines, also read the spec helpers they call | [#41](https://github.com/deysan/loopsnap/pull/41) |
| Guard false positive on `sed -i ''` at the repo root (T-5.2) | The shell parser reads the empty suffix argument as `.` | Recorded in memory; use Edit. Could be fixed in `scripts/hooks/shell.mjs` | — |

- Autonomy: keep HIGH. Three tickets shipped with 0 rescue interventions, CI green on the first run each time, and the holdout caught both real defects before merge.

## Learning notes
- `docs/learning/T-5.1-layout-dark-mode.md`
- `docs/learning/T-5.2-stories-feed.md`
- `docs/learning/T-5.3-profile-suggestions.md`

## Decision needed
None — reply "continue" to start Epic 6 (tRPC and posts). Epic 6 needs its acceptance scenarios (`e2e/acceptance/epic-6.md`) written and approved first, in a separate session with `write-acceptance`. Two optional calls: the A5.11 regex fix (holdout, your merge), and whether to take the two skill-edit proposals in the retro.
