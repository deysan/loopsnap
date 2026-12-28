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
   A 403 for `playwright.download.prss.microsoft.com` during the FFmpeg download is harmless: Playwright then uses `cdn.playwright.dev`. No allow rule is needed.

Then start Claude Code in `~/workspace/loopsnap` and sign in with your Claude subscription. Do not set `ANTHROPIC_API_KEY`: it bills the API.

The connectors of your claude.ai account (Slack, mail, documents) work in the sandbox too, with your rights. The agent needs none of them, because it posts to Slack through its own app (step 6): switch them off in `/mcp`.

## 4. Check it
**Sandbox**:

```bash
node ~/workspace/loopsnap/scripts/agent/probe.mjs
```

Every line must say `ok`. If the line about the guard hook fails, stop the agent: the rules may not be enforced. See [Repair the guard hook](#repair-the-guard-hook).

`probe.mjs` does not check the commit name or a push. After a rebuild, check them too, because the identity step of `setup.sh` is not proven with a key on a brand-new sandbox (T-F.5): `setup.sh` must have printed `commits as loopsnap-agent[bot]`, and this must succeed without creating anything on GitHub:

```bash
git -C ~/workspace/loopsnap push --dry-run origin HEAD:refs/heads/chore/push-check
```

Run `probe.mjs` while your own database and dev servers are up, otherwise the lines about them prove little. Run it again after an `sbx` update or a change of its settings. It tries four addresses that must be blocked, so `sbx policy approval ls` may show requests for them: do not approve them.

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
- To push a workflow change that the agent prepared: it cannot push the branch itself, so ask it for a patch, apply it on a branch on the Mac, push, and let the agent open the PR. Your one approval is enough to merge it (#122, 2026-12-26). If GitHub ever refuses to let the App open it, open the PR yourself and untick the rule from step 5 only for the merge.
- After a change of `scripts/agent/github-app.mjs`, run `setup.sh --skip-tests` again: `git` and `gh` use a copy in `~/.local/share/loopsnap-agent`.
- Commits that were not pushed are lost when the sandbox is removed.

## The sandbox has no network
**What you see**: every host is refused with `Blocked by network policy`, also GitHub, which worked before. The cause is the Docker login of `sbx`: it has lapsed. It happened three times up to 2026-12-28.

1. **Mac**: sign in again:
   ```bash
   sbx login
   ```
2. **Sandbox**: check it. Both lines must show `200`:
   ```bash
   curl -sS -o /dev/null -w '%{http_code}\n' https://github.com
   curl -sS -o /dev/null -w '%{http_code}\n' https://api.github.com
   ```

Do not add allow rules for this: the rules are not the cause. If only one host is refused and the others work, it is not the login; `sbx policy log loopsnap` on the **Mac** shows the reason.

## The guard hook
**It needs Claude Code 2.1.295 or later, on the Mac too**: the hook is in the repo's settings, so it also runs when you start Claude Code there. Check it where you use it, and update an older one:

```bash
claude --version
claude update
```

An editor extension or the desktop app may bring a version of its own, which this command does not show; check it there.

`.claude/settings.json` sets two fields for the hook, and an older version knows only the first:

| Field | What it does |
|---|---|
| `"timeout": 10` | Claude Code stops the hook after 10 seconds. The default is 600, so a hook that hangs would hold every tool call for ten minutes. The guard needs about 0.03 seconds, and at most 0.6 on a machine with far too much work (measured 2026-12-28), so a healthy one does not reach the limit |
| `"onFailure": "block"` | A hook that was stopped, did not start or ended in an unexpected way blocks the call. Without it, the call **goes through** after the timeout |

Tried on 2026-12-28 with a guard that hangs: 2.1.294 ignores `onFailure` without a message and runs the command after 10 seconds; 2.1.295 and 2.1.358 block it. What the guard refuses by itself is blocked in all three. `scripts/factory/prove.mjs` repeats the test for the installed version.

## Repair the guard hook
**What you see**: every Read, Edit, Write, Grep and Bash of Claude Code is blocked, on the Mac or in the sandbox, with a text such as `node: not found` or `timed out; blocking because onFailure is "block"` instead of `Blocked by scripts/hooks/guard.mjs: …`. One single `timed out` on a very busy machine is no fault: the call can be repeated. The hook itself cannot run, and then it blocks everything on purpose. The agent cannot repair this, because its own tools are blocked too.

In your own terminal (**Mac**, or **sandbox** through `sbx exec -it loopsnap bash`), in the repo:

1. Look for the cause. Claude Code runs the hook through `/bin/sh`, which does not read your shell's settings (nvm):
   ```bash
   /bin/sh -c 'command -v node && node --version'
   echo '{}' | node scripts/hooks/guard.mjs; echo "exit $?"
   ```
2. Fix it:

   | Result | Repair |
   |---|---|
   | Both work here, but not in Claude Code (**Mac**) | Claude Code was started without your shell's PATH, for example from the Dock. Quit it, then run `nvm use` and `claude` in this terminal |
   | No `node` (**Mac**) | `nvm install`, `nvm use`, then start `claude` from the same terminal |
   | No `node`, or it works here but not in Claude Code (**sandbox**) | `scripts/agent/setup.sh --skip-tests` makes the link `/usr/local/bin/node` again |
   | The second command shows an error, an exit code other than 0, or does not end | The guard is broken. `git log -3 -- scripts/hooks` shows the last changes; go back to a commit where it works, or fix the file by hand |

3. Start Claude Code again and ask for something harmless, such as `git status`. In the sandbox, run `probe.mjs` too.

Do not remove `|| exit 2` or `onFailure` from `.claude/settings.json` to get going: without them, a broken hook lets everything through and nobody notices.

## Undo
Untick the rule from step 5, uninstall the App (GitHub → Settings → Applications), delete the Slack app (step 6), remove the sandbox with `sbx rm loopsnap`.

If the key may have leaked:
1. Suspend the App (GitHub → Settings → Applications → the App → Suspend). Do this first: do not count on a deleted key to end tokens that were already issued, which live up to an hour.
2. App settings → Credentials → Private keys → generate a new key and delete the old one.
3. Copy the new key as in step 3.2, repeat the `chmod`, delete `~/.config/loopsnap-agent/token.json` in the sandbox, and unsuspend the App.
4. Check the latest commits, branches, tags and releases of the repo.
