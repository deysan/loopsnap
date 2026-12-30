// Puts the ffmpeg that the worker of Motion needs into a folder, for the end-to-end tests in CI: the
// runners have none, and the package of their Ubuntu is not pinned.
//
//   node scripts/ci/install-ffmpeg.mjs <folder>
//
// The program comes out of the image that the integration tests of the backend use, pinned by its
// content. It is static, so it runs outside the image, too. In GitHub Actions the folder is added to
// the PATH of the next steps. Only Node built-ins. Linux only, because the program is.
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The same as in apps/backend/test/support/ffmpeg-container.ts: a test compares them. */
export const IMAGE =
  'mwader/static-ffmpeg:7.1.1@sha256:11a44711684c0b9f754c047dcd64235b8b52deab251bd0e0a86f22faa160749c';

/** What the recipes of the backend use (`ffmpeg-recipes.ts`, `media-recipes.ts`). */
export const NEEDED = {
  encoders: ['gif', 'libx264', 'png', 'rawvideo'],
  filters: [
    ...['color', 'crop', 'drawbox', 'eq', 'format', 'fps', 'framestep', 'gblur', 'geq', 'loop'],
    ...['maskedmerge', 'overlay', 'palettegen', 'paletteuse', 'perspective', 'scale', 'setparams'],
    ...['setpts', 'setsar', 'split', 'trim', 'xfade', 'zoompan'],
  ],
};

/** Major and minor, or null, for example for a build from a branch. @param {string} output of `-version` */
export function versionOf(output) {
  const [, major, minor] = /^ffmpeg version n?(\d+)\.(\d+)/.exec(output) ?? [];
  return major === undefined ? null : { major: Number(major), minor: Number(minor) };
}

/**
 * Why this ffmpeg cannot make our loops. Empty when it can.
 * @param {(args: string[]) => string} ffmpeg runs it and returns its output
 * @returns {string[]}
 */
export function problemsOf(ffmpeg) {
  const problems = [];
  const version = versionOf(ffmpeg(['-version']));
  if (!version || version.major < 7 || (version.major === 7 && version.minor < 1)) {
    const found = version ? `${version.major}.${version.minor}` : 'an unknown version';
    problems.push(`Motion needs ffmpeg 7.1 or later, this is ${found}`);
  }
  for (const [kind, names] of Object.entries(NEEDED)) {
    // One per line: flags, name, description.
    const lines = ffmpeg(['-hide_banner', `-${kind}`]).split('\n');
    const known = new Set(lines.map((line) => line.trim().split(/\s+/)[1]));
    const missing = names.filter((name) => !known.has(name));
    if (missing.length > 0) problems.push(`it has no ${kind}: ${missing.join(', ')}`);
  }
  return problems;
}

/** @param {string} folder */
function install(folder) {
  const program = join(folder, 'ffmpeg');
  /** @param {string[]} args */
  const docker = (...args) =>
    execFileSync('docker', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
  mkdirSync(folder, { recursive: true });
  // Downloads the image when it is not here yet.
  const container = docker('create', '--quiet', IMAGE);
  try {
    docker('cp', `${container}:/ffmpeg`, program);
  } finally {
    docker('rm', container);
  }
  return program;
}

/** @param {string | undefined} target */
function main(target) {
  if (!target) throw new Error('usage: install-ffmpeg.mjs <folder>');
  const folder = resolve(target);
  const startedAt = Date.now();
  const program = install(folder);
  const problems = problemsOf((args) => execFileSync(program, args, { encoding: 'utf8' }));
  if (problems.length > 0) throw new Error(problems.join('; '));
  if (process.env.GITHUB_PATH) appendFileSync(process.env.GITHUB_PATH, `${folder}\n`);
  const seconds = ((Date.now() - startedAt) / 1000).toFixed(1);
  process.stdout.write(`${program} has everything that Motion needs (${seconds} s)\n`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    main(process.argv[2]);
  } catch (error) {
    process.stderr.write(`install-ffmpeg: ${error instanceof Error ? error.message : error}\n`);
    process.exitCode = 1;
  }
}
