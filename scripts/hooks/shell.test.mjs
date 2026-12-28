import { describe, expect, it } from 'vitest';

import { expandBraces, parseShell, writeTargets } from './shell.mjs';

describe('parseShell', () => {
  it('splits simple commands and removes quotes', () => {
    expect(parseShell(`a 'b c' "d e"; f && g || h | i\nj`)).toEqual([
      { words: ['a', 'b c', 'd e'], redirects: [] },
      { words: ['f'], redirects: [] },
      { words: ['g'], redirects: [] },
      { words: ['h'], redirects: [] },
      { words: ['i'], redirects: [] },
      { words: ['j'], redirects: [] },
    ]);
  });

  it('collects redirect targets and ignores descriptor copies and inputs', () => {
    expect(parseShell('cmd 2>&1 >out.txt 2>> err.log &> all.log < in.txt >&2')).toEqual([
      { words: ['cmd'], redirects: ['out.txt', 'err.log', 'all.log'] },
    ]);
  });

  it('parses command substitutions, also inside double quotes, but not in single quotes', () => {
    expect(parseShell(`echo "x $(rm a) y" '$(rm b)'`)).toEqual([
      { words: ['echo', 'x $(rm a) y', '$(rm b)'], redirects: [] },
      { words: ['rm', 'a'], redirects: [] },
    ]);
  });

  it('skips heredoc bodies', () => {
    expect(parseShell(`cat <<'EOF' > notes.md\nrm -rf everything\nEOF\nls`)).toEqual([
      { words: ['cat'], redirects: ['notes.md'] },
      { words: ['ls'], redirects: [] },
    ]);
  });

  it('drops comments', () => {
    expect(parseShell('ls # rm -rf x')).toEqual([{ words: ['ls'], redirects: [] }]);
  });
});

describe('expandBraces', () => {
  it('expands groups, nested groups and leaves other braces alone', () => {
    expect(expandBraces('a/{b,c}.md')).toEqual(['a/b.md', 'a/c.md']);
    expect(expandBraces('{x,y{1,2}}')).toEqual(['x', 'y1', 'y2']);
    expect(expandBraces('{}')).toEqual(['{}']);
    expect(expandBraces('plain')).toEqual(['plain']);
  });

  it('stops at 64 results without expanding the rest', () => {
    const started = performance.now();
    expect(expandBraces('{a,b}'.repeat(40))).toHaveLength(64);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe('writeTargets', () => {
  /** @param {string} command */
  const at = (command) => writeTargets(command, '/r');

  it('finds the operands of writing commands', () => {
    expect(at('rm -rf a b')).toEqual(['/r/a', '/r/b']);
    expect(at('cp -r src dest')).toEqual(['/r/dest']);
    expect(at('cp -t dest a b')).toEqual(['/r/dest']);
    expect(at('git checkout main -- x')).toEqual(['/r/main', '/r/x']);
    expect(at('git -C sub restore y')).toEqual(['/r/sub/y']);
  });

  it('follows cd', () => {
    expect(at('cd sub && rm x')).toEqual(['/r/sub/x']);
  });

  it('returns nothing for read-only commands', () => {
    for (const command of [
      'ls -la',
      'cat a > /dev/null',
      'git status',
      'pnpm install',
      'grep -rn rm .',
    ]) {
      expect(at(command)).toEqual([]);
    }
  });

  it('counts every word when the targets are unknown', () => {
    expect(at('for f in a/*; do rm $f; done')).toContain('/r/a/*');
    expect(at(`node -e "fs.writeFileSync('a/b.md', '')"`)).toContain('/r/a/b.md');
  });
});
