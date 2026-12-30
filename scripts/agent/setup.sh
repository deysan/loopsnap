#!/usr/bin/env bash
# Prepares the agent's Docker sandbox: from a fresh clone to green tests, without a question.
# Safe to run again: finished steps are skipped or repeated without harm.
#
#   scripts/agent/setup.sh                 tools, identity, dependencies, database, all tests
#   scripts/agent/setup.sh --skip-tests    the same without the test runs
#
# Runs only inside a sandbox, because it installs system packages and changes the global git config.
# How to make the sandbox and where the App's key goes: docs/runbooks/agent-identity.md.
set -euo pipefail

NVM_VERSION=v0.40.3

skip_tests=false
case "${1:-}" in
  '') ;;
  --skip-tests) skip_tests=true ;;
  *)
    echo 'usage: setup.sh [--skip-tests]' >&2
    exit 2
    ;;
esac

if [ "${IS_SANDBOX:-}" != 1 ]; then
  echo 'setup: this is not a Docker sandbox (IS_SANDBOX is not 1); nothing was changed' >&2
  exit 1
fi

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
identity="$HOME/.config/loopsnap-agent"
# Sourced before every command of the agent.
env_file="${CLAUDE_ENV_FILE:-/etc/sandbox-persistent.sh}"
cd "$root"

step() { printf '\n== %s\n' "$1"; }

# Adds a line to the environment file once.
persist() {
  touch "$env_file"
  grep -qxF -- "$1" "$env_file" || printf '%s\n' "$1" >> "$env_file"
}

apt_install() { sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -q "$@"; }

step 'System packages'
sudo apt-get update -q
apt_install libatomic1 # Node 26 needs it, the image does not have it
# For Motion. The tests run ffmpeg in a container of version 7.1, so an older one here is not tested.
apt_install ffmpeg
ffmpeg_version="$(ffmpeg -version | sed -n '1s/^ffmpeg version n\{0,1\}\([0-9][0-9.]*\).*/\1/p')"
if ! printf '%s\n' 7.1 "${ffmpeg_version:-0}" | sort -V -C; then
  echo "setup: Motion needs ffmpeg 7.1 or later, but $(command -v ffmpeg) is ${ffmpeg_version:-of an unknown version}" >&2
  exit 1
fi

step 'Node and pnpm'
# The image sets this variable, and nvm refuses to work with it.
unset NPM_CONFIG_PREFIX
persist 'unset NPM_CONFIG_PREFIX'
export NVM_DIR="$HOME/.nvm"
if [ ! -s "$NVM_DIR/nvm.sh" ]; then
  git clone --quiet --depth 1 --branch "$NVM_VERSION" https://github.com/nvm-sh/nvm.git "$NVM_DIR"
fi
# nvm is not written for `set -eu`. --no-use: do not look for a version while loading.
set +eu
. "$NVM_DIR/nvm.sh" --no-use
nvm install --no-progress "$(cat .nvmrc)"
installed=$?
set -eu
[ "$installed" -eq 0 ] || exit "$installed"
node_path="$(nvm which "$(cat .nvmrc)")" # on its own line, so that a failure stops the script
node_bin="$(dirname "$node_path")"
export PATH="$node_bin:$PATH"
# Only the folder, not nvm.sh: the file is sourced before every single command.
persist "export PATH=\"$node_bin:\$PATH\""
# Claude Code starts its hooks with /bin/sh, which never reads that file. Without this link the guard
# hook cannot start ("node: not found") and blocks every tool call.
sudo ln -sfn "$node_path" /usr/local/bin/node
pnpm_version="$(node -p "require('./package.json').packageManager.split('@')[1].split('+')[0]")"
if [ "$(cd / && pnpm --version 2> /dev/null || true)" != "$pnpm_version" ]; then
  npm install --global --no-fund --no-audit "pnpm@$pnpm_version"
fi

step "The agent's GitHub identity"
# A copy outside the checkout: git and gh keep working on any branch and in any worktree.
script="$HOME/.local/share/loopsnap-agent/github-app.mjs"
mkdir -p "$(dirname "$script")"
cp "$root/scripts/agent/github-app.mjs" "$script"
# The empty helper drops every helper configured before it.
git config --global --replace-all credential.https://github.com.helper ''
git config --global --add credential.https://github.com.helper "!node '$script' credential"
mkdir -p "$HOME/.local/bin"
# The sandbox sets a placeholder GH_TOKEN; the wrapper replaces it with the App's token.
cat > "$HOME/.local/bin/gh" << SH
#!/bin/sh
GH_TOKEN="\$(node '$script' token)" || exit 1
export GH_TOKEN
exec /usr/bin/gh "\$@"
SH
chmod 755 "$HOME/.local/bin/gh"
if [ -f "$identity/config.json" ] && [ -f "$identity/private-key.pem" ]; then
  # Commits under the bot's name; its numeric id is in the bot's public profile.
  slug="$(node "$script" slug)"
  id="$("$HOME/.local/bin/gh" api "/users/$slug%5Bbot%5D" --jq .id)"
  git config --global user.name "$slug[bot]"
  git config --global user.email "$id+$slug[bot]@users.noreply.github.com"
  echo "commits as $slug[bot]"
else
  echo "no config.json or private-key.pem in $identity: git push and gh will not work yet"
fi

step 'Dependencies and Chromium'
pnpm install --frozen-lockfile
# The image's repository can offer a libasound2-data that is newer than libasound2t64, and apt then
# refuses to install Chromium's libraries. Install both in one version first.
audio="$(dpkg-query -W -f='${Version}' libasound2t64 2> /dev/null || true)"
[ -n "$audio" ] || audio="$(apt-cache policy libasound2t64 | awk '/Candidate:/ { print $2 }')"
apt_install --allow-downgrades "libasound2t64=$audio" "libasound2-data=$audio"
pnpm --filter @repo/e2e exec playwright install-deps chromium
pnpm --filter @repo/e2e exec playwright install chromium

step 'Database'
# Development values from the example file; variables win over the root env file.
set -a
. ./.env.example
set +a
docker compose --env-file .env.example up -d --wait --wait-timeout 120
pnpm --filter backend db:migrate

if [ "$skip_tests" = false ]; then
  step 'Tests'
  pnpm test
  pnpm test:e2e
fi

step 'Done'
echo 'Check the isolation: node scripts/agent/probe.mjs'
