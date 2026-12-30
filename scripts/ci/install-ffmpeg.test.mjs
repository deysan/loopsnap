import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { IMAGE, NEEDED, problemsOf, versionOf } from './install-ffmpeg.mjs';

/** @param {string} version @param {string[]} [without] */
const ffmpeg =
  (version, without = []) =>
  (/** @type {string[]} */ args) => {
    if (args.includes('-version')) return `ffmpeg version ${version} Copyright (c)\n`;
    const names = args.includes('-filters') ? NEEDED.filters : NEEDED.encoders;
    const list = names.filter((name) => !without.includes(name));
    return `List:\n${list.map((name) => ` ..C ${name}  V->V  Not xfade2.`).join('\n')}\n`;
  };

describe('install-ffmpeg', () => {
  it('uses the image of the integration tests', () => {
    const file = new URL('../../apps/backend/test/support/ffmpeg-container.ts', import.meta.url);
    expect(readFileSync(file, 'utf8')).toContain(`'${IMAGE}'`);
  });

  it('reads the version of a release and of a package', () => {
    expect(versionOf('ffmpeg version 7.1.6-0+deb13u1 Copyright')).toEqual({ major: 7, minor: 1 });
    expect(versionOf('ffmpeg version n8.0 Copyright')).toEqual({ major: 8, minor: 0 });
    expect(versionOf('ffmpeg version N-118193-g5f38c82536 Copyright')).toBeNull();
  });

  it.each(['7.1.1', '7.10', '8.0'])('accepts version %s with everything in it', (version) => {
    expect(problemsOf(ffmpeg(version))).toEqual([]);
  });

  it.each(['6.1.1', '7.0.2', 'N-118193-g5f38c82536'])('refuses version %s', (version) => {
    expect(problemsOf(ffmpeg(version))).toEqual([expect.stringContaining('needs ffmpeg 7.1')]);
  });

  it('names what is missing', () => {
    expect(problemsOf(ffmpeg('7.1.1', ['libx264', 'xfade', 'geq']))).toEqual([
      'it has no encoders: libx264',
      'it has no filters: geq, xfade',
    ]);
  });
});
