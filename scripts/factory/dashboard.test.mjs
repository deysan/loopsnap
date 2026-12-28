import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = join(import.meta.dirname, 'dashboard.mjs');

describe('the dashboard command', () => {
  let folder = '';
  let docs = '';
  let page = '';
  const run = () => spawnSync(process.execPath, [SCRIPT, docs], { encoding: 'utf8' });
  /** @param {string} name @param {string} from @param {string} to */
  const edit = (name, from, to) => {
    const path = join(docs, name);
    const text = readFileSync(path, 'utf8');
    expect(text).toContain(from);
    writeFileSync(path, text.replace(from, to));
  };

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'dashboard-'));
    docs = join(folder, 'docs');
    page = join(docs, 'factory/dashboard.html');
    cpSync(join(import.meta.dirname, 'dashboard/fixtures/docs'), docs, { recursive: true });
  });
  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  it('creates the folder, writes the page and prints its path', () => {
    const { status, stdout, stderr } = run();
    expect(stderr).toBe('');
    expect(status).toBe(0);
    expect(stdout).toBe(`${page}\n`);
    expect(readFileSync(page, 'utf8')).toMatch(/^<!doctype html>[^]*T-2\.2 Upload pipeline/);
  });

  it('prints the notices and still writes the page', () => {
    edit('tickets/EPIC-1-report.md', 'Rescue interventions: 1', 'Rescue interventions: 4');
    const { status, stdout } = run();
    expect(status).toBe(0);
    expect(stdout).toContain('Notice: Epic 1: rescue interventions are 1');
    expect(existsSync(page)).toBe(true);
  });

  it('names every malformed record of every file and leaves the older page as it was', () => {
    run();
    writeFileSync(page, 'older page');
    edit('agent-metrics.md', '0/0/1/0', '0/0/1');
    edit('agent-metrics.md', '| 3 (2 + 1) |', '| three |');
    edit('progress.md', '| Upload pipeline | todo |', '| Upload pipeline | doing |');
    edit('tickets/T-2.2.md', '| 2.5 |', '| long |');
    edit('tickets/EPIC-2-report.md', '- Rescue interventions: 0', '- Rescues: 0');
    const { status, stdout, stderr } = run();
    expect(status).toBe(1);
    expect(stdout).toBe('');
    expect(stderr.split('\n').map((line) => line.split(': ')[0])).toEqual([
      'docs/progress.md:10',
      'docs/agent-metrics.md:8',
      'docs/agent-metrics.md:9',
      'docs/tickets/EPIC-2-report.md:3',
      'docs/tickets/T-2.2.md:24',
      expect.stringContaining('The page was not written'),
      '',
    ]);
    expect(stderr).toContain('"Findings B/M/m/n" is "0/0/1", expected four numbers like 0/0/2/1');
    expect(readFileSync(page, 'utf8')).toBe('older page');
  });
});
