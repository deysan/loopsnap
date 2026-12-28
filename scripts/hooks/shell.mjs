// A small, conservative reader of shell commands for the guard hook: which paths may a command write,
// and does it merge a pull request?
//
// It is not a shell. It knows enough to follow what agents usually type: quotes, `;`, `&&`, `||`,
// pipes, newlines, subshells, `$(…)` (also inside double quotes), heredocs, redirects, `cd`, command
// prefixes (`sudo`, `env`, `time`, `do`, `then`, …), `xargs`, `find -delete/-exec` and git options.
// When it cannot tell the targets (a variable, `xargs`, `find -exec`, a Node `fs` write), it treats
// every word of the command as a possible target, erring towards "writes".
//
// Known gaps (CI still catches the result): a `cd` inside a subshell `( … )` stays in effect after
// it, and `popd` is not followed; commands run from script files are not read.
import { isAbsolute, resolve } from 'node:path';

/** @typedef {{ words: string[], redirects: string[] }} SimpleCommand */

/**
 * Index of the `)` that closes the `(` at `open`, or the end of the text. Parentheses inside
 * single quotes and heredoc bodies (`1)` in a commit message) do not count.
 * @param {string} text
 * @param {number} open
 */
function matchParen(text, open) {
  let depth = 0;
  /** @type {string[]} */
  const heredocs = [];
  for (let i = open; i < text.length; i += 1) {
    const c = text[i];
    if (c === "'") {
      const end = text.indexOf("'", i + 1);
      i = end === -1 ? text.length : end;
    } else if (c === '<' && text.startsWith('<<', i) && text[i + 2] !== '<') {
      const match = /^<<-?[ \t]*([^\s;&|<>()]+)/.exec(text.slice(i));
      if (match) {
        heredocs.push((match[1] ?? '').replace(/['"\\]/g, ''));
        i += match[0].length - 1;
      }
    } else if (c === '\n' && heredocs.length) {
      // Skip the bodies up to their delimiter lines.
      for (const delimiter of heredocs.splice(0)) {
        while (i < text.length) {
          const eol = text.indexOf('\n', i + 1);
          const line = text.slice(i + 1, eol === -1 ? text.length : eol);
          i = eol === -1 ? text.length : eol;
          if (line.replace(/^\t+/, '') === delimiter) break;
        }
      }
    } else if (c === '(') {
      depth += 1;
    } else if (c === ')') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return text.length;
}

/**
 * Splits a command line into simple commands: their words (quotes removed) and redirect targets.
 * Command substitutions become simple commands of their own. Heredoc bodies are skipped.
 * @param {string} text
 * @returns {SimpleCommand[]}
 */
export function parseShell(text) {
  /** @type {SimpleCommand[]} */
  const commands = [];
  /** @type {SimpleCommand[]} */
  const nested = [];
  /** @type {string[]} */
  let words = [];
  /** @type {string[]} */
  let redirects = [];
  /** @type {string | null} */
  let word = null;
  /** @type {false | 'file' | 'dup' | 'input'} what the next word is for */
  let pending = false;
  /** @type {string[]} */
  const heredocs = [];

  const finishWord = () => {
    if (word === null) return;
    const isFile = pending === 'file' || (pending === 'dup' && !/^(\d+|-)$/.test(word));
    if (isFile && word !== '/dev/null') redirects.push(word);
    else if (!pending) words.push(word);
    pending = false;
    word = null;
  };
  const finishCommand = () => {
    finishWord();
    if (words.length || redirects.length) commands.push({ words, redirects });
    words = [];
    redirects = [];
    pending = false;
  };
  /** @param {string} part */
  const append = (part) => {
    word = (word ?? '') + part;
  };

  let i = 0;
  while (i < text.length) {
    const c = text[i] ?? '';

    if (c === '\\') {
      if (text[i + 1] !== '\n') append(text[i + 1] ?? '');
      i += 2;
    } else if (c === "'") {
      const end = text.indexOf("'", i + 1);
      const stop = end === -1 ? text.length : end;
      append(text.slice(i + 1, stop));
      i = stop + 1;
    } else if (c === '"') {
      // Literal text, except that $(…) and `…` inside still run.
      let j = i + 1;
      let quoted = '';
      while (j < text.length && text[j] !== '"') {
        if (text[j] === '\\') {
          quoted += text[j + 1] ?? '';
          j += 2;
        } else if (text.startsWith('$(', j)) {
          const end = matchParen(text, j + 1);
          nested.push(...parseShell(text.slice(j + 2, end)));
          quoted += text.slice(j, end + 1);
          j = end + 1;
        } else if (text[j] === '`') {
          const end = text.indexOf('`', j + 1);
          const stop = end === -1 ? text.length : end;
          nested.push(...parseShell(text.slice(j + 1, stop)));
          j = stop + 1;
        } else {
          quoted += text[j] ?? '';
          j += 1;
        }
      }
      append(quoted);
      i = j + 1;
    } else if (c === '\n') {
      finishCommand();
      i += 1;
      // Heredoc bodies are data, not commands: skip them up to their delimiter lines.
      for (const delimiter of heredocs.splice(0)) {
        while (i < text.length) {
          const eol = text.indexOf('\n', i);
          const line = text.slice(i, eol === -1 ? text.length : eol);
          i = eol === -1 ? text.length : eol + 1;
          if (line.replace(/^\t+/, '') === delimiter) break;
        }
      }
    } else if (c === '#' && word === null) {
      const eol = text.indexOf('\n', i);
      i = eol === -1 ? text.length : eol;
    } else if (c === '>' || (c === '&' && text[i + 1] === '>')) {
      if (c === '>' && word !== null && /^\d+$/.test(word)) word = null; // the fd in `2>`
      finishWord();
      i += c === '&' ? 2 : 1;
      if (text[i] === '>' || text[i] === '|') i += 1;
      if (c === '>' && text[i] === '&') {
        i += 1;
        pending = 'dup';
      } else {
        pending = 'file';
      }
    } else if (c === '<') {
      finishWord();
      if (text.startsWith('<<<', i)) {
        i += 3;
        pending = 'input';
      } else if (text.startsWith('<<', i)) {
        i += text[i + 2] === '-' ? 3 : 2;
        while (text[i] === ' ' || text[i] === '\t') i += 1;
        const match = /^[^\s;&|<>()]+/.exec(text.slice(i));
        const raw = match ? match[0] : '';
        heredocs.push(raw.replace(/['"\\]/g, ''));
        i += raw.length;
      } else if (text[i + 1] === '(') {
        i += 1; // process substitution: the `(` starts a command
      } else {
        i += 1;
        pending = 'input';
      }
    } else if (text.startsWith('$(', i)) {
      finishCommand();
      i += 2;
    } else if (';&|()`'.includes(c)) {
      finishCommand();
      i += 1;
    } else if (c === ' ' || c === '\t') {
      finishWord();
      i += 1;
    } else {
      append(c);
      i += 1;
    }
  }
  finishCommand();
  return [...commands, ...nested];
}

/**
 * Expands `{a,b}` groups (nested too) the way the shell does. Stops after 64 results: the budget is
 * shared by the whole recursion, so `{a,b}{a,b}…` cannot take exponential time (a hook that times
 * out blocks a harmless call, and before Claude Code 2.1.295 lets a forbidden one through).
 * @param {string} word
 * @param {{ left: number }} [budget]
 * @returns {string[]}
 */
export function expandBraces(word, budget = { left: 64 }) {
  let depth = 0;
  let open = -1;
  for (let i = 0; i < word.length; i += 1) {
    if (word[i] === '{') {
      if (depth === 0) open = i;
      depth += 1;
    } else if (word[i] === '}' && depth > 0) {
      depth -= 1;
      if (depth === 0) {
        const inner = word.slice(open + 1, i);
        const alternatives = splitTopLevel(inner);
        if (alternatives.length < 2) continue;
        const head = word.slice(0, open);
        const tail = word.slice(i + 1);
        /** @type {string[]} */
        const results = [];
        for (const alternative of alternatives) {
          if (budget.left <= 0) break;
          results.push(...expandBraces(`${head}${alternative}${tail}`, budget));
        }
        return results;
      }
    }
  }
  budget.left -= 1;
  return [word];
}

/** @param {string} text */
function splitTopLevel(text) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1;
    if (text[i] === '}') depth -= 1;
    if (text[i] === ',' && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

// Words that run the next word as the command.
const PREFIXES = new Set([
  'sudo',
  'env',
  'time',
  'command',
  'builtin',
  'exec',
  'nice',
  'nohup',
  'timeout',
  'stdbuf',
  'setsid',
  '!',
  'if',
  'then',
  'else',
  'elif',
  'do',
  'while',
  'until',
  '{',
]);
// Commands that write every operand, or only the last one (the destination).
const WRITE_ALL = new Set(['rm', 'rmdir', 'unlink', 'shred', 'touch', 'truncate', 'tee', 'mv']);
const WRITE_LAST = new Set(['cp', 'ln', 'install', 'rsync']);
const GIT_WRITES = new Set(['checkout', 'restore', 'rm', 'mv', 'apply', 'reset', 'stash', 'clean']);
const GIT_OPTIONS_WITH_VALUE = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace']);
// File writes in inline scripts (`node -e "…"`); grepping for these names is not a write.
const INTERPRETERS = new Set(['node', 'tsx', 'bun', 'deno', 'python', 'python3', 'ruby']);
const INLINE_FS_WRITE =
  /\b(writeFile|appendFile|unlink|rm|rmdir|rename|copyFile|truncate|cp|mkdir|cpSync|open)(Sync)?\s*\(/;

/**
 * The words after the options, honouring `--`.
 * @param {string[]} args
 */
function operands(args) {
  const result = [];
  let optionsDone = false;
  for (const arg of args) {
    if (!optionsDone && arg === '--') optionsDone = true;
    else if (optionsDone || !arg.startsWith('-')) result.push(arg);
  }
  return result;
}

/** @param {string} name */
const isWriteCommand = (name) =>
  WRITE_ALL.has(name) || WRITE_LAST.has(name) || name === 'sed' || name === 'perl';

/**
 * Options of the prefixes whose value is the next word.
 * @type {Record<string, string[]>}
 */
const PREFIX_OPTIONS_WITH_VALUE = {
  env: ['-u', '--unset', '-C', '--chdir'],
  sudo: ['--user', '--group', '--chdir', '--prompt', '--host'],
  time: ['-f', '--format', '-o', '--output'],
  timeout: ['-s', '--signal', '-k', '--kill-after'],
  nice: ['-n', '--adjustment'],
  stdbuf: ['-i', '-o', '-e'],
  exec: ['-a'],
};

/**
 * Where the command itself starts, after `sudo`, `env X=1`, `timeout 60`, `do`, ...
 * @param {string[]} words
 */
function commandStart(words) {
  let k = 0;
  let prefix = '';
  while (k < words.length) {
    const word = words[k] ?? '';
    if (PREFIXES.has(word)) {
      prefix = word;
    } else if (k > 0 && word.startsWith('-')) {
      const takesNext =
        PREFIX_OPTIONS_WITH_VALUE[prefix]?.includes(word) ||
        (prefix === 'sudo' && /^-[a-zA-Z]*[ugDph]$/.test(word)); // also in a group: `-nu agent`
      if (takesNext) k += 1;
    } else if (!/^\w+=/.test(word) && !(k > 0 && /^\d+(\.\d+)?[smhd]?$/.test(word))) {
      break;
    }
    k += 1;
  }
  return k;
}

/** @param {string | undefined} word */
const commandName = (word) => (word ?? '').split('/').pop() ?? '';

/**
 * What one simple command writes.
 * @param {string[]} words
 * @returns {{ targets: string[], opaque: boolean, cd?: string, gitDir?: string }}
 */
function analyze(words) {
  const k = commandStart(words);
  const name = commandName(words[k]);
  const args = words.slice(k + 1);

  if (name === 'cd' || name === 'pushd') return { targets: [], opaque: false, cd: args[0] };
  if (name === 'xargs') {
    return { targets: [], opaque: args.some((arg) => isWriteCommand(arg) || arg === 'git') };
  }
  if (name === 'find') {
    const execs = args.flatMap((arg, i) => (/^-(exec|execdir|ok)$/.test(arg) ? [args[i + 1]] : []));
    const writes = args.includes('-delete') || execs.some((cmd) => isWriteCommand(cmd ?? ''));
    const firstExpression = args.findIndex((arg) => /^[-(!]/.test(arg));
    const roots = firstExpression === -1 ? args : args.slice(0, firstExpression);
    return { targets: writes ? (roots.length ? roots : ['.']) : [], opaque: false };
  }
  if (name === 'git') {
    let j = 0;
    let gitDir;
    for (let arg = args[j]; arg?.startsWith('-'); arg = args[j]) {
      if (arg === '-C') gitDir = args[j + 1];
      j += GIT_OPTIONS_WITH_VALUE.has(arg) ? 2 : 1;
    }
    const sub = args[j] ?? '';
    const rest = args.slice(j + 1);
    // `restore --staged` and path-form `reset` change only the index, not the files.
    const indexOnly =
      (sub === 'restore' &&
        rest.some((arg) => arg === '--staged' || arg === '-S') &&
        !rest.some((arg) => arg === '--worktree' || arg === '-W')) ||
      (sub === 'reset' && !rest.some((arg) => /^--(hard|merge|keep)$/.test(arg)));
    return {
      targets: GIT_WRITES.has(sub) && !indexOnly ? operands(rest) : [],
      opaque: false,
      gitDir,
    };
  }
  if (INTERPRETERS.has(name)) {
    return { targets: [], opaque: args.some((arg) => INLINE_FS_WRITE.test(arg)) };
  }
  if (WRITE_ALL.has(name)) return { targets: operands(args), opaque: false };
  if (WRITE_LAST.has(name)) {
    const targetDir = args.findIndex((arg) => arg === '-t' || arg === '--target-directory');
    if (targetDir !== -1) return { targets: [args[targetDir + 1] ?? ''], opaque: false };
    return { targets: operands(args).slice(-1), opaque: false };
  }
  if (name === 'dd') {
    return {
      targets: args.filter((arg) => arg.startsWith('of=')).map((arg) => arg.slice(3)),
      opaque: false,
    };
  }
  if (
    (name === 'sed' && args.some((arg) => /^(-[a-zA-Z]*i|--in-place)/.test(arg))) ||
    (name === 'perl' && args.some((arg) => /^-[a-zA-Z]*i/.test(arg)))
  ) {
    return { targets: operands(args), opaque: false };
  }
  return { targets: [], opaque: false };
}

/** @param {string} base @param {string} path */
const resolveFrom = (base, path) => (isAbsolute(path) ? path : resolve(base, path));
/** @param {string} word */
const isDynamic = (word) => /[$`]/.test(word);

/**
 * The absolute paths a shell command may write, resolved against the shell's working folder `cwd`
 * (and any `cd` inside the command). An empty list means the command looks read-only.
 * @param {string} command
 * @param {string} cwd
 * @returns {string[]}
 */
export function writeTargets(command, cwd) {
  /** @type {string[]} */
  const targets = [];
  /** @type {string[]} */
  const fallback = [];
  let opaque = false;
  let base = cwd;

  for (const { words, redirects } of parseShell(command)) {
    const result = analyze(words);
    const gitBase = result.gitDir ? resolveFrom(base, result.gitDir) : base;
    const own = [...result.targets.map((path) => ({ path, from: gitBase }))];
    own.push(...redirects.map((path) => ({ path, from: base })));
    for (const { path, from } of own) {
      // An empty word (`sed -i ''`) is not a path; it would resolve to the working folder.
      if (!path) continue;
      if (isDynamic(path)) {
        opaque = true;
        // Its static start still names where it writes: `> e2e/acceptance/$n.md`.
        const prefix = path.slice(0, path.search(/[$`]/));
        const folder = prefix.slice(0, prefix.lastIndexOf('/') + 1);
        if (folder) targets.push(resolveFrom(from, folder));
      } else {
        targets.push(...expandBraces(path).map((each) => resolveFrom(from, each)));
      }
    }
    opaque ||= result.opaque;
    if (result.cd === undefined) {
      // Every word that could be a path, for when the real targets cannot be known. A glob in the
      // first segment (`*`, or `[w]` from inline code) would stand for the whole working folder,
      // so it is skipped here; as an explicit operand (`rm -rf *`) it still counts.
      const pieces = words
        .flatMap((w) => w.split(/[\s;&|<>()'"`=,]+/))
        .filter((w) => w && !w.startsWith('-') && !/^[^/]*[*?[]/.test(w));
      fallback.push(
        ...pieces.flatMap((piece) => expandBraces(piece)).map((each) => resolveFrom(base, each)),
      );
    } else if (result.cd && !isDynamic(result.cd) && !result.cd.startsWith('~')) {
      base = resolveFrom(base, result.cd);
    }
  }
  // The working folders themselves are never fallback targets: `cd <root> && … | xargs rm`.
  return opaque
    ? [...targets, ...fallback.filter((path) => path !== cwd && path !== base)]
    : targets;
}

const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash']);
const RUNS_ITS_ARGUMENTS = new Set(['xargs', 'find', 'watch', 'parallel', 'flock']);
/** Of these, the ones that also take the whole command as one word. */
const RUNS_TEXT = new Set(['watch', 'parallel']);
/** Options of `gh pr` and `gh api` whose value is the next word. */
const GH_OPTIONS_WITH_VALUE = new Set([
  ...['-R', '--repo', '-X', '--method', '-f', '--raw-field', '-F', '--field', '-H', '--header'],
  ...['--hostname', '--input', '-q', '--jq', '-t', '--template', '-p', '--preview', '--cache'],
]);
const GRAPHQL_MERGE =
  /\b(mergePullRequest|enablePullRequestAutoMerge|enqueuePullRequest|mergeBranch)\s*\(/;

/**
 * The words that are neither options nor their values (`-X PUT`, also in a group: `-iX PUT`).
 * @param {string[]} args
 */
function ghOperands(args) {
  const takesNext = (arg = '') => GH_OPTIONS_WITH_VALUE.has(arg) || /^-[a-z]+[RXfFHqtp]$/.test(arg);
  return args.filter((arg, i) => !arg.startsWith('-') && !takesNext(args[i - 1]));
}

/**
 * Whether `gh api` sends something else than a GET: by its method, or by default when it has fields.
 * @param {string[]} args
 */
function ghApiWrites(args) {
  const method = /^(-[a-z]*X|--method)=?/;
  const at = args.findIndex((arg) => method.test(arg));
  const option = args[at];
  if (option !== undefined) {
    const value = option.replace(method, '') || (args[at + 1] ?? '');
    return !/^(GET|HEAD)$/i.test(value);
  }
  return args.some((arg) => /^(-[a-z]*[fF]|--(raw-)?field|--input)/.test(arg));
}

/**
 * Whether a shell command merges a pull request with `gh`: `gh pr merge`, or `gh api` with the REST or
 * GraphQL call for it. Only commands count, not text that mentions them (a commit message, a heredoc,
 * the pattern of `grep`), and reading a PR is no merge.
 *
 * Not seen: a merge inside a script file or `node -e`, `curl`, a `gh` alias, a command or address in a
 * variable, `env -S "…"`, text sent into a shell (`echo … | bash`, `bash <<EOF`), a GraphQL file from an
 * earlier command, an address with an unquoted `$(gh api …/pulls/$(…))` inside.
 * @param {string} command
 * @returns {boolean}
 */
export function mergesPullRequest(command) {
  const commands = parseShell(command);
  return commands.some(({ words }, index) => {
    let rest = words.slice(commandStart(words));
    const runner = commandName(rest[0]);
    if (RUNS_ITS_ARGUMENTS.has(runner)) {
      if (RUNS_TEXT.has(runner) && rest.some((w) => w.includes(' ') && mergesPullRequest(w))) {
        return true;
      }
      const text = runner === 'flock' ? rest.findIndex((w) => /^(-c|--command)$/.test(w)) : -1;
      if (text !== -1) return mergesPullRequest(rest[text + 1] ?? '');
      const start = rest.findIndex((w, i) => i > 0 && /^(gh|bash|sh|zsh)$/.test(commandName(w)));
      rest = start === -1 ? [] : rest.slice(start);
    }
    const name = commandName(rest[0]);
    let args = rest.slice(1);

    if (name === 'eval') return mergesPullRequest(args.join(' '));
    if (SHELLS.has(name)) {
      const at = args.findIndex((arg) => /^-[a-z]*c$/.test(arg));
      return at !== -1 && mergesPullRequest(args[at + 1] ?? '');
    }
    if (name !== 'gh') return false;

    const [group, operand = ''] = ghOperands(args);
    let target = operand;
    if (group === 'pr') return target === 'merge';
    if (group !== 'api') return false;
    if (target.endsWith('/pulls/')) {
      // The parser cuts an unquoted `pulls/$(…)/merge -X PUT` in two: put the parts together.
      const later = commands.slice(index + 1);
      const nextCut = later.findIndex((other) => other.words.some((w) => w.endsWith('/pulls/')));
      const own = nextCut === -1 ? later : later.slice(0, nextCut);
      const tail = own.find((other) => /^\/merge\b/.test(other.words[0] ?? ''));
      if (!tail) return false;
      target += `0${tail.words[0]}`;
      args = [...args, ...tail.words.slice(1)];
    }
    const path = target.replace(/[?#].*$/, '').replace(/\/$/, '');
    // The query can come from a variable, a file or stdin, so the whole command text counts.
    if (/(^|\/)graphql$/.test(path)) return GRAPHQL_MERGE.test(command);
    return ghApiWrites(args) && /\/pulls\/.+\/merge$|\/merges$/.test(path);
  });
}
