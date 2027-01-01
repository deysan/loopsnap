import { existsSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { IMAGE as FFMPEG_IMAGE } from '../ci/install-ffmpeg.mjs';
import { findingsOf, proxyOptions, scanImages, TRIVY } from './scan.mjs';

const HOLE = {
  VulnerabilityID: 'CVE-2026-1',
  PkgName: 'tar',
  InstalledVersion: '7.5.1',
  FixedVersion: '7.5.2',
  Severity: 'HIGH',
  Title: 'writes outside its folder',
};

/** An answer of Trivy. @param {object[]} holes */
const answerWith = (...holes) =>
  JSON.stringify({
    Results: [
      { Class: 'os-pkgs', Packages: [{}] },
      { Class: 'lang-pkgs', Packages: [{}], Vulnerabilities: holes },
    ],
  });

/** @param {(args: string[]) => string} trivy @param {string[]} images */
async function scan(trivy, ...images) {
  /** @type {string[][]} */
  const calls = [];
  /** @type {string[]} */
  const lines = [];
  const passed = await scanImages(images, {
    docker: async (args) => {
      calls.push(args);
      return { stdout: args[0] === 'run' ? trivy(args) : '', stderr: '' };
    },
    env: {},
    log: (line) => void lines.push(line),
  });
  return { passed, calls, text: lines.join('\n') };
}

describe('scanImages', () => {
  it('passes when nothing has a fix', async () => {
    const { passed, text } = await scan(() => answerWith(), 'one', 'two');

    expect(passed).toBe(true);
    expect(text).toMatch(/^ok {6}one: .*\nok {6}two: /);
  });

  it('fails for a finding, names it, and still scans the next image', async () => {
    let runs = 0;
    const { passed, text } = await scan(
      () => (runs++ === 0 ? answerWith(HOLE) : answerWith()),
      'one',
      'two',
    );

    expect(passed).toBe(false);
    expect(text).toContain('FAILED  one: 1 with a fix');
    expect(text).toContain('HIGH CVE-2026-1 tar 7.5.1, fixed in 7.5.2: writes outside its folder');
    expect(text).toContain('ok      two');
  });

  it.each([
    ['nothing', ''],
    ['an empty object', '{}'],
    ['no results', '{"Results":[]}'],
    ['only Debian', '{"Results":[{"Class":"os-pkgs","Packages":[{}]}]}'],
    [
      'no packages of Node.js',
      '{"Results":[{"Class":"os-pkgs","Packages":[{}]},{"Class":"lang-pkgs","Packages":[]}]}',
    ],
  ])('fails when Trivy answers with %s', async (_, answer) => {
    const { passed, text } = await scan(() => answer, 'one');

    expect(passed).toBe(false);
    expect(text).toContain('FAILED  one');
  });

  it('fails when Trivy itself fails', async () => {
    const { passed, text } = await scan(() => {
      throw new Error('no data about holes');
    }, 'one');

    expect(passed).toBe(false);
    expect(text).toBe('FAILED  one: no data about holes');
  });

  it('gives Trivy the image as a file, never the Docker socket, and deletes the file', async () => {
    const { calls } = await scan(() => answerWith(), 'one');

    const [save = [], run = []] = calls;
    expect(save.slice(0, 2)).toEqual(['save', '--output']);
    expect(existsSync(save[2] ?? '')).toBe(false);
    expect(run).toContain(TRIVY);
    expect(run.join(' ')).not.toContain('docker.sock');
  });
});

describe('findingsOf', () => {
  it('finds nothing in an answer without holes', () => {
    expect(findingsOf(answerWith())).toEqual([]);
  });
});

describe('proxyOptions', () => {
  it('is empty on an ordinary machine', () => {
    expect(proxyOptions({ PATH: '/bin' })).toEqual([]);
  });

  it('passes the proxy and its certificate on', () => {
    const file = import.meta.filename;
    expect(
      proxyOptions({ HTTPS_PROXY: 'http://proxy:1', NO_PROXY: 'localhost', SSL_CERT_FILE: file }),
    ).toEqual([
      ...['--env', 'HTTPS_PROXY=http://proxy:1', '--env', 'NO_PROXY=localhost'],
      ...['--volume', `${file}:/etc/ssl/certs/ca-certificates.crt:ro`],
    ]);
  });
});

describe('the pinned images', () => {
  const dockerfile = readFileSync(new URL('../../Dockerfile', import.meta.url), 'utf8');

  it('takes ffmpeg from the image that our tests use', () => {
    // install-ffmpeg.test.mjs compares this one with the integration tests of the backend.
    expect(dockerfile).toContain(`FROM ${FFMPEG_IMAGE} AS ffmpeg`);
  });

  it('pins every image that is not a stage of its own by its content', () => {
    const lines = dockerfile.split('\n').filter((line) => line.startsWith('FROM '));
    const stages = new Set(lines.map((line) => line.split(' ').at(-1)));
    const images = lines.map((line) => line.split(' ')[1] ?? '').filter((one) => !stages.has(one));
    expect(images.length).toBeGreaterThan(0);
    for (const image of [...images, TRIVY]) expect(image).toMatch(/@sha256:[0-9a-f]{64}$/);
  });
});
