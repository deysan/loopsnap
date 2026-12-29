// `pnpm --filter backend motion:live-check`: see `live-check.ts` and docs/runbooks/motion-live-check.md.
import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { runLiveCheck } from './live-check.js';

try {
  await runLiveCheck(process.argv.slice(2), {
    dir: join(homedir(), 'loopsnap-live-check'),
    keyFile: join(homedir(), '.config', 'loopsnap-agent', 'fal-key'),
    env: process.env,
    fetch: globalThis.fetch,
    log: (line) => process.stdout.write(`${line}\n`),
    sleep,
    now: Date.now,
  });
} catch (error) {
  process.stderr.write(`live check: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
