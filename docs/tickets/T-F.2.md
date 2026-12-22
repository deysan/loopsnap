# T-F.2 — Guard protection and agent identity

Status: shipped
Lane: full
Branch: chore/T-F.2-agent-identity (part 1, merged), chore/T-F.2-sandbox (part 2, merged), docs/T-F.2-close (closing)
PR: [#59](https://github.com/deysan/loopsnap/pull/59) (part 1), [#64](https://github.com/deysan/loopsnap/pull/64) (part 2), [#65](https://github.com/deysan/loopsnap/pull/65) (closing)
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

### Design
- **CODEOWNERS** names @deysan for `CLAUDE.md`, `CLAUDE.local.md`, `.claude/` and `.mcp.json` in any folder, `scripts/ci/`, `scripts/hooks/`, `.github/` (so also for itself) and `e2e/acceptance/` (not in the roadmap's list; added by the human's decision, 2026-12-22, because those PRs wait for the human's merge anyway). No default owner.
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
- [x] Part 1 merged by the human
- [x] Human: GitHub App, key moved to the sandbox, ruleset switched on
- [x] Live checks (section "Live checks" below)
- [x] ADR 0007 and the runbook rewritten for the sandbox (see "Change of plan")
- [x] `scripts/agent/setup.sh`: from a clone to green tests in one command that asks nothing
- [x] `scripts/agent/probe.mjs`: asks from inside what the agent can reach, fails if it is too much
- [x] `CLAUDE.md`, `docs/workflow.md`, `ship-ticket`: who opens and merges what now; `docs/architecture.md`
- [x] Follow-ups into the roadmap (T-F.5)
- [x] The token renewed after an hour (criterion 5, see "Closing")
- [x] An ordinary PR by the App merged without an approval (criterion 2): the closing PR itself, see "Closing"
- [ ] Moved to T-F.5: the App tries to open a PR that changes `.github/workflows/`
- [x] Learning note, metrics, close: in a small PR after part 2. It touches no protected path, so it is also the proof for criterion 2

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

## Change of plan (2026-12-22, human's decision)
The agent runs in a local **Docker Sandbox** (`sbx` 0.57.0, a microVM with its own Docker), not in a separate macOS user. No second account and no switching, its own ports, the human's home folder and those of other people on the Mac are out of reach. Local sandboxes are free. A plain container stays rejected, for the reason in ADR 0007.

How the sandbox `loopsnap` was made:
- On the host first: `sbx settings set ssh.agentForwardingEnabled false` (the default forwards the human's SSH agent, which holds a key), `telemetry.disabled true`, `sbx daemon restart`, `sbx policy init balanced`. No `sbx secret` for GitHub.
- `sbx create --name loopsnap --memory 6g --cpus 6 --skills off claude`: no path, so no host folder is mounted.
- Inside: clone to `~/workspace/loopsnap`; nvm and the Node from `.nvmrc`; `libatomic1` (Node 26 needs it, the image lacks it); pnpm; `PATH` and `unset NPM_CONFIG_PREFIX` in `/etc/sandbox-persistent.sh`; `libasound2-data` pinned to the version of `libasound2t64` before `playwright install-deps chromium`.
- Identity: config and key in `~/.config/loopsnap-agent`, the credential helper, a `gh` wrapper in `~/.local/bin` (the sandbox sets a placeholder `GH_TOKEN`, the wrapper overrides it), commits as `loopsnap-agent[bot]`. The human copied the key with `sbx cp` and deleted the original.
- The runbook's "Private keys" is under **Credentials** in GitHub's current interface.

## Live checks (2026-12-22)
From inside the sandbox:

| Check | Result |
|---|---|
| Host files, SSH agent, host Docker | not visible |
| Host ports 3000, 4000, 5433; example.com | blocked by the network policy |
| Lint, types, build, format; `pnpm test`; `pnpm test:e2e` | pass; 889 of 889; 70 of 70 |

As the App (criteria 1, 3):

| Check | Result |
|---|---|
| Repositories of the installation | only `deysan/loopsnap` |
| Delete a ruleset (an id that does not exist), change a repository setting | 403 |
| Push a change to `.github/workflows/` | rejected: no `workflows` permission |
| PR #60 with every factory path and a nested `.claude` symlink, CI green, rule off | `CLEAN`: could be merged |
| The same PR, rule on, 0 required approvals | `BLOCKED`; `gh pr merge` and the API merge refused; the App cannot approve its own PR |
| After the approval by @deysan | `CLEAN` |
| After one more push | approval `DISMISSED`, `BLOCKED` |
| PR #61, only `apps/web/.claude` (a symlink); PR #62, only `e2e/acceptance/epic-7.md` | @deysan requested as code owner |
| PR #63, only `README.md` | no owner, `CLEAN` without an approval |

All four PRs were closed without a merge.

Criterion 4 holds for the sandbox only. Claude Code started on the Mac itself still has the human's GitHub login.

## Follow-ups to add to the roadmap
- CI race: `checks` failed once on #60, because `next typegen` (`web#check-types`) and `next build` write to `.next` at the same time (ENOENT on `.next/types/routes.d.ts`). A rerun passed.
- `package.json` scripts, `lefthook.yml` and the pnpm config run code on the human's Mac after a pull and have no code owner.
- Before T-F.1 or parallel agents: `docker-compose.yml` has a fixed project name, and local e2e runs reuse any server on ports 3000 and 4000, so two worktrees share data and servers silently.

## Verification (part 2, round 1)
Checked in the sandbox, 2026-12-22.

| Check | Result |
|---|---|
| `pnpm format:check`, lint, types, build | pass |
| `pnpm test` | 903 of 903: scripts 278, contract 43, backend 287, web 295 |
| `pnpm test:e2e`, from a fresh clone with its own database | 70 of 70 |
| `setup.sh --skip-tests` from a fresh clone with an empty home folder | pass. The first run stopped at the database because the main stack held port 5432; with another port the second run passed in 13 s, without duplicate lines in the environment file |
| `probe.mjs` | 11 of 11 ok, exit 0 |

Not proven:
- `setup.sh` on a brand-new sandbox: the system packages were already installed here, and the tests ran next to the script, not through it.
- The `sbx exec` and `sbx rm` commands in the runbook: `sbx` runs on the human's Mac only.
- Criteria 2 and 5 are open: they need an ordinary PR merged by the App and a token renewed after its first hour.

Verdict: PASS for part 2, with criteria 2 and 5 open.

## Review (part 2, round 1)

Scope: `origin/main...HEAD` (4 commits, 15 files) on `chore/T-F.2-sandbox`.
- **Read:** the full diff, the live ruleset, and the file lists of PRs #60–#63.
- **Ran:** `probe.mjs` (11 of 11 ok, exit 0) and a few read-only snippets. I did not run `setup.sh`, `sbx` or the test suites.
- **Acceptance scenarios:** `e2e/acceptance/**` is unchanged.

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | major | `scripts/agent/probe.mjs`, "no GitHub login of a person" | **False pass.** `env.GH_TOKEN ?? env.GITHUB_TOKEN` tests only one variable. The sandbox always sets a placeholder `GH_TOKEN`, so `GITHUB_TOKEN` is never tried. I confirmed that with both set, the expression ignores `GITHUB_TOKEN`. A personal token there leaves the line `ok`, although this is the check that proves the agent cannot act as the human. `~/.git-credentials`, `~/.netrc` and extra git credential helpers are not checked either. | Try every distinct value of both variables. Fail on those two files, and on any github.com helper other than the App's. Move the logic into an exported function and test it with both variables set. |
| 2 | major | `ship-ticket/SKILL.md` step 3; `CLAUDE.md:67`; `docs/workflow.md:136`; runbook "Daily use"; ADR 0007 | **The route for workflow changes is untested and contradictory.** (a) All of these say the App opens the PR after the human pushes the branch. In T-0.4, GitHub answered HTTP 500 when a token without the `workflow` scope opened such a PR. The App has no Workflows permission, and the live checks tested only the push; PR #60 held `.github/dependabot.yml`, not a workflow file. If opening fails too, the only way left is to untick the rule. This diff also removes the HTTP 500 hint from `ship-ticket`. (b) `ship-ticket` tells the human to "fetch and push that branch", but the branch exists only in the sandbox. The runbook says to use a patch. | Test it once: the human pushes a throwaway branch with a workflow change and the App opens the PR. Record the result under "Live checks". If it fails, document the real route. Make `ship-ticket` match the runbook (patch), and keep the 500 hint. |
| 3 | minor | `scripts/agent/probe.mjs`, "no API key that would bill the Claude API" | It checks only `ANTHROPIC_API_KEY`. In this sandbox an API key bound on the host arrives another way: `apiKeyHelper` in `~/.claude/settings.json` returns a placeholder and the proxy inserts the real key. The variable stays empty and the check says `ok`. | Also fail on `apiKeyHelper` in the settings and on `ANTHROPIC_AUTH_TOKEN`. `SBX_CRED_ANTHROPIC_MODE` (`none` here) may be a direct signal; check its values first. |
| 4 | minor | `scripts/agent/probe.mjs`, same check as 1 | A 403 from `/user` counts as "no login". A proxy block of `api.github.com` or a GitHub rate limit is also a 403. This contradicts the header: "A check that cannot get a clear answer fails too". Both requests really answer 401 today. | Accept only 401. If 403 must stay, accept only GitHub's "Resource not accessible by integration" body. |
| 5 | minor | `scripts/agent/probe.mjs`, `hostMounts` and the SSH check | `hostMounts` lists known bad types, so plain `fuse`, `nfs4` and `cifs` pass (confirmed: it returns `[]`). The SSH check sees only `id_*` files, so `~/.ssh/github.pem` passes. | Allow the known local types and report the rest. Report any private key in `~/.ssh`, whatever its name. |
| 6 | minor | `scripts/agent/probe.mjs`, `FORBIDDEN_URLS` | The database port is tested over HTTP only, through the proxy (`NODE_USE_ENV_PROXY=1`). PostgreSQL uses raw TCP, so the line does not prove that the human's database is out of reach. I did not test raw TCP. The default port 5432 from `.env.example` is not in the list. | Add a TCP connect check for 5432 and 5433, or name the check "over HTTP" and list the gap under "Not proven". |
| 7 | minor | `.github/CODEOWNERS`; `CLAUDE.md` gated list | `scripts/agent/` has no owner and is not in the gated list. Under HIGH autonomy the agent can merge a PR that loosens `probe.mjs`, the check of its own isolation, or changes `setup.sh`, which the human is told to run. | Add `/scripts/agent/ @deysan` and the path in `CLAUDE.md`, or record in ADR 0007 why not. |
| 8 | minor | `scripts/agent/setup.sh`, identity step | The git helper and the `gh` wrapper store the absolute path of the checkout that ran the script. A run from a second clone or a worktree repoints both globally, and deleting that checkout breaks `git push` and `gh` everywhere. They also break on any branch without `github-app.mjs`. | Copy `github-app.mjs` to `~/.local/share/loopsnap-agent/` and point both there. At least refuse to run from a linked worktree. |
| 9 | nit | `scripts/agent/setup.sh`, `node_bin=` | `dirname "$(nvm which …)"` hides a failure of `nvm which`: the result is `.`, which is then saved to `PATH` for every later command. I confirmed the masking with a stub. It is unlikely right after a successful install. | Assign `nvm which` to its own variable first, so `set -e` stops the script. |
| 10 | nit | `scripts/agent/probe.mjs`, header and `APP_PERMISSIONS` | "The permissions of ADR 0007": the ADR names only the two missing permissions; the list is in the runbook. "It changes nothing" is not exact either, because the probe creates an installation token. | Point to runbook step 1, and say it creates a short-lived, metadata-only token. |
| 11 | nit | `docs/progress.md:81` | The board says `in-progress`, the ticket says `in-review`. | Use one status. |

Checked, no finding:
- **`github-app.mjs`:** the refactor keeps the request order, the limit to one repository, the cache and the error texts. `getSlug` is tested.
- **Probe checks that can fail:** the installation check uses a token without the repository limit, so a second repository would show. An extra, wider or missing permission is reported. The URL checks need the proxy's own refusal text, so a timeout or a stopped service fails. The Docker check compares host names.
- **`setup.sh`:** the credential helper reset is safe to repeat, environment lines are added once, a failed `nvm install` or slug request stops the script, and it refuses to run without `IS_SANDBOX=1`.
- **Ruleset:** code-owner review is on, approvals are dropped on push, 0 approvals are required, and last-push approval is off, so the human can approve a branch they pushed. The API returned `bypass_actors: null` to the App, so I could not confirm that the bypass list is empty.

Still open in the ticket, and rightly listed there: criteria 2 and 5, and `setup.sh` on a brand-new sandbox.

Verdict: CHANGES REQUESTED

CHANGES REQUESTED: 0 blocker, 2 major, 6 minor, 3 nit

### Answers to round 1
- 1, 3–5, 7–11: fixed. New tests cover both token variables, foreign helpers and the wider mount list.
- 2: the texts agree now (patch, then the human pushes), keep the HTTP 500 hint and say that the App opening such a PR is not tried yet. The test itself needs a push by the human, so it is listed as open below.
- 6: a plain TCP connect is no evidence: the sandbox's network accepts a connection to any host port, even port 1, and closes it without data. The probe now sends PostgreSQL's handshake to 5432 and 5433 and fails on an answer. The sandbox's own database, as a control, answers.

Checked after the fixes: `scripts` lint and 287 of 287 tests, `setup.sh --skip-tests` in the real sandbox, `probe.mjs` 12 of 12, `git push --dry-run` and `gh` through the new copy of the script.

Open, needs the human: push a throwaway branch with a small change in `.github/workflows/`, so that the App can try to open its PR.

## Review (part 2, round 2)

Scope: commit `58f65fd` (11 files), checked against the findings of round 1.
- **Ran:** `probe.mjs` (12 of 12 ok, exit 0), the `scripts/agent` tests (39 of 39), the Prettier check on the changed `.md` and `.mjs` files, and read-only snippets.
- **Did not run:** `setup.sh` or the full suite.
- **Acceptance scenarios:** `e2e/acceptance/**` is unchanged.

**Round 1 findings**

| # | Was | Result |
|---|---|---|
| 1 | major | Closed. `loginAttempts` tries both variables, with a test for both set. `~/.git-credentials`, `~/.netrc` and foreign credential helpers now fail the check. |
| 2 | major | Contradiction closed: every text now says patch, then push by the human. The route is marked as not tried, the HTTP 500 hint is back, and the runbook has a fallback that works without the App. The live test stays open (finding 1 below). |
| 3 | minor | Closed. `apiKeyHelper` and `ANTHROPIC_AUTH_TOKEN` fail the check. |
| 4 | minor | Closed. Only 401 passes. |
| 5 | minor | Closed. Mount types are now an allow list, and SSH keys are found by content. One small gap remains (finding 3 below). |
| 6 | minor | Closed. The author's reason against a plain TCP connect is sound. The handshake bytes are correct, and as a control the sandbox's own database answers (`true`). |
| 7 | minor | Closed. `/scripts/agent/` is in `CODEOWNERS` and in the gated list of `CLAUDE.md`. The owner rule takes effect once this PR is on `main`. |
| 8 | minor | Closed. `git` and `gh` use the copy in `~/.local/share/loopsnap-agent`. It is identical to the repo file, and `gh` works through it. The runbook says when to refresh it. |
| 9 | nit | Closed. A failing `nvm which` now stops the script (confirmed with a stub). |
| 10 | nit | Closed. |
| 11 | nit | Closed. |

**New or remaining findings**

| # | Severity | File:line | Finding | Suggested fix |
|---|---|---|---|---|
| 1 | minor | `docs/tickets/T-F.2.md`, "Answers to round 1" | Whether the App can open a PR that changes `.github/workflows/` is still unknown. It no longer blocks, because the docs say so and give a fallback. But the open item is only a sentence at the end of the ticket, not a task, so it can be lost when the ticket closes. | Add it as an unchecked task next to criteria 2 and 5, or to T-F.5. After the test, remove "not tried yet" from `CLAUDE.md`, `ship-ticket`, `docs/workflow.md`, ADR 0007 and the runbook. |
| 2 | nit | `scripts/agent/probe.mjs`, `postgresAnswers` | A connection error or a timeout counts as "no answer", so the line says `ok`. Confirmed: a host name that does not resolve gives `false`. The header still says that a check without a clear answer fails. The label covers only a database that is not running. | Let name-resolution errors and timeouts throw, or name this exception in the header. |
| 3 | nit | `scripts/agent/probe.mjs`, SSH check | `entry.isFile()` is false for a symlink, so a linked key in `~/.ssh` is skipped. | Skip only directories and sockets, or use `statSync`, which follows links. |
| 4 | nit | `scripts/agent/probe.mjs:6` | The edited header line is far longer than the rest of the comment. Prettier does not wrap comments. | Wrap it. |

No other new problems found:
- The stricter login check does not fail on the App's own helper or on the empty reset entry.
- The copied script needs only Node built-ins, so it runs outside the repo.
- The runbook, ADR 0007, `CLAUDE.md`, `docs/workflow.md` and `ship-ticket` agree with each other and with the code.

Still open before the ticket closes: criteria 2 and 5, `setup.sh` on a brand-new sandbox, and finding 1. This PR touches protected paths, so it waits for @deysan's approval. Infra tickets also need the second-review result recorded for part 2 (`ship-ticket`, step 4); the ticket has one only for part 1.

Verdict: APPROVE

APPROVE: 0 blocker, 0 major, 1 minor, 3 nit

All four fixed after the review.

## Second review (part 2)
`/security-review`, 2026-12-22, in a fresh context: 0 high, 0 medium.

Checked: where the JWT and the tokens go, the credential helper's host check, logs, shell injection in `setup.sh`, the probe's own token, CODEOWNERS and the live ruleset. The App cannot bypass the ruleset (`current_user_can_bypass: never`). Not confirmed: that the bypass list is empty, because GitHub does not show it to the App.

Dropped candidates worth remembering: dependencies and tests run as the user that can read the App's key (accepted in ADR 0007), and `foreignHelpers` trusts any command that ends in `github-app.mjs credential` (the probe is a diagnostic, not a boundary).

## Metrics
- Started and shipped: 2026-12-22
- Review rounds: 5 (part 1: 3, part 2: 2). Findings B/M/m/n: 0/4/13/11, all fixed or answered
- CI runs to green: part 1: 1, part 2: 1. A later push to part 1 failed once: a required parameter was added to the `path-case` rule and one test did not pass it; fixed with the next push
- Rescue interventions: 1 (the human found that hooks could not start `node`, see "Human review")
- Learning interventions: 0
- Lines: +1828 / -126 (#59 and #64, without the closing PR)
- Second review: part 1 ran (`/security-review`, 2026-12-22, 0 high, 1 medium, fixed); part 2 ran (`/security-review`, 2026-12-22, 0 findings)

## Human review (part 2, 2026-12-22)

| # | Severity | File | Finding | Result |
|---|---|---|---|---|
| 1 | major | `scripts/agent/setup.sh` | `node` was only in the bash environment, but Claude Code starts hooks with `/bin/sh`. In a new sandbox `scripts/hooks/guard.mjs` would fail with "node: not found" (127), and the command would run anyway. It worked here only because of a symlink made by hand. | Fixed. `setup.sh` links the Node from `.nvmrc` to `/usr/local/bin/node`, also on a rerun. `probe.mjs` runs the hook command from `.claude/settings.json` through `/bin/sh` with the PATH of process 1 and needs exit code 2. Tests cover both cases: with `node` (2) and without (127). |

Neither the independent review nor `/security-review` found this. Rescue intervention: 1.

## Closing (2026-12-22)
#64 was merged by @deysan at 19:06 UTC, after a new approval: the last push had dropped the first one.

| Criterion | Evidence |
|---|---|
| 1, 3, 4 | "Live checks" above. `probe.mjs` again after a restart of the sandbox: 13 of 13. Docker and the database came back without help |
| 5 | The token was valid until 17:23 UTC; the push at 17:08 renewed it to 18:08. After that hour had passed, `gh` and `git` got a new one by themselves (valid to 20:20) |
| 2 | The closing PR: opened by the App, changes only `docs/`, no approval. Its page on GitHub shows who merged it; a file inside the PR cannot record its own merge |

Not proven, moved to T-F.5: `setup.sh` on a brand-new sandbox, the App opening a PR that changes `.github/workflows/`, the ruleset's empty bypass list (GitHub does not show it to the App).
