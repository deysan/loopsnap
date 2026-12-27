// Which paths have an owner in .github/CODEOWNERS, so that a PR which changes them waits for the human.
//
// CODEOWNERS patterns follow the rules of .gitignore (GitHub excludes only `!`, `[ ]` and `\#`), so
// git itself decides which pattern matches, in an empty repository without ignore files of its own.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * The rules of a CODEOWNERS file: each pattern with its owners.
 * @param {string} codeowners the file's text
 */
export function parseOwners(codeowners) {
  return codeowners
    .split('\n')
    .filter((line) => line.trim() !== '' && !line.startsWith('#'))
    .map((line) => {
      const [pattern = '', ...owners] = line.trim().split(/\s+/);
      return { pattern, owners };
    });
}

/**
 * The paths that some pattern matches. A pattern without an owner counts too, which is stricter than
 * GitHub; owners.test.mjs makes sure that there is none.
 * @param {string[]} paths
 * @param {string} codeowners
 * @returns {string[]}
 */
export function ownedPaths(paths, codeowners) {
  if (paths.length === 0) return [];
  const env = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  const repo = mkdtempSync(join(tmpdir(), 'owners-'));
  try {
    execFileSync('git', ['init', '-q', repo], { env });
    const patterns = parseOwners(codeowners).map(({ pattern }) => pattern);
    writeFileSync(join(repo, 'patterns'), `${patterns.join('\n')}\n`);
    const options = ['-c', 'core.excludesFile=patterns'];
    const { status, stdout } = spawnSync(
      'git',
      [...options, 'check-ignore', '--no-index', '--stdin', '-z'],
      { cwd: repo, env, input: paths.join('\0'), encoding: 'utf8' },
    );
    // 0: some path matches, 1: none does.
    if (status !== 0 && status !== 1) throw new Error(`git check-ignore ended with ${status}`);
    return stdout.split('\0').filter(Boolean);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
}
