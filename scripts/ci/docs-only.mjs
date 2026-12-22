// Does a PR change only documentation? The `changes` job in ci.yml uses the answer to skip `checks`
// (lint, types, tests, build, end-to-end), which cannot be affected by prose.
//
// Usage: GUARDS_BASE_REF=main node scripts/ci/docs-only.mjs   →   prints docs_only=true or false
// Only Node built-ins: the job runs it without `pnpm install`.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { diffChanges } from './guards.mjs';

/** @typedef {import('./guards.mjs').Change} Change */

/** Markdown at the root and in the documentation folders, and the pictures it shows. */
const DOCUMENTATION = [
  /^[^/]+\.md$/,
  /^(docs|\.claude|\.github)\/.+\.md$/,
  /^docs\/.+\.(png|jpe?g|gif|webp|svg)$/,
];

/** Read by code: the shipped tickets on the board decide which acceptance scenarios run. */
const READ_BY_CODE = new Set(['docs/progress.md']);

/**
 * True when every changed path (both paths of a rename) is documentation that no code reads.
 * An unknown path counts as code, and so does an empty diff: when in doubt, the checks run.
 * @param {Change[]} changes
 */
export function isDocsOnly(changes) {
  const paths = changes.flatMap((c) => (c.oldPath ? [c.oldPath, c.path] : [c.path]));
  return (
    paths.length > 0 &&
    paths.every((path) => !READ_BY_CODE.has(path) && DOCUMENTATION.some((rule) => rule.test(path)))
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const changes = diffChanges(`origin/${process.env.GUARDS_BASE_REF || 'main'}`);
  process.stdout.write(`docs_only=${isDocsOnly(changes)}\n`);
}
// T-F.2 probe
// T-F.2 probe, after the approval
