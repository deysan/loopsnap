# Runbook: the agent's sandbox and GitHub identity

For the human. Why it is built this way: [ADR 0007](../adr/0007-agent-github-identity.md). Never paste the private key, a token or the Slack webhook URL into a chat.

Commands marked **Mac** run in your own terminal, commands marked **sandbox** run inside it (`sbx exec -it loopsnap bash`).

## 1. Create the GitHub App
Once. Skip it when you only rebuild the sandbox.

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
2. Credentials → Private keys → Generate a private key. A `.pem` file is downloaded.
3. Install App → your account → **Only select repositories** → `loopsnap`.

## 2. Create the sandbox
**Mac**, with `sbx` 0.57.0 or later. First the settings, because the defaults are too open: `sbx` forwards your SSH agent into every sandbox.

```bash
sbx settings set ssh.agentForwardingEnabled false
sbx settings set telemetry.disabled true
sbx daemon restart
sbx policy init balanced
sbx create --name loopsnap --memory 6g --cpus 6 --skills off claude
```

No path at the end of `sbx create`: a path would mount that folder of your Mac. Do not run `sbx secret set github`: it would give the agent your GitHub login.

## 3. Give it the key, the course and the code
1. **Sandbox**: the folders and the config, with your Client ID:
   ```bash
   mkdir -p ~/workspace && install -d -m 700 ~/.config/loopsnap-agent
   echo '{ "clientId": "<Client ID>" }' > ~/.config/loopsnap-agent/config.json
   ```
2. **Mac**: copy the key and the course files. Your copy of the key is deleted only if the copying worked:
   ```bash
   KEY=~/Downloads/<name>.private-key.pem
   sbx cp "$KEY" loopsnap:/home/agent/.config/loopsnap-agent/private-key.pem && rm "$KEY"
   sbx cp ~/Projects/course-lite loopsnap:/home/agent/workspace/course-lite
   ```
3. **Sandbox**: clone and set up. The script asks nothing and ends with all tests:
   ```bash
   chmod 600 ~/.config/loopsnap-agent/private-key.pem
   git clone https://github.com/deysan/loopsnap.git ~/workspace/loopsnap
   ~/workspace/loopsnap/scripts/agent/setup.sh
   ```

Then start Claude Code in `~/workspace/loopsnap` and sign in with your Claude subscription. Do not set `ANTHROPIC_API_KEY`: it bills the API.

The connectors of your claude.ai account (Slack, mail, documents) work in the sandbox too, with your rights. The agent needs none of them, because it posts to Slack through its own app (step 6): switch them off in `/mcp`.

## 4. Check it
**Sandbox**:

```bash
node ~/workspace/loopsnap/scripts/agent/probe.mjs
```

Every line must say `ok`. If the line about the guard hook fails, stop the agent: Claude Code treats a hook that cannot start as "allowed". Run `setup.sh --skip-tests` again.

Run it while your own database and dev servers are up, otherwise the lines about them prove little. Run it again after an `sbx` update or a change of its settings. It tries four addresses that must be blocked, so `sbx policy approval ls` may show requests for them: do not approve them.

## 5. Switch the rule on
Once, after `.github/CODEOWNERS` is on `main`. Repo → Settings → Rules → Rulesets → `main protection` → Require a pull request before merging → tick **Require review from Code Owners**. Leave "Required approvals" at 0 and the bypass list empty.

From now on, PRs on the protected paths must be opened by the App: GitHub does not let you approve your own PR. In an emergency, untick the rule, merge and tick it again.

## 6. Let it post to Slack
The agent posts to `#loopsnap` through a webhook of its own Slack app, so its messages do not come from you. The webhook can only post, and only to the channel you pick.

1. Create the app: <https://api.slack.com/apps> → Create New App → From a manifest → your workspace → YAML:
   ```yaml
   display_information:
     name: loopsnap-agent
   features:
     bot_user:
       display_name: loopsnap-agent
   oauth_config:
     scopes:
       bot:
         - incoming-webhook
   ```
   Add no other scope: this one cannot read messages.
2. Install the app to the workspace and pick `#loopsnap` when Slack asks for the channel. Then copy the URL from Features → Incoming Webhooks. The URL is a secret: whoever has it can post to the channel.
3. **Sandbox**: store it. The command asks for the URL and does not show it, so it stays out of the shell history:
   ```bash
   FILE=~/.config/loopsnap-agent/slack-webhook
   read -rsp 'Webhook URL: ' URL && (umask 077 && printf '%s\n' "$URL" > "$FILE") && chmod 600 "$FILE"; unset URL
   ```
4. **Mac**: allow the host for this sandbox:
   ```bash
   sbx policy allow network --sandbox loopsnap hooks.slack.com:443
   ```
5. **Sandbox**: send a test message. It must appear in `#loopsnap` under the app's name:
   ```bash
   echo 'Test message from the agent' | node ~/workspace/loopsnap/scripts/agent/slack.mjs
   ```

To revoke it, for example after a leak: <https://api.slack.com/apps> → the app → Incoming Webhooks → delete the URL, or delete the whole app under Basic Information. Then delete `~/.config/loopsnap-agent/slack-webhook` in the sandbox. For a new webhook, use Add New Webhook on the same page and repeat step 3.

## Daily use
- Agent work happens in the sandbox. Claude Code started on the Mac has your GitHub login, so nothing there stops it from acting as you.
- To push a workflow change that the agent prepared: it cannot push the branch itself, so ask it for a patch, apply it on a branch on the Mac, push, and let the agent open the PR. This is not tried yet. If GitHub refuses to let the App open it (HTTP 500 or 403), open the PR yourself and untick the rule from step 5 for the merge, because you cannot approve your own PR. Then write the result here.
- After a change of `scripts/agent/github-app.mjs`, run `setup.sh --skip-tests` again: `git` and `gh` use a copy in `~/.local/share/loopsnap-agent`.
- Commits that were not pushed are lost when the sandbox is removed.

## Undo
Untick the rule from step 5, uninstall the App (GitHub → Settings → Applications), delete the Slack app (step 6), remove the sandbox with `sbx rm loopsnap`.

If the key may have leaked:
1. Suspend the App (GitHub → Settings → Applications → the App → Suspend). Do this first: do not count on a deleted key to end tokens that were already issued, which live up to an hour.
2. App settings → Credentials → Private keys → generate a new key and delete the old one.
3. Copy the new key as in step 3.2, repeat the `chmod`, delete `~/.config/loopsnap-agent/token.json` in the sandbox, and unsuspend the App.
4. Check the latest commits, branches, tags and releases of the repo.
