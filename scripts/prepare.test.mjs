import { describe, expect, it } from 'vitest';

import { skipReason } from './prepare.mjs';

const local = { env: {}, hasGit: true, lefthookBin: '/repo/node_modules/lefthook/bin/index.js' };

describe('skipReason', () => {
  it('installs hooks in a local clone', () => {
    expect(skipReason(local)).toBeNull();
  });

  it('skips in CI', () => {
    expect(skipReason({ ...local, env: { CI: 'true' } })).toMatch(/CI/);
  });

  it.each(['0', 'false'])('installs hooks when CI=%s', (value) => {
    expect(skipReason({ ...local, env: { CI: value } })).toBeNull();
  });

  it('skips without .git (Docker build context)', () => {
    expect(skipReason({ ...local, hasGit: false })).toMatch(/\.git/);
  });

  it('skips when lefthook is not installed (pnpm install --prod)', () => {
    expect(skipReason({ ...local, lefthookBin: null })).toMatch(/lefthook/);
  });
});
