# 0007 — The agent's own GitHub identity

- Status: accepted
- Date: 2026-12-22; isolation changed from C to E the same day, before C was ever set up
- Ticket: T-F.2

## Context
Under HIGH autonomy the agent merges its own PRs. `guards` runs from the PR's copy of the code, so a PR could weaken the checks that judge it. The cure is a required review by the code owner, but the agent works with the human's GitHub login: GitHub sees one person, who cannot approve their own PR, and the agent could change the ruleset with that login. Budget is $0; the project runs on one Mac.

## Options: identity
### A. GitHub App
- Pros: fine-grained permissions, one repo, tokens that live one hour, PRs clearly marked as the bot's.
- Cons: needs a script to make tokens.
- Cost: free.

### B. Second (machine) account
- Pros: works with plain `gh auth login`.
- Cons: long-lived token, coarser permissions, one more account to protect.
- Cost: free.

## Options: isolation
### C. Separate macOS user
- Pros: the system keeps the human's keychain, SSH keys and files away; browser, Claude login and connectors work normally.
- Cons: a second clone and Docker runtime (disk, memory); the two users share localhost ports.
- Cost: free.

### D. Container
- Pros: easy to rebuild; closer to a cloud runner.
- Cons: the backend tests need Docker, and a container with the host's Docker socket can mount the human's home folder, which undoes the isolation. Docker-in-Docker needs a privileged container.
- Cost: free.

### E. Docker Sandbox (`sbx`)
- Pros: a small virtual machine with its own Docker, so the objection to D does not apply; no host folder is mounted; outgoing traffic goes through a proxy with an allow list; own ports, so the agent and the human do not meet on 3000 and 4000; removed and made again in minutes.
- Cons: a young tool, whose defaults have to be switched off first (it forwards the human's SSH agent); fixed memory; commits that were not pushed die with the sandbox.
- Cost: free for local sandboxes.

## Decision
A and E. The App has no Administration permission (it cannot change the ruleset) and no Workflows permission: a workflow pushed by the agent could ask for `checks: write` and report the required checks as green itself.

## Consequences
- Protected paths wait for the human's approval; everything else merges as before.
- The human pushes changes to `.github/workflows/`; the App then opens the PR, which needs no Workflows permission (proven with #122 on 2026-12-26).
- The agent holds the App's private key. Whoever has it can merge to `main` on every unprotected path (with green CI) and write branches, tags and releases of this repo, but nothing outside it. The runbook says what to do after a leak.
- The isolation covers the machine and GitHub. It does not cover the claude.ai account: connectors that the human turned on there (Slack, mail, documents) work in the sandbox too, with the human's rights.
- Claude Code started on the Mac itself still has the human's GitHub login. Agent work belongs in the sandbox.
- `scripts/agent/setup.sh` prepares a sandbox, `scripts/agent/probe.mjs` checks from inside that it reaches no more than it should.
- Revisit with T-F.1 if the driver script moves to a cloud machine.
