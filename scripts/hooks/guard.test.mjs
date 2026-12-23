import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { checkToolUse, gitContext, looksLikeWrite } from './guard.mjs';

const ROOT = '/repo';
const MERGED = new Set(['apps/backend/drizzle', 'apps/backend/drizzle/0000_init.sql']);

/** Runs the pure check with a fake repo: `MERGED` paths exist on main. */
function check(tool, toolInput, branch = 'feat/x', cwd = ROOT) {
  return checkToolUse(
    { tool_name: tool, tool_input: toolInput, cwd },
    { root: ROOT, branch: () => branch, onMain: (path) => MERGED.has(path) },
  );
}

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

// Commands the guard blocked by mistake in T-F.2, T-8.1 and T-8.2 (shortened): each one only reads or
// runs the scenarios and writes its logs to a temporary folder named by a variable.
describe('variables in shell commands', () => {
  it.each([
    [
      'logs named by a loop variable, then a diff of the scenarios',
      `cd ${ROOT}; set -a; . ./.env.example; set +a
S=/tmp/pad
for x in lint test; do pnpm $x > $S/$x.log 2>&1; echo "$x exit $?"; tail -8 $S/$x.log; done
git diff origin/main...HEAD --stat -- e2e/acceptance`,
    ],
    [
      'a source file replaced for one e2e run',
      `cd ${ROOT}; S=/tmp/pad; mkdir -p $S; H=apps/web/src/use-like-post.ts; cp $H $S/stub.ts
trap 'cp $S/stub.ts $H' EXIT
cat > $H <<'E'
const scope = { id: \`like:\${postId}\` };
E
(pnpm test:e2e --project acceptance > $S/e2e.log 2>&1; echo "e2e exit $?" >> $S/e2e.log) &
wait
for l in unit e2e; do echo "== $l"; tail -40 $S/$l.log; done`,
    ],
    [
      'parallel checks, then a diff of the scenarios',
      `cd ${ROOT}; S=/tmp/pad
sed -i 's/^Status: .*/Status: verifying/' docs/tickets/T-8.2.md
(pnpm format:check > $S/f 2>&1; echo "format exit $?" >> $S/f) &
wait; tail -n 3 $S/f
echo "acceptance diff: [$(git diff --name-only origin/main...HEAD -- e2e/acceptance)]"`,
    ],
    [
      'an e2e run in a fresh clone',
      `S=/tmp/pad; cd $S/fresh/repo
HOME=$S/fresh/home pnpm test:e2e > $S/e2e.txt 2>&1; echo "e2e exit $?"`,
    ],
    ['relative logs after a cd to a variable', 'S=/tmp/pad; cd $S; ls e2e/acceptance > list.txt'],
    ['a quoted value and braces', 'S="/tmp/pad"\nls e2e/acceptance > "${S}/list.txt"'],
  ])('allows %s', (_name, command) => {
    expect(bash(command)).toBeNull();
  });

  it.each([
    // The value is known and leads to the scenarios.
    'D=e2e/acceptance; rm -rf $D',
    'D=e2e; cd $D; rm -rf acceptance',
    `R=${ROOT}; echo x > $R/e2e/acceptance/a.md`,
    // The value is not certain, so every word counts.
    'ls e2e/acceptance > $S/list.txt',
    'S=/tmp/pad; S=e2e/acceptance; rm $S/a.md',
    'S=/tmp/pad; for S in e2e/acceptance/*; do rm $S; done',
    'S=/tmp/pad; ls e2e/acceptance | while read -r S; do rm $S; done',
    'S=/tmp/pad; echo ${S:=x}; ls e2e/acceptance > $S/list',
    'rm $S/a.md; S=/tmp/pad; ls e2e/acceptance',
    'false && S=/tmp/pad; ls e2e/acceptance > $S/list',
    '(S=/tmp/pad); ls e2e/acceptance > $S/list',
    'if false\nthen\nS=/tmp/pad\nfi\nls e2e/acceptance > $S/list',
    'S=/tmp/pad ls e2e/acceptance > $S/list',
    'S="/tmp/pad e2e/acceptance"; rm -r $S',
    'S=/tmp/pad; rm $SX/a.md e2e/acceptance/a.md',
    // A `cd` to a variable may fail, or run in a subshell or a pipe: the old folder counts too.
    'S=/tmp/x; (cd $S; ls); rm -rf e2e/acceptance',
    'S=/tmp/x; cd $S || true; rm -rf e2e/acceptance',
    'S=/tmp/x; N=$(cd $S; ls); rm -rf e2e/acceptance',
    'S=/tmp/x; N="$(cd $S; ls)"; rm -rf e2e/acceptance',
    'S=/tmp/x; cd $S | cat; rm -rf e2e/acceptance',
    'S=/tmp/x; pushd $S; ls; popd; rm -rf e2e/acceptance',
    'S=/tmp/x; cd $S; rm -rf e2e',
    'S=/tmp/x; cd $S; echo x > e2e/acceptance/a.md',
    'S=/tmp/x; cd $S; git restore e2e/acceptance',
    'S=/tmp/x; cd $S; ls e2e/acceptance | xargs rm',
    'S=/tmp/x; T=/tmp/y; cd $S; cd $T; rm -rf e2e',
    'S=/tmp/x; (cd $S); cd e2e; rm -rf acceptance',
    'D=e2e; (cd $D; ls); ls e2e | xargs rm -rf',
    // Even a literal `cd` may not have moved the shell.
    'D=e2e; (cd apps; ls); rm -rf $D',
    'D=e2e/acceptance; pushd ..; ls; popd; echo x > $D/a.md',
    'D=e2e; cd apps | cat; cd $D; rm -rf acceptance',
    'D=e2e; (cd apps; ls); git -C $D restore acceptance',
    // Writers whose destination is not the last word, or is not in the command at all.
    "S=/tmp/x; find $S -name '*.md' -exec cp {} e2e/acceptance/ \\;",
    'S=/tmp/x; find $S -type f -exec mv -t e2e/acceptance {} +',
    'S=/tmp/x; git diff HEAD~1 -- e2e/acceptance > $S/p.diff; git apply -R $S/p.diff',
    'S=/tmp/x; git apply --directory=e2e/acceptance $S/p.diff',
    'S=/tmp/x; cp -rt e2e/acceptance $S/a.md',
    'S=/tmp/x; install -Dt e2e/acceptance $S/a.md',
    'S=/tmp/x; ln -st e2e/acceptance $S/a.md',
    'S=/tmp/x; cp --target-directory=e2e/acceptance $S/a.md',
    'S=/tmp/x; mv --target-directory=e2e/acceptance $S/a.md',
    'S=/tmp/x; rsync -r -t $S/ e2e/acceptance/',
    'S=/tmp/x; rsync -a --remove-source-files e2e/acceptance/ $S/',
    // Programs the parser cannot read: their words still count when a variable is followed.
    'S=/tmp/x; bash -c "rm -rf e2e/acceptance" > $S/log 2>&1',
    "for n in a b; do bash -c 'rm -rf e2e/acceptance' > /tmp/$n.log; done",
    'S=/tmp/x; eval "rm -rf e2e/acceptance" > $S/log',
    "S=/tmp/x; trap 'rm -rf e2e/acceptance' EXIT; ls > $S/log",
    "S=/tmp/x; ls e2e/acceptance/* > $S/l; xargs -I{} sh -c 'rm {}' < $S/l",
    'S=/tmp/x; ls e2e/acceptance/* > $S/l; xargs pnpm exec prettier --write < $S/l',
    'S=/tmp/x; pnpm exec prettier --write e2e/acceptance > $S/log',
    'S=/tmp/x; for f in e2e/acceptance/*; do pnpm exec prettier --write $f > $S/log; done',
    'S=/tmp/x; for f in $(ls e2e/acceptance); do npx rimraf $f > $S/log; done',
    'S=/tmp/x; npx rimraf e2e/acceptance > $S/log',
    'S=/tmp/x; patch e2e/acceptance/a.md < $S/p > $S/log',
    'S=/tmp/x; tar -x -C e2e/acceptance -f $S/a.tar > $S/log',
    `S=/tmp/x; python3 -c "import shutil; shutil.rmtree('e2e/acceptance')" > $S/log`,
    `(cd apps; ls); for n in a b; do bash -c 'rm -rf e2e/acceptance' > /tmp/$n.log; done`,
    // The targets arrive through a pipe or a file.
    'S=/tmp/x; git diff HEAD~1 -- e2e/acceptance | patch -R -p1 > $S/log',
    'S=/tmp/x; git diff HEAD~1 -- e2e/acceptance > $S/p; patch -R -p1 < $S/p',
    'S=/tmp/x; git diff HEAD~1 -- e2e/acceptance > $S/p; patch -R -p1 -i $S/p',
    "S=/tmp/x; echo 'rm -rf e2e/acceptance' | bash > $S/log",
    "S=/tmp/x; printf 'rm -rf e2e/acceptance' > $S/r.sh; bash $S/r.sh",
    'S=/tmp/x; echo "rmSync(1, e2e/acceptance)" > $S/r.mjs; node $S/r.mjs',
    'S=/tmp/x; ls e2e/acceptance/*.md | xargs npx prettier --write test > $S/log',
    'S=/tmp/x; ls e2e/acceptance/*.md | xargs -n 1 npx rimraf file > $S/log',
    // The targets are the output of an unquoted substitution.
    'S=/tmp/x; pnpm exec prettier --write $(git ls-files e2e/acceptance) > $S/log 2>&1',
    "S=/tmp/x; pnpm exec eslint --fix $(find e2e -name '*.ts') > $S/lint.log 2>&1",
    'S=/tmp/x; pnpm exec prettier --write `git ls-files e2e/acceptance` > $S/log',
    'for n in a; do pnpm exec prettier --write $(git ls-files e2e/acceptance) > /tmp/$n.log; done',
    'S=/tmp/x; sed -i s/a/b/ $(git ls-files e2e/acceptance) > $S/log',
    'S=/tmp/x; rm -f $(ls e2e/acceptance/*.md) 2> $S/err',
    'S=/tmp/x; cp $S/a.md $(ls e2e/acceptance/a.md)',
    'S=/tmp/x; git checkout main -- $(git ls-files e2e/acceptance) > $S/log',
    'S=/tmp/x; echo x > $(ls e2e/acceptance/a.md) 2> $S/err',
    // Commands that usually read, with an option that writes.
    'S=/tmp/x; git diff HEAD~1 --output=e2e/acceptance/a.md > $S/log',
    'S=/tmp/x; git log --output e2e/acceptance/a.md; rm $S/a',
    'S=/tmp/x; tree -o e2e/acceptance/a.md apps; rm $S/a',
    "S=/tmp/x; sed -n 'w e2e/acceptance/a.md' $S/x > $S/log",
    'S=/tmp/x; dd if=a of=$S/a; bash -c "rm -rf e2e/acceptance"',
    'S=/tmp/x; for f in a; do f=e2e/acceptance; pnpm dlx rimraf $f > $S/log; done',
    'S=/tmp/x; cd e2e/acceptance; git clean -fdx > $S/log',
    // Text we cannot see may set the variable.
    'S=/tmp/x; eval "$(cat f)"; ls e2e/acceptance; rm $S/a',
    'S=/tmp/x; export $(cat f | xargs); ls e2e/acceptance; rm $S/a',
    // The shell sets these names itself.
    'REPLY=/tmp/x; ls e2e/acceptance/* | while read -r; do rm $REPLY; done',
    'PWD=/tmp/x; cd e2e/acceptance; rm $PWD/a.md',
    'OLDPWD=/tmp/x; ls e2e/acceptance; cd /; rm $OLDPWD/a.md',
    // The end of the path is unknown: only a redirect into a folder elsewhere is clear.
    'for f in "a e2e/acceptance/a.md"; do rm /tmp/$f; done',
    'for f in ../repo/e2e/acceptance/a.md; do echo x > /tmp/$f; done',
    'ls e2e/acceptance; for f in a b; do echo x > /$f; done',
    `for f in e2e/acceptance/a.md; do echo x > ${ROOT}/$f; done`,
  ])('blocks `%s`', (command) => {
    expect(bash(command)).toMatch(/holdout/);
  });

  it.each([
    "find apps/web -name '*.ts' -exec sed -i s/a/b/ {} +; git status --short e2e/acceptance",
    "find apps/web/src -name '*.ts' -exec sed -i s/a/b/ {} + && pnpm --filter e2e lint",
    "find apps -name '*.sh' -exec bash -n {} \\;; ls e2e/acceptance",
    'ls scripts/*.sh | xargs bash -n; ls e2e/acceptance',
    'git apply --check /tmp/p.diff; ls e2e/acceptance',
    'git clean -fdn; ls e2e/acceptance',
    "S=/tmp/x; sed -n '1,5p' e2e/acceptance/epic-1.md > $S/head.txt",
    'S=/tmp/x; ls e2e/acceptance | xargs -n 1 echo > $S/list.txt',
    'S=/tmp/x; echo $(git ls-files e2e/acceptance) > $S/list.txt',
    'S=/tmp/x; N=$(ls e2e/acceptance | wc -l); echo "$N" > $S/count.txt',
  ])('allows `%s`', (command) => {
    expect(bash(command)).toBeNull();
  });

  it('allows cleaning the root from a folder inside it', () => {
    expect(bash(`cd ${ROOT} && git clean -fd`, 'feat/x', `${ROOT}/apps/web`)).toBeNull();
    expect(bash(`cd ${ROOT}/ && git clean -fd`)).toBeNull();
  });

  it('blocks a command with too many possible folders, fast', () => {
    const names = Array.from({ length: 34 }, (_, i) => `V${i}`);
    const command = [
      ...names.map((n) => `${n}=folder-${n.toLowerCase()}`),
      ...names.map((n) => `cd $${n}`),
      'ls',
    ];
    const started = performance.now();
    expect(bash(command.join('; '))).toMatch(/holdout/);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('still protects merged migrations behind a known variable', () => {
    expect(
      bash('S=/tmp/x; pnpm exec prettier --write $(ls apps/backend/drizzle/*) > $S/log'),
    ).toMatch(/already merged/);
    expect(bash('S=/tmp/x; find $S -name "*.sql" -exec cp {} apps/backend/drizzle/ \\;')).toMatch(
      /already merged/,
    );
    expect(bash('M=apps/backend/drizzle; rm $M/0000_init.sql')).toMatch(/already merged/);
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

  /** Runs the hook like Claude Code does: JSON on stdin, project folder in the environment. */
  function runHook(stdin, scriptPath = script) {
    const env = { ...process.env, CLAUDE_PROJECT_DIR: repo };
    return spawnSync(process.execPath, [scriptPath], { input: stdin, env, encoding: 'utf8' });
  }

  const json = (tool_name, tool_input) => JSON.stringify({ tool_name, tool_input, cwd: repo });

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

  // Last: it removes the local main branch.
  it('finds merged migrations on origin/main when there is no local main', () => {
    git('update-ref', 'refs/remotes/origin/main', 'main');
    git('branch', '-qD', 'main');
    expect(runHook(json('Edit', { file_path: 'apps/backend/drizzle/0000_init.sql' })).status).toBe(
      2,
    );
  });
});
