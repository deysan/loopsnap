# T-F.2 — Guard protection and agent identity

Status: BLOCKED: after PR #59 is merged, the human follows docs/runbooks/agent-identity.md, steps 1–5
Lane: full
Branch: chore/T-F.2-agent-identity
PR: [#59](https://github.com/deysan/loopsnap/pull/59) (part 1)
Learning note: docs/learning/T-F.2-agent-identity.md (written in part 2, from the real setup)

## Roadmap entry
- **When**: at the Epic 7 gate, and at the latest before Epic 13 (AWS and production). Before T-F.1, so the driver script runs under the agent's own identity from the start.
- **Build** (follow-up of T-0.4): protect the guard code itself. This was meant to happen before HIGH, which has been on since 2026-12-20. `guards` runs from the PR's own copy of `scripts/ci/guards.mjs`, so a PR could weaken it. Add CODEOWNERS for the factory's own rules (`CLAUDE.md`, `.claude/**`, `scripts/ci/**`, `scripts/hooks/**`, `.github/**`), plus a ruleset rule that requires the owner's review for those paths.
- **The agent needs its own GitHub identity first**: its PRs are opened from the human's account today, and GitHub does not let an author approve their own PR, so the CODEOWNERS rule would block every such PR for good. Use a GitHub App (free on a personal account):
  - The human creates it, installs it on this repo only and keeps the private key outside the repo. Permissions: Contents and Pull requests (write), Checks and Actions (read). No Administration, so the agent cannot change the ruleset. Add Workflows (write) only if the agent has to push changes to `.github/workflows/`.
  - A script turns the key into an installation token for `git` and `gh`; the token lives for one hour, so long runs must renew it.
  - Run the agent without the human's GitHub login (a container or a separate macOS user). While it can use that login, it can approve its own PRs as the human.
  - A second (machine) account would also work, but its token lives longer and its permissions are coarser.
- **Claude access**: the human's Claude subscription is enough; `claude -p` and the Agent SDK draw from the plan's limits when signed in with it (checked 2026-12-22, check again when the ticket starts). Where no browser login is possible, use a token from `claude setup-token` in `CLAUDE_CODE_OAUTH_TOKEN`, stored as a secret. Keep `ANTHROPIC_API_KEY` out of that environment (`-p` prefers it and bills the API) and do not use `--bare` (it ignores the subscription). Calls that Loopsnap itself makes for its users need an API key.
- **Done when**: a PR opened by the App that touches a protected path cannot merge without the human's approval, an ordinary ticket PR by the App still merges by itself, and the agent's environment has no access to the human's GitHub login.

## Plan

### Goal
A PR that changes the factory's own rules cannot merge without the human, and the agent cannot act as the human. Ordinary ticket PRs still merge by themselves.

### Scope
Two PRs, because CODEOWNERS must be on `main` before the ruleset can use it, and the live checks need the App:
- **Part 1** (this branch): `.github/CODEOWNERS`, the token script with tests, the runbook, ADR 0007. Changes nothing until the ruleset is switched on.
- **Human steps**: the runbook, steps 1–5.
- **Part 2** (opened by the App): live checks as evidence, updates of `CLAUDE.md`, `docs/workflow.md`, `ship-ticket` and `docs/architecture.md`, the learning note, closing the ticket.

### Out of scope
- `checks` also runs the PR's own `package.json` scripts and the ESLint, Vitest, Playwright and Turbo configs, so an ordinary PR could still weaken it. Owning those files would make most ticket PRs wait. Follow-up proposal: a `guards` rule that reports changes to them.
- `e2e/acceptance/**` is not in the roadmap's list, though the human must merge those PRs too. One more CODEOWNERS line would enforce it: a decision for the human.

### Design
- **CODEOWNERS** names @deysan for `CLAUDE.md`, `CLAUDE.local.md`, `.claude/` and `.mcp.json` in any folder, `scripts/ci/`, `scripts/hooks/` and `.github/` (so also for itself). No default owner.
- **`guards` rule `path-case`** (from the security review): rejects paths that a case-insensitive disk takes for another path or for an agent file.
- **Ruleset `main protection`**: `require_code_owner_review: true`; `required_approving_review_count` stays 0, so other PRs need no approval. No bypass actors.
- **Token**: `scripts/agent/github-app.mjs` signs a JWT with the App's key, finds the installation, asks for a token limited to this repo and caches it (mode 600) until 15 minutes before expiry. `git` uses it as a credential helper, `gh` through a small wrapper that sets `GH_TOKEN`.
- **Isolation**: a standard macOS user for the agent, with its own clone, Docker runtime and Claude login ([ADR 0007](../adr/0007-agent-github-identity.md)).

### Infra plan
| Change | Who | Rollback |
|---|---|---|
| GitHub App on this repo only. Contents, Pull requests: write. Checks, Actions, Commit statuses: read | human | uninstall the App |
| Ruleset: turn on "Require review from Code Owners" | human | turn it off |
| macOS user `loopsnap-agent`; the human's home folder closed to other users | human | delete the user; `chmod 750 ~` |

Cost: $0. No data can be lost. Commit statuses (read) is one more permission than the roadmap lists: `gh pr checks` asks for checks and statuses together.

### Tasks
- [x] CODEOWNERS
- [x] Token script and tests
- [x] ADR 0007 and the runbook
- [x] `guards` rule `path-case` and tests
- [x] Part 1 verified and reviewed
- [ ] Part 1 merged by the human
- [ ] Human: runbook steps 1–5
- [ ] Part 2: live checks, docs (also `CLAUDE.md`: the agent's user must not reuse the human's running server), learning note, close

### Test plan
- Unit: JWT signature and claims; cache fresh, near expiry, broken; request limited to this repo; errors without secrets; key readable by others refused; the credential helper answers only `https://github.com` and drops a refused token.
- Live (part 2): the acceptance criteria below.

### Acceptance criteria
1. A PR by the App that touches each protected path is refused by GitHub on merge until @deysan approves; a push after the approval asks for it again. Include a nested `.claude` symlink.
2. An ordinary PR by the App merges by itself with green CI.
3. The App can neither change the ruleset nor push a change to `.github/workflows/`.
4. In the agent's user: no GitHub login of the human, no SSH key accepted by GitHub, no access to the human's home folder.
5. `git push`, `gh pr create`, `gh pr checks` and `gh pr merge` work there with the App's token, also after the first hour.

### Risks
- GitHub's docs do not say whether the code-owner rule holds with 0 required approvals. Criterion 1 tests it first. If it does not hold, the fallback is a required check that runs from `main` and looks for the owner's approval.
- After the switch, a PR on a protected path opened from the human's own account cannot merge, because authors cannot approve their own PRs. Such PRs must come from the App; in an emergency the human turns the rule off for a moment.
- Workflow changes need the human to push the branch; the App can still open the PR, so the human can approve it.

### Deviations from course
None: beyond the course.

## Verification (part 1, round 1)
- `pnpm format:check`, lint, types, build: pass. `pnpm test`: scripts 254, contract 43, backend 287, web 295, all pass.
- Without a config the script exits 1 with a clear message and no stack.
- End-to-end tests: not run locally (no application code changed); CI runs them on the PR.
- Acceptance criteria 1–5: open until part 2; they need the App and the ruleset switch.

Verdict: PASS for part 1.

## Review (part 1, round 1)
Scope: part 1 of T-F.2, `origin/main...HEAD` (3 commits, 7 files). I read the full diff, the live `main protection` ruleset, the CI workflows, the GitHub docs for the ruleset fields, and the tool layout on this Mac. `scripts/agent` tests: 15 of 15 pass. I did not run the full suite. The ticket has no `## Verification` section yet, so this verdict does not cover it. `e2e/acceptance/**` is unchanged.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | major | `docs/runbooks/agent-identity.md:38`, `:72-76` | The agent's user will have no `docker compose`. The human's Docker CLI finds the plugin through `~/.docker/cli-plugins`, which is in the home folder that step 2 closes. `brew install colima` does not install the plugin. Confirmed: with an empty home folder, `docker compose version` answers `'compose' is not a docker command`. The database cannot be started there, so `verify-change` and the e2e tests fail. | In step 3.5, before `colima start`, link Docker.app's `docker-compose` into `~/.docker/cli-plugins/`. Add `docker compose version` to step 4. |
| 2 | major | `docs/runbooks/agent-identity.md:82-87` | The checks fail when pasted. Interactive zsh does not treat `#` as a comment by default, so the comment words become arguments. Confirmed: `gh pr list # works, ...` gives `unknown arguments`. These commands are the evidence that the isolation works, and the human sees unrelated errors instead. | Move the expected results out of the code block. |
| 3 | minor | `docs/runbooks/agent-identity.md:83` | The checks do not exercise the credential helper or prove the App's identity. The repo is public, so clone and fetch need no credentials, and `gh pr list` works with any valid token. | Add a dry-run push and `gh api /installation/repositories`. |
| 4 | minor | `docs/runbooks/agent-identity.md:24-27` | Only the human's own home is closed. Another account's folder on this Mac has mode `750` and group `staff`, so the agent can list it and read whatever inside is group-readable. | Close the other home folders too, with that person's agreement. Add it to the step 4 check. |
| 5 | minor | `docs/runbooks/agent-identity.md:77` | "Do not run both `pnpm dev` at once" misses the e2e case. `e2e/playwright.config.ts:47,54` reuses any server that already answers locally, so the agent's e2e run would test the human's checkout and write to the human's database. `CLAUDE.md` also tells the agent to reuse a running server. | Say that the human's `pnpm dev` must be stopped while the agent works. Add the `CLAUDE.md` change to part 2. |
| 6 | minor | `docs/adr/0007-agent-github-identity.md:38`, runbook `:99` | The impact of a leaked key is understated: its holder can merge to `main` on every unprotected path, and write tags and releases. Deleting the key is not documented here as ending tokens already issued. "Repeat step 2.3" also nests a second copy of `course-lite`. | State the real impact. Suspend or uninstall the App first, then replace the key, delete `token.json`, and repeat only the key lines. |
| 7 | minor | `docs/runbooks/agent-identity.md:32-36` | If the `sudo install` of the key fails, the last line still deletes the only copy. The home folder may not exist before the first login. | Ask for one login first, and join the key copy and removal with `&&`. |
| 8 | nit | `scripts/agent/github-app.mjs:68` | A network failure surfaces as `fetch failed` without the step, although the doc comment says errors name it. | Catch around `fetch` and rethrow with `step`. |

Checked, no finding: leakage in errors and logs; the credential protocol and the reset of the system helper; cache races; CODEOWNERS patterns; the ruleset (stale approvals are dismissed, required checks pinned to GitHub Actions, no bypass actors).

Verdict: CHANGES REQUESTED (0 blocker, 2 major, 5 minor, 1 nit). All eight fixed in 988ed6c.

## Review (part 1, round 2)
All eight findings of round 1 are resolved. New findings:

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | nit | `docs/runbooks/agent-identity.md:98` | `docker compose version` does not prove that Colima runs or that `DOCKER_HOST` points to it. | Add `docker info --format '{{.Name}}'`, expected `colima`. |
| 2 | nit | `docs/tickets/T-F.2.md` (round 1) | The section was shortened, while `review-change` says to append the review unchanged. | Paste the full text. |

Still open, already in the plan: whether code-owner review holds with 0 required approvals. Part 2 must test criterion 1 before anyone relies on the rule.

Verdict: APPROVE (0 blocker, 0 major, 0 minor, 2 nit). Both nits fixed.

## Second review (part 1)
`/security-review`, 2026-12-22: 0 high, 1 medium.

| Severity | File | Finding | Result |
|---|---|---|---|
| medium | `.github/CODEOWNERS` | GitHub matches owners case-sensitively, macOS does not. A PR that adds `Claude.md` or `.Claude/settings.json` needs no owner, and a `git pull` on the Mac writes it over the protected file | Reproduced in a throwaway repo (the pull replaced the text of `CLAUDE.md`). Fixed with the `path-case` rule in `guards` |

A candidate it dropped (confidence 6) was taken too: nested `CLAUDE.md`, `CLAUDE.local.md` and `.mcp.json` now have an owner. No findings in the token script.

## Review (part 1, round 3)
Scope: commit `9acda8b` only (the `path-case` rule and the wider CODEOWNERS patterns). The reported hole is closed.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | minor | `.github/CODEOWNERS:9` | `.claude/` with a trailing slash matches folders only. A PR could add `apps/web/.claude` as a symlink to an unowned folder. Inferred from the documented rules, not tested on GitHub. | Drop the slash. |
| 2 | nit | `scripts/ci/guards.mjs:2-3` | The header says the hook enforces the same rules, but `path-case` exists only here. | Say so. |
| 3 | nit | `scripts/ci/guards.mjs:145`, `:271` | `tracked` defaults to `[]`: if `main()` stops passing it, the rule switches off silently. | Make it required. |

Checked, no finding: `foldCase` against this Mac's APFS disk over all of Unicode (no spelling reaches the same file unseen by the rule); file order; renames; symlinks and submodules in another case; PRs behind `main`; false positives.

Verdict: APPROVE (0 blocker, 0 major, 1 minor, 2 nit). All three fixed.
