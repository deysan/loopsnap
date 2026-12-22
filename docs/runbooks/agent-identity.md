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
2. In your own terminal, close your home folder to other users. New users join the group `staff`, which can read it by default:
   ```bash
   chmod 700 ~
   ```
3. Give the new user the key and the course files, then delete your copy of the key. Put the real file name in the first line:
   ```bash
   KEY=~/Downloads/<name>.private-key.pem
   A=/Users/loopsnap-agent
   sudo install -d -m 700 -o loopsnap-agent -g staff $A/.config $A/.config/loopsnap-agent $A/Projects
   sudo install -m 600 -o loopsnap-agent -g staff "$KEY" $A/.config/loopsnap-agent/private-key.pem
   sudo cp -R ~/Projects/course-lite $A/Projects/course-lite
   sudo chown -R loopsnap-agent:staff $A/Projects/course-lite
   rm "$KEY"
   ```
4. Install a Docker runtime that the new user can run by itself: `brew install colima`.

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
5. Node through nvm and pnpm, as in `START-HERE.md`; load nvm in `~/.zprofile` too, because git and `gh` now need `node`. Then `colima start`, and for Testcontainers:
   ```bash
   echo 'export DOCKER_HOST="unix://$HOME/.colima/default/docker.sock"' >> ~/.zprofile
   echo 'export TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock' >> ~/.zprofile
   ```
6. Create the root env file from the example with new values, not a copy of yours. Both users share localhost: pick a database port that your own setup does not use, and do not run both `pnpm dev` at once.
7. Install Claude Code and sign in with your Claude subscription. Do not set `ANTHROPIC_API_KEY`.

## 4. Check it
In a new terminal of `loopsnap-agent`:
```bash
gh pr list                                                             # works, no login prompt
/opt/homebrew/bin/gh auth status                                       # must say: not logged in
ssh -T git@github.com                                                  # must be refused
ls /Users/deysan                                                       # must say: Permission denied
```

## 5. Switch the rule on
In your own account: repo → Settings → Rules → Rulesets → `main protection` → Require a pull request before merging → tick **Require review from Code Owners**. Leave "Required approvals" at 0 and the bypass list empty.

From now on, PRs on the protected paths must be opened by the App: GitHub does not let you approve your own PR.

Then start Claude Code as `loopsnap-agent` in `~/Projects/loopsnap` and say `continue T-F.2`. The agent runs the live checks and closes the ticket.

## Undo
Untick the rule from step 5, uninstall the App (GitHub → Settings → Applications), delete the macOS user, `chmod 750 ~`.

If the key may have leaked: App settings → Private keys → delete it, generate a new one, repeat step 2.3.
