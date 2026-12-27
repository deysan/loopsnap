// Writes one page about the factory from the records in docs/: what is in work, whether the quality
// gets better, and what a ticket costs. No server, no database, no JavaScript in the page.
//
// Usage: pnpm factory:dashboard   →   docs/factory/dashboard.html (git-ignored)
//        node scripts/factory/dashboard.mjs [docs folder] [page]
// Exit codes: 0 the page is written; 1 a record is malformed: every problem is on stderr as
// file:line, and an older page stays as it was.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { renderPage } from './dashboard/page.mjs';
import { readDocs } from './dashboard/read.mjs';
import { summarize } from './dashboard/summary.mjs';

/**
 * @param {string} docsDir
 * @param {string} page
 * @returns {number} the exit code
 */
function main(docsDir, page) {
  const { records, problems } = readDocs(docsDir);
  if (problems.length > 0) {
    for (const { file, line, message } of problems) console.error(`${file}:${line}: ${message}`);
    console.error('The page was not written. Fix the records above and run the command again.');
    return 1;
  }
  const summary = summarize(records);
  mkdirSync(dirname(page), { recursive: true });
  writeFileSync(page, renderPage(summary, new Date()));
  for (const notice of summary.notices) console.log(`Notice: ${notice}`);
  console.log(page);
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const docsDir = resolve(process.argv[2] ?? join(import.meta.dirname, '../../docs'));
  const page = resolve(process.argv[3] ?? join(docsDir, 'factory/dashboard.html'));
  process.exitCode = main(docsDir, page);
}
