# 0007 — The agent's own GitHub identity

- Status: accepted
- Date: 2026-12-22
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

## Decision
A and C. The App has no Administration permission (it cannot change the ruleset) and no Workflows permission: a workflow pushed by the agent could ask for `checks: write` and report the required checks as green itself.

## Consequences
- Protected paths wait for the human's approval; everything else merges as before.
- The human pushes changes to `.github/workflows/`; the App opens the PR.
- The agent holds the App's private key. Whoever has it can merge to `main` on every unprotected path (with green CI) and write branches, tags and releases of this repo, but nothing outside it. The runbook says what to do after a leak.
- Revisit with T-F.1 if the driver script moves to a cloud machine.
