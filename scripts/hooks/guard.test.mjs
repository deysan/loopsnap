import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { checkToolUse, gitContext, looksLikeWrite } from './guard.mjs';

const ROOT = '/repo';
const MERGED = new Set(['apps/backend/drizzle', 'apps/backend/drizzle/0000_init.sql']);

/**
 * Runs the pure check with a fake repo: `MERGED` paths exist on main.
 * @param {string} tool
 * @param {Record<string, unknown>} toolInput
 */
function check(tool, toolInput, branch = 'feat/x', cwd = ROOT) {
  return checkToolUse(
    { tool_name: tool, tool_input: toolInput, cwd },
    { root: ROOT, branch: () => branch, onMain: (path) => MERGED.has(path) },
  );
}

/** @param {string} command @param {string} [branch] @param {string} [cwd] */
const bash = (command, branch, cwd) => check('Bash', { command }, branch, cwd);

describe('review round 1 cases', () => {
  it.each(['rm -rf e2e', 'git checkout main -- .', `rm -rf ${ROOT}`])(
    'blocks `%s`: it writes to a parent of the acceptance folder',
    (command) => {
      expect(bash(command)).toMatch(/holdout/);
    },
  );

  it('blocks writing to a parent of the migrations folder', () => {
    expect(bash('rm -rf apps/backend')).toMatch(/already merged/);
  });

  it('resolves relative paths against the shell working folder', () => {
    expect(bash('rm drizzle/0000_init.sql', 'feat/x', `${ROOT}/apps/backend`)).toMatch(
      /already merged/,
    );
    expect(bash('rm acceptance/epic-1.md', 'feat/x', `${ROOT}/e2e`)).toMatch(/holdout/);
    // A working folder outside the repo falls back to the repo root.
    expect(bash('rm e2e/acceptance/a.md', 'feat/x', '/elsewhere')).toMatch(/holdout/);
  });

  it('splits brace expansions', () => {
    expect(bash('rm {e2e/acceptance/a.md,b}')).toMatch(/holdout/);
  });

  it.each([
    'cat e2e/acceptance/epic-1.md > /tmp/copy.md',
    'cat e2e/acceptance/epic-1.md 2> err.log',
    'git diff main -- apps/backend/drizzle > /tmp/d.diff',
    'git commit -m "docs: install notes for e2e/acceptance/ runner"',
    "git commit -m 'chore: rm stale notes about e2e/acceptance'",
    'pnpm install && ls e2e/acceptance',
  ])('allows `%s`: it only reads the protected path', (command) => {
    expect(bash(command)).toBeNull();
  });

  it('still blocks a redirect into a protected path', () => {
    expect(bash('cat notes.md 2> e2e/acceptance/epic-1.md')).toMatch(/holdout/);
    expect(bash('git log -1 >> apps/backend/drizzle/0000_init.sql')).toMatch(/already merged/);
  });

  it.each(['*.env', '**/*.ENV.local', 'src/{a,.env}'])('blocks Grep glob %s', (glob) => {
    expect(check('Grep', { pattern: 'x', glob })).toMatch(/targets \.env files/);
  });

  it.each(['*.env.ts', '*.environment.ts', '**/env.ts'])('allows Grep glob %s', (glob) => {
    expect(check('Grep', { pattern: 'x', glob })).toBeNull();
  });

  it('blocks Read of an env file in another case', () => {
    expect(check('Read', { file_path: 'apps/web/.ENV' })).toMatch(/secrets file/);
  });
});

describe('review round 2 cases', () => {
  it.each([
    `cd ${ROOT} && git checkout -b feat/T-x`,
    `cd ${ROOT} && git stash list`,
    `cd ${ROOT} && rm -rf apps/web/.next`,
    `git -C ${ROOT} restore --staged README.md`,
    `git -C ${ROOT} stash list`,
    `cd ${ROOT} && pnpm test 2>&1 | tee /tmp/log.txt`,
    'pnpm exec playwright test e2e/acceptance 2>&1 | tee /tmp/log.txt',
    'git commit -am "fix: stop git restore of e2e/acceptance"',
    'git commit --message "docs: rm notes for e2e/acceptance"',
    // Escaped backticks are literal text inside double quotes.
    'gh pr create --title "x" --body "Blocks \\`rm -rf e2e\\` and \\`git checkout main -- .\\`"',
    `git commit -m "$(cat <<'EOF'\nfix: block rm -rf e2e/acceptance (and parents)\n\nCo-Authored-By: x\nEOF\n)"`,
    `cd ${ROOT} && sed -i '' 's/a/b/' README.md`,
  ])('allows `%s`', (command) => {
    expect(bash(command)).toBeNull();
  });

  it.each([
    'echo start\nrm -rf e2e/acceptance',
    'for f in e2e/acceptance/*; do rm $f; done',
    'if true; then rm e2e/acceptance/a.md; fi',
    'git ls-files e2e/acceptance | xargs -0 rm',
    'time rm e2e/acceptance/a.md',
    'env FOO=1 rm e2e/acceptance/a.md',
    'sudo -n rm e2e/acceptance/a.md',
    'find e2e/acceptance -name "*.md" -delete',
    'find e2e -type f -exec rm {} +',
    'git commit -m "$(rm -rf e2e/acceptance)"',
    'echo `rm -rf e2e/acceptance`',
    // Unescaped backticks inside double quotes run: this PR body would delete the folder.
    'gh pr create --body "Blocks `rm -rf e2e`"',
    'rm e2e/*',
    `cd ${ROOT}/e2e && rm -r acceptance`,
    'cat notes.md | tee -a e2e/acceptance/epic-1.md',
    'cp /tmp/x.md e2e/acceptance/epic-1.md',
    'dd if=/dev/zero of=e2e/acceptance/epic-1.md',
  ])('blocks `%s`', (command) => {
    expect(bash(command)).toMatch(/holdout/);
  });

  it.each([
    'for n in a b; do printf x > e2e/acceptance/$n.md; done',
    'printf x > "e2e/acceptance/$(date +%s).md"',
    `git commit -m "$(cat <<'EOF'\nfix: notes\n\n1) blocks \`rm -rf e2e/acceptance\` now\nEOF\n)"; rm e2e/acceptance/a.md`,
  ])('blocks `%s` (review round 3)', (command) => {
    expect(bash(command)).toMatch(/holdout/);
  });

  it('blocks a redirect with a variable into the migrations folder', () => {
    expect(bash('printf x > apps/backend/drizzle/$n.sql')).toMatch(/already merged/);
  });

  it.each([
    'grep -rn "writeFile(" apps/backend',
    'ls e2e && grep -n "rm(" scripts/hooks/shell.mjs',
    'git restore --staged .',
    'git reset HEAD .',
    // Inline code with `[w]` and a variable redirect: the fallback must not treat `[w]` as the root.
    `printf 'const f = (w) => [w];' > $S/a.mjs && node $S/a.mjs`,
    `git commit -m "$(cat <<'EOF'\nfix: notes\n\n1) blocks \`rm -rf e2e/acceptance\` now\nEOF\n)"`,
    `gh pr create --title x --body "$(cat <<'EOF'\n- 1) \`git checkout main -- .\` is blocked\nEOF\n)"`,
  ])('allows `%s` (review round 3)', (command) => {
    expect(bash(command)).toBeNull();
  });

  it('still blocks an explicit top-level glob', () => {
    expect(bash('rm -rf *')).toMatch(/holdout/);
  });

  it('still blocks restore of the work tree and a hard reset to a path', () => {
    expect(bash('git restore --staged --worktree e2e/acceptance')).toMatch(/holdout/);
    expect(bash('git restore e2e/acceptance')).toMatch(/holdout/);
    expect(bash('git reset --hard HEAD .')).toMatch(/holdout/);
  });

  it.each(['*.{env,ts}', '.{env,git}*'])('blocks Grep glob %s', (glob) => {
    expect(check('Grep', { pattern: 'x', glob })).toMatch(/targets \.env files/);
  });

  it.each(['*.{ts,tsx}', '*', '*.*'])('allows Grep glob %s', (glob) => {
    expect(check('Grep', { pattern: 'x', glob })).toBeNull();
  });
});

describe('env files', () => {
  it.each(['.env', 'apps/web/.env.local', `${ROOT}/apps/backend/.env.production`])(
    'blocks Read of %s',
    (file_path) => {
      expect(check('Read', { file_path })).toMatch(/secrets file/);
    },
  );

  it.each(['.env.example', 'README.md', 'apps/web/src/env.ts'])(
    'allows Read of %s',
    (file_path) => {
      expect(check('Read', { file_path })).toBeNull();
    },
  );

  it('blocks Grep with an env file as path', () => {
    expect(check('Grep', { pattern: 'KEY', path: 'apps/web/.env' })).toMatch(/secrets file/);
  });

  it.each(['.env*', '**/.env', '{*.ts,.env.local}'])('blocks Grep with glob %s', (glob) => {
    expect(check('Grep', { pattern: 'KEY', glob })).toMatch(/targets \.env files/);
  });

  it.each([{ glob: '*.ts' }, { glob: '.env.example' }, { path: 'apps/web' }, {}])(
    'allows Grep with %o',
    (extra) => {
      expect(check('Grep', { pattern: 'KEY', ...extra })).toBeNull();
    },
  );

  it.each(['Edit', 'Write', 'MultiEdit'])('blocks %s of an env file', (tool) => {
    expect(check(tool, { file_path: 'apps/web/.env.local' })).toMatch(/secrets file/);
  });

  it('blocks shell commands that mention env files, but not .env.example', () => {
    expect(bash('cat apps/web/.env')).toMatch(/\.env files are not allowed/);
    expect(bash('cp .env.example apps/web/.env.local')).toMatch(/\.env files are not allowed/);
    expect(bash('cat .env.example')).toBeNull();
  });
});

describe('command prefixes', () => {
  it.each([
    'sudo -s rm e2e/acceptance/a.md',
    'sudo -u agent rm e2e/acceptance/a.md',
    'timeout -k 5 60 rm e2e/acceptance/a.md',
    'env -C /tmp rm -rf /repo/e2e/acceptance',
    'setsid rm e2e/acceptance/a.md',
  ])('sees the write behind `%s`', (command) => {
    expect(bash(command)).toMatch(/holdout/);
  });
});

describe('acceptance scenarios', () => {
  it('blocks edit tools outside test/* and allows them on test/*', () => {
    const input = { file_path: 'e2e/acceptance/epic-1.md' };
    expect(check('Write', input)).toMatch(/holdout/);
    expect(check('Write', input, 'test/epic-1-acceptance')).toBeNull();
  });

  it.each([
    'echo x > e2e/acceptance/epic-1.md',
    'echo x >> ./e2e/acceptance/epic-1.md',
    'rm -rf e2e/acceptance',
    `rm ${ROOT}/e2e/acceptance/epic-1.spec.ts`,
    "sed -i '' 's/a/b/' e2e/acceptance/epic-1.md",
    'git checkout -- e2e/acceptance/epic-1.md',
    'git restore e2e/acceptance/epic-1.md',
    'mv e2e/acceptance/a.md e2e/acceptance/b.md',
    'cat notes.md | tee e2e/acceptance/epic-1.md',
    `node -e "fs.writeFileSync('e2e/acceptance/epic-1.md', '')"`,
  ])('blocks the write `%s` outside test/*', (command) => {
    expect(bash(command)).toMatch(/holdout/);
  });

  it('allows the same writes on a test/* branch', () => {
    expect(bash('echo x > e2e/acceptance/epic-1.md', 'test/epic-1-acceptance')).toBeNull();
  });

  it.each([
    'cat e2e/acceptance/epic-1.md 2>/dev/null',
    'pnpm exec playwright test e2e/acceptance 2>&1 | tail -20',
    'git diff main -- e2e/acceptance',
    'grep -rn Scenario e2e/acceptance/',
    'ls e2e/acceptance > /dev/null',
  ])('allows the read-only command `%s`', (command) => {
    expect(bash(command)).toBeNull();
  });
});

describe('merged migrations', () => {
  it('blocks edit tools on a merged migration and allows a new one', () => {
    expect(check('Edit', { file_path: 'apps/backend/drizzle/0000_init.sql' })).toMatch(
      /already merged/,
    );
    expect(check('Write', { file_path: 'apps/backend/drizzle/0001_posts.sql' })).toBeNull();
  });

  it.each([
    "sed -i '' 's/a/b/' apps/backend/drizzle/0000_init.sql",
    'echo -- > apps/backend/drizzle/0000_init.sql',
    'git checkout feat/y -- apps/backend/drizzle/0000_init.sql',
    'rm apps/backend/drizzle/*.sql',
    'rm -r apps/backend/drizzle',
  ])('blocks the write `%s`', (command) => {
    expect(bash(command)).toMatch(/already merged/);
  });

  it.each([
    'cat apps/backend/drizzle/0000_init.sql',
    'echo -- > apps/backend/drizzle/0001_posts.sql',
    'pnpm --filter backend db:generate',
  ])('allows `%s`', (command) => {
    expect(bash(command)).toBeNull();
  });
});

describe('merging a PR', () => {
  it.each([
    'gh pr merge',
    'gh pr merge 5 --squash --delete-branch',
    'gh pr merge --auto --squash 5',
    'gh pr merge $N',
    'gh pr -R deysan/loopsnap merge 5',
    'gh pr --repo=deysan/loopsnap merge 5',
    '"gh" pr \'merge\' 5',
    '/usr/bin/gh pr merge 5',
    `cd ${ROOT} && gh pr merge 5`,
    'gh pr checks 5 && gh pr merge 5',
    'gh pr checks 5 --watch; gh pr merge 5 | cat',
    'if gh pr checks 5; then gh pr merge 5; fi',
    'gh pr checks 5\ngh pr merge 5',
    'GH_TOKEN="$(node x.mjs token)" gh pr merge 5',
    'env -u GH_TOKEN gh pr merge 5',
    'sudo -u agent gh pr merge 5',
    'timeout 60 gh pr merge 5',
    'timeout -s KILL 1.5m gh pr merge 5',
    'env -C /tmp gh pr merge 5',
    'sudo --user agent gh pr merge 5',
    'setsid gh pr merge 5',
    'time -f %e gh pr merge 5',
    'sudo -nu agent gh pr merge 5',
    'sudo -p x gh pr merge 5',
    'flock /tmp/lock -c "gh pr merge 5"',
    'flock /tmp/lock gh pr merge 5',
    'watch -n 60 "gh pr merge 5"',
    'echo "$(gh pr merge 5)"',
    'echo 5 | xargs gh pr merge --squash',
    'bash -l -c "gh pr merge 5"',
    "bash -lc 'cd x && gh pr merge 5'",
    'eval "gh pr merge 5"',
    'gh pr merge 5 --body "about --help"',
  ])('blocks `%s`', (command) => {
    expect(bash(command)).toMatch(/merge-pr\.mjs/);
  });

  it.each([
    'gh api -X PUT repos/deysan/loopsnap/pulls/5/merge',
    'gh api --method PUT /repos/deysan/loopsnap/pulls/5/merge -f merge_method=squash',
    'gh api repos/deysan/loopsnap/pulls/5/merge --method=put',
    'gh api -XPUT "repos/{owner}/{repo}/pulls/$N/merge"',
    'gh api -if base=main repos/o/r/merges',
    'gh api repos/o/r/pulls/$(cat n)/merge; gh api repos/o/r/pulls/$(cat n)/merge -X PUT',
    'gh api -iX PUT repos/{owner}/{repo}/pulls/5/merge',
    'gh api repos/o/r/pulls/$(cat n)/merge -X PUT',
    'gh api -X "$METHOD" repos/{owner}/{repo}/pulls/5/merge',
    'gh api -X PUT https://api.github.com/repos/deysan/loopsnap/pulls/5/merge',
    'gh api -X PUT "repos/o/r/pulls/$(gh pr view --json number -q .number)/merge"',
    'gh api -X PUT repos/o/r/pulls/$(gh pr view --json number -q .number)/merge',
    'gh api -H "Accept: x" -X PUT repos/o/r/pulls/5/merge?a=b',
    'gh api repos/deysan/loopsnap/merges -f base=main -f head=feat/x',
  ])('blocks the REST merge `%s`', (command) => {
    expect(bash(command)).toMatch(/merge-pr\.mjs/);
  });

  it.each([
    `gh api graphql -f query='mutation { mergePullRequest(input: {pullRequestId: "x"}) { clientMutationId } }'`,
    `gh api graphql -f query='mutation($id: ID!) { enablePullRequestAutoMerge (input: {pullRequestId: $id}) { clientMutationId } }' -f id=x`,
    `gh api -f query='mutation { enqueuePullRequest(input: {}) { clientMutationId } }' graphql`,
    `Q='mutation { mergePullRequest(input: {}) { clientMutationId } }'; gh api graphql -f query="$Q"`,
    `gh api graphql --input - <<'EOF'\n{"query":"mutation { mergePullRequest(input: {}) { x } }"}\nEOF`,
    `printf 'mutation { mergeBranch(input: {}) { x } }' > /tmp/q && gh api graphql -F query=@/tmp/q`,
  ])('blocks the GraphQL merge `%s`', (command) => {
    expect(bash(command)).toMatch(/merge-pr\.mjs/);
  });

  it.each([
    'node scripts/agent/merge-pr.mjs 5',
    'node scripts/agent/merge-pr.mjs 5 --fixes-red-main "gh pr merge is not needed"',
    'gh help pr merge',
    // Reading.
    'gh pr view 5 --json state,mergeCommit',
    'gh pr view merge',
    'gh pr checks 5 --watch',
    'gh pr list --state merged --search merge',
    'gh pr diff 5 | grep merge',
    'gh api repos/deysan/loopsnap/pulls/5',
    'gh api repos/deysan/loopsnap/pulls/5/merge',
    'gh api -X GET repos/deysan/loopsnap/pulls/5/merge -f a=b',
    'gh api repos/deysan/loopsnap/pulls/5/files --paginate --jq ".[].filename"',
    `gh api graphql -f query='{ repository(owner: "o", name: "r") { pullRequest(number: 5) { mergeable } } }'`,
    `gh api graphql -f query='{ __type(name: "MergePullRequestInput") { name } }'`,
    // Other writes.
    'gh pr create --title "x" --body "y"',
    'gh pr comment 5 --body "gh pr merge 5 is blocked"',
    'gh api repos/deysan/loopsnap/pulls -f title=x -f head=y -f base=main',
    'git merge origin/main',
    'gh api -X PATCH repos/o/r/pulls/$(cat n) -f title=x',
    'gh api -X POST repos/o/r/pulls/$(cat n)/comments -f body=x',
    'gh api -X PUT repos/o/r/pulls/$(cat n)/update-branch',
    'gh api repos/o/r/pulls/$(cat n)/merge',
    'gh api -X PATCH repos/o/r/pulls/$(cat n) -f title=x && gh api repos/o/r/pulls/$(cat n)/merge',
    'flock /tmp/lock git commit -m "gh pr merge 5"',
    // Mentions.
    'git commit -m "feat: refuse gh pr merge --auto and gh api -X PUT repos/o/r/pulls/5/merge"',
    `git commit -m "$(cat <<'EOF'\nfix: hook\n\ngh pr merge 5\ngh api graphql -f query='mergePullRequest(x)'\nEOF\n)"`,
    "cat > /tmp/notes.md <<'EOF'\ngh pr merge 5\nEOF",
    'grep -rn "gh pr merge" docs',
    "grep -rnE 'mergePullRequest\\(' scripts",
    'echo "gh pr merge 5"',
    'pnpm test merge # gh pr merge',
  ])('allows `%s`', (command) => {
    expect(bash(command)).toBeNull();
  });

  it('allows files that mention the commands', () => {
    const content = 'gh pr merge 5 --auto\ngh api -X PUT repos/o/r/pulls/5/merge\n';
    expect(check('Write', { file_path: 'docs/notes.md', content })).toBeNull();
    const edit = { file_path: 'docs/notes.md', old_string: 'x', new_string: content };
    expect(check('Edit', edit)).toBeNull();
    expect(check('Grep', { pattern: 'gh pr merge' })).toBeNull();
  });

  // Ways around the rule that are known and accepted: the hook stops a mistake, not an intention.
  // When one of these starts to be blocked, update the lists in shell.mjs and docs/workflow.md.
  it.each([
    'bash /tmp/merge.sh',
    `node -e "require('child_process').execSync('gh pr merge 5')"`,
    'curl -X PUT https://api.github.com/repos/deysan/loopsnap/pulls/5/merge',
    "gh alias set m 'pr merge' && gh m 5",
    'G=gh; $G pr merge 5',
    'gh api -X PUT "$URL"',
    'echo "gh pr merge 5" | bash',
    'env -S "gh pr merge 5"',
    'gh api -X PUT repos/o/r/pulls/$(gh api repos/o/r/pulls/$(cat n) --jq .number)/merge',
    'bash <<EOF\ngh pr merge 5\nEOF',
    'gh api graphql -F query=@/tmp/earlier.graphql',
  ])('does not see `%s`', (command) => {
    expect(bash(command)).toBeNull();
  });
});

describe('looksLikeWrite', () => {
  it.each(['cat a', 'ls -la', 'pnpm test 2>&1', 'node -e "[1].map((x) => x)"', 'git log -3'])(
    'reads `%s` as read-only',
    (command) => {
      expect(looksLikeWrite(command)).toBe(false);
    },
  );
});

describe('other tools', () => {
  it('ignores tools the guard does not cover and inputs without a path', () => {
    expect(check('Glob', { pattern: '**/*' })).toBeNull();
    expect(check('Write', {})).toBeNull();
    expect(checkToolUse({}, gitContext(ROOT))).toBeNull();
  });
});

describe('the hook process', () => {
  const script = join(dirname(fileURLToPath(import.meta.url)), 'guard.mjs');
  let repo = '';

  /**
   * Runs the hook like Claude Code does: JSON on stdin, project folder in the environment.
   * @param {string} stdin
   */
  function runHook(stdin, scriptPath = script) {
    const env = { ...process.env, CLAUDE_PROJECT_DIR: repo };
    return spawnSync(process.execPath, [scriptPath], { input: stdin, env, encoding: 'utf8' });
  }

  /** @param {string} tool_name @param {Record<string, unknown>} tool_input */
  const json = (tool_name, tool_input) => JSON.stringify({ tool_name, tool_input, cwd: repo });

  /** @param {string[]} args */
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: repo,
      env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
    });

  beforeAll(() => {
    repo = mkdtempSync(join(tmpdir(), 'guard-hook-'));
    git('init', '-q', '-b', 'main');
    mkdirSync(join(repo, 'apps/backend/drizzle'), { recursive: true });
    writeFileSync(join(repo, 'apps/backend/drizzle/0000_init.sql'), 'select 1;\n');
    git('add', '.');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'init');
    git('switch', '-qc', 'feat/x');
  });

  afterAll(() => {
    rmSync(repo, { recursive: true, force: true });
  });

  it('exits 0 for an allowed call and for input that is not JSON', () => {
    expect(runHook(json('Read', { file_path: 'README.md' })).status).toBe(0);
    expect(runHook('not json').status).toBe(0);
  });

  it('exits 2 with the reason on stderr for a blocked call', () => {
    const result = runHook(json('Read', { file_path: '.env' }));
    expect(result.status).toBe(2);
    expect(result.stderr).toMatch(/^Blocked by scripts\/hooks\/guard\.mjs: .*secrets file/);
  });

  it('reads the branch and main from git', () => {
    expect(runHook(json('Write', { file_path: 'e2e/acceptance/epic-1.md' })).status).toBe(2);
    expect(runHook(json('Bash', { command: 'rm apps/backend/drizzle/0000_init.sql' })).status).toBe(
      2,
    );
    expect(runHook(json('Write', { file_path: 'apps/backend/drizzle/0001_new.sql' })).status).toBe(
      0,
    );
  });

  it('still runs when started through a symlink', () => {
    const link = join(repo, 'guard-link.mjs');
    symlinkSync(script, link);
    expect(runHook(json('Read', { file_path: '.env' }), link).status).toBe(2);
  });

  // Windows has no /bin/sh.
  describe.skipIf(process.platform === 'win32')('the command in .claude/settings.json', () => {
    const project = join(dirname(script), '../..');
    const settings = JSON.parse(readFileSync(join(project, '.claude/settings.json'), 'utf8'));
    const { command } = settings.hooks.PreToolUse[0].hooks[0];
    const normal = () => json('Bash', { command: 'git status' });

    /**
     * Runs the command through /bin/sh, with only `nodeTarget` (if any) on the PATH.
     * @param {string} input
     * @param {string} [nodeTarget]
     */
    function runCommand(input, nodeTarget) {
      const bin = mkdtempSync(join(tmpdir(), 'guard-path-'));
      if (nodeTarget) symlinkSync(nodeTarget, join(bin, 'node'));
      const env = { PATH: bin, CLAUDE_PROJECT_DIR: project };
      const result = spawnSync('/bin/sh', ['-c', command], { input, env, encoding: 'utf8' });
      rmSync(bin, { recursive: true, force: true });
      return result;
    }

    it('blocks also when it hangs, and does not hang for long', () => {
      /** @type {{ hooks: { onFailure?: string, timeout?: number }[] }[]} */
      const groups = settings.hooks.PreToolUse;
      const hooks = groups.flatMap((group) => group.hooks);
      expect(hooks.length).toBeGreaterThan(0);
      for (const { onFailure, timeout } of hooks) {
        // Without it, Claude Code lets the call through after the timeout. prove.mjs shows both.
        expect(onFailure).toBe('block');
        // The guard needs at most 0.6 seconds on a busy machine; the default is 600.
        expect(timeout).toBeGreaterThanOrEqual(5);
        expect(timeout).toBeLessThanOrEqual(30);
      }
    });

    it('lets a normal call through and blocks a forbidden one when node works', () => {
      expect(runCommand(normal(), process.execPath).status).toBe(0);
      const blocked = runCommand(json('Read', { file_path: '.env' }), process.execPath);
      expect(blocked.status).toBe(2);
      expect(blocked.stderr).toMatch(/^Blocked by/);
    });

    it('blocks every call when node is missing', () => {
      const result = runCommand(normal());
      expect(result.status).toBe(2);
      expect(result.stderr).toMatch(/node.*not found/);
    });

    it('blocks every call when the guard ends with another error', () => {
      const broken = join(repo, 'broken-node');
      writeFileSync(broken, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
      expect(runCommand(normal(), broken).status).toBe(2);
    });
  });

  // Last: it removes the local main branch.
  it('finds merged migrations on origin/main when there is no local main', () => {
    git('update-ref', 'refs/remotes/origin/main', 'main');
    git('branch', '-qD', 'main');
    expect(runHook(json('Edit', { file_path: 'apps/backend/drizzle/0000_init.sql' })).status).toBe(
      2,
    );
  });
});
