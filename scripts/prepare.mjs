// Root `prepare` script: installs the git hooks (lefthook) for local development,
// and skips cleanly where hooks make no sense or cannot be installed:
// CI, Docker builds without .git, and `pnpm install --prod` (no lefthook).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * @param {{ env: Record<string, string | undefined>, hasGit: boolean, lefthookBin: string | null }} input
 * @returns {string | null} why the hooks are not installed, or null to install them
 */
export function skipReason({ env, hasGit, lefthookBin }) {
  if (env.CI && env.CI !== '0' && env.CI !== 'false') return 'CI is set';
  if (!hasGit) return 'no .git in the repository root';
  if (!lefthookBin) return 'lefthook is not installed, e.g. after pnpm install --prod';
  return null;
}

/** @param {string} root */
function findLefthookBin(root) {
  try {
    const require = createRequire(join(root, 'package.json'));
    const manifestPath = require.resolve('lefthook/package.json');
    /** @type {{ bin: string | Record<string, string> }} */
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const bin = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin.lefthook;
    return bin ? join(dirname(manifestPath), bin) : null;
  } catch {
    return null;
  }
}

function main() {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const lefthookBin = findLefthookBin(root);
  // In a git worktree `.git` is a file, so check that it exists, not that it is a folder.
  const reason = skipReason({
    env: process.env,
    hasGit: existsSync(join(root, '.git')),
    lefthookBin,
  });
  if (reason || !lefthookBin) {
    process.stdout.write(`prepare: skipping git hooks (${reason})\n`);
    return;
  }
  // No shell: the same call works on macOS, Linux and Windows.
  const result = spawnSync(process.execPath, [lefthookBin, 'install'], {
    cwd: root,
    stdio: 'inherit',
  });
  process.exitCode = result.status ?? 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main();
}
