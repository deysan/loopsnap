# T-F.2 — Guard protection and agent identity

Status: in-progress
Lane: full
Branch: chore/T-F.2-agent-identity
PR: —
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
- **CODEOWNERS** names @deysan for `CLAUDE.md`, `.claude/`, `scripts/ci/`, `scripts/hooks/` and `.github/` (so also for itself). No default owner.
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
- [ ] Part 1 verified, reviewed and merged by the human
- [ ] Human: runbook steps 1–5
- [ ] Part 2: live checks, docs (also `CLAUDE.md`: the agent's user must not reuse the human's running server), learning note, close

### Test plan
- Unit: JWT signature and claims; cache fresh, near expiry, broken; request limited to this repo; errors without secrets; key readable by others refused; the credential helper answers only `https://github.com` and drops a refused token.
- Live (part 2): the acceptance criteria below.

### Acceptance criteria
1. A PR by the App that touches each protected path is refused by GitHub on merge until @deysan approves; a push after the approval asks for it again.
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
Verdict of the `code-reviewer` subagent: CHANGES REQUESTED, 0 blocker / 2 major / 5 minor / 1 nit. Findings, shortened, with the fix:

| # | Severity | Finding | Fix |
|---|---|---|---|
| 1 | major | Runbook: the agent's user has no `docker compose` (the plugin is linked from the human's home folder) | plugin linked in step 3.5, checked in step 4 |
| 2 | major | Runbook: zsh does not treat `#` as a comment when typed, so the pasted checks fail | checks are a table |
| 3 | minor | The checks prove neither the App's identity nor the credential helper | dry-run push and installation repositories added |
| 4 | minor | Other people's home folders on the Mac are readable through `staff` | steps 2.3 and 4 |
| 5 | minor | The agent's e2e run would reuse the human's dev server | runbook now; `CLAUDE.md` in part 2 |
| 6 | minor | The impact of a leaked key was understated, and the recovery incomplete | ADR and runbook |
| 7 | minor | A failed key copy still deleted the key; the home folder may not exist yet | first login, `&&` |
| 8 | nit | A network failure did not name the step | fixed with a test |
