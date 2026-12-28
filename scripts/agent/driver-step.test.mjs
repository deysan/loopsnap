import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { RUN_ID_VARIABLE } from './driver-step.mjs';

/** Neither call can do harm: a wrong number of arguments, and an empty message. */
describe.each([
  ['merge-pr.mjs', 'usage'],
  ['slack.mjs', 'the message on stdin is empty'],
])('%s as a command', (script, own) => {
  /** @param {string | undefined} value */
  const run = (value) => {
    const env = { ...process.env, [RUN_ID_VARIABLE]: value };
    if (value === undefined) delete env[RUN_ID_VARIABLE];
    const path = join(import.meta.dirname, script);
    return spawnSync(process.execPath, [path], { env, input: '', encoding: 'utf8' });
  };

  it('refuses inside a step of the ticket driver, before anything else', () => {
    const { status, stderr } = run('run-1');
    expect(status).toBe(1);
    expect(stderr).toContain('inside a step of the ticket driver');
    expect(stderr).not.toContain(own);
  });

  it('does its own work outside a step', () => {
    const { status, stderr } = run(undefined);
    expect(status).toBe(1);
    expect(stderr.toLowerCase()).toContain(own);
    expect(stderr).not.toContain('ticket driver');
  });
});
