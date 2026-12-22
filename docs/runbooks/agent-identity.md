# Runbook: the agent's own GitHub identity

For the human. Why it is built this way: [ADR 0007](../adr/0007-agent-github-identity.md). Do the steps in order; the PR with `.github/CODEOWNERS` must be merged first. Never paste the private key or a token into a chat.

## 1. Create the GitHub App
GitHub → Settings → Developer settings → GitHub Apps → New GitHub App:

| Field | Value |
|---|---|
| Name | `loopsnap-agent` (must be free on all of GitHub; any other name works) |
| Homepage URL | `https://github.com/deysan/loopsnap` |
| Webhook → Active | off |
| Repository permissions | Contents: Read and write · Pull requests: Read and write · Checks: Read-only · Actions: Read-only · Commit statuses: Read-only |
| Everything else | No access. Above all **no** Administration and **no** Workflows |
| Where can it be installed | Only on this account |

After creating it:
1. Write down the **Client ID** (not a secret).
2. Private keys → Generate a private key. A `.pem` file is downloaded.
3. Install App → your account → **Only select repositories** → `loopsnap`.

## 2. Create the macOS user
1. System Settings → Users & Groups → Add User: type **Standard**, account name `loopsnap-agent`.
2. Log in to macOS as `loopsnap-agent` once and log out again. This creates its home folder.
3. In your own terminal, close your home folder to other users. New users join the group `staff`, which can read it by default:
   ```bash
   chmod 700 ~
   ls -ld /Users/*
   ```
   Any other person's folder that still shows `drwxr-x---` is readable by the agent too. With that person's agreement, run `sudo chmod 700 /Users/<name>`.
4. Give the new user the key. Put the real file name in the first line. Your copy is deleted only if the copying worked:
   ```bash
   KEY=~/Downloads/<name>.private-key.pem
   A=/Users/loopsnap-agent
   sudo install -d -m 700 -o loopsnap-agent -g staff $A/.config $A/.config/loopsnap-agent $A/Projects
   sudo install -m 600 -o loopsnap-agent -g staff "$KEY" $A/.config/loopsnap-agent/private-key.pem && rm "$KEY"
   ```
5. Give it the course files:
   ```bash
   sudo cp -R ~/Projects/course-lite /Users/loopsnap-agent/Projects/
   sudo chown -R loopsnap-agent:staff /Users/loopsnap-agent/Projects/course-lite
   ```
6. Install a Docker runtime that the new user can run by itself: `brew install colima`.

## 3. Set up the agent's user
Log in to macOS as `loopsnap-agent` and open Terminal. Do **not** run `gh auth login` there and do not add an SSH key.

1. Config, with your Client ID:
   ```bash
   echo '{ "clientId": "<Client ID>" }' > ~/.config/loopsnap-agent/config.json
   ```
2. Clone, and let git ask the script for its password:
   ```bash
   git clone https://github.com/deysan/loopsnap.git ~/Projects/loopsnap
   git config --global credential.https://github.com.helper ""
   git config --global --add credential.https://github.com.helper '!node ~/Projects/loopsnap/scripts/agent/github-app.mjs credential'
   ```
   The empty helper switches off the macOS keychain for github.com.
3. A `gh` that uses the App's token:
   ```bash
   mkdir -p ~/bin
   cat > ~/bin/gh <<'SH'
   #!/bin/sh
   GH_TOKEN="$(node "$HOME/Projects/loopsnap/scripts/agent/github-app.mjs" token)" || exit 1
   export GH_TOKEN
   exec /opt/homebrew/bin/gh "$@"
   SH
   chmod 755 ~/bin/gh
   echo 'export PATH="$HOME/bin:/opt/homebrew/bin:$PATH"' >> ~/.zprofile
   ```
4. Commits under the bot's name (`<app-name>` as in the App's address):
   ```bash
   ID=$(curl -s 'https://api.github.com/users/<app-name>%5Bbot%5D' | sed -n 's/^ *"id": \([0-9]*\),*/\1/p')
   git config --global user.name '<app-name>[bot]'
   git config --global user.email "$ID+<app-name>[bot]@users.noreply.github.com"
   ```
5. Node through nvm and pnpm, as in `START-HERE.md`; load nvm in `~/.zprofile` too, because git and `gh` now need `node`. Then connect the Compose plugin, start Docker and point Testcontainers to it:
   ```bash
   mkdir -p ~/.docker/cli-plugins
   ln -s /Applications/Docker.app/Contents/Resources/cli-plugins/docker-compose ~/.docker/cli-plugins/
   colima start
   echo 'export DOCKER_HOST="unix://$HOME/.colima/default/docker.sock"' >> ~/.zprofile
   echo 'export TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock' >> ~/.zprofile
   ```
6. Create the root env file from the example with new values, not a copy of yours. Both users share localhost: pick a database port that your own setup does not use, and stop your own `pnpm dev` while the agent works. Its end-to-end tests reuse any server that answers on ports 3000 and 4000, so they would test your checkout and write to your database.
7. Install Claude Code and sign in with your Claude subscription. Do not set `ANTHROPIC_API_KEY`.

## 4. Check it
In a new terminal of `loopsnap-agent`, in `~/Projects/loopsnap`, run these one by one:

| Command | Expected |
|---|---|
| `gh api /installation/repositories --jq '.repositories[].full_name'` | only `deysan/loopsnap` |
| `git push --dry-run origin HEAD:refs/heads/identity-check` | `[new branch]`, no password prompt |
| `/opt/homebrew/bin/gh auth status` | not logged in |
| `ssh -T git@github.com` | `Permission denied (publickey)` |
| `ls /Users/deysan` | `Permission denied`; the same for every other person's folder |
| `docker compose version` | a version number |
| `docker info --format '{{.Name}}'` | `colima` |

## 5. Switch the rule on
In your own account: repo → Settings → Rules → Rulesets → `main protection` → Require a pull request before merging → tick **Require review from Code Owners**. Leave "Required approvals" at 0 and the bypass list empty.

From now on, PRs on the protected paths must be opened by the App: GitHub does not let you approve your own PR.

Then start Claude Code as `loopsnap-agent` in `~/Projects/loopsnap` and say `continue T-F.2`. The agent runs the live checks and closes the ticket.

## Undo
Untick the rule from step 5, uninstall the App (GitHub → Settings → Applications), delete the macOS user, `chmod 750 ~`.

If the key may have leaked:
1. Suspend the App (GitHub → Settings → Applications → the App → Suspend). Do this first: do not count on a deleted key to end tokens that were already issued, which live up to an hour.
2. App settings → Private keys → generate a new key and delete the old one.
3. Repeat step 2.4, delete `~/.config/loopsnap-agent/token.json` in the agent's user, and unsuspend the App.
4. Check the latest commits, branches, tags and releases of the repo.
