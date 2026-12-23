// A small, conservative reader of shell commands for the guard hook: which paths may a command write?
//
// It is not a shell. It knows enough to follow what agents usually type: quotes, `;`, `&&`, `||`,
// pipes, newlines, subshells, `$(…)` (also inside double quotes), heredocs, redirects, `cd`, command
// prefixes (`sudo`, `env`, `time`, `do`, `then`, …), `xargs`, `find -delete/-exec` and git options.
// When it cannot tell the targets (a variable, `xargs`, `find -exec`, a Node `fs` write), it treats
// every word of the command as a possible target, erring towards "writes". Two kinds of variables are
// clear enough to follow: one set once to a plain path at the start (`S=/tmp/x; … > $S/log`), and one
// at the end of a redirect into a known folder outside the working one (`> /tmp/x/$name.log`).
// A command line that relies on this gets that trust only while every program in it is known: one that
// only reads (`READERS`, `GIT_READS`), a writer from `analyze`, or a task runner (`RUNNERS`), whose own
// words count. With any other program (`bash`, `patch`, `xargs rm`) every word counts, as before.
//
// Known gaps (CI still catches the result): a `cd` inside a subshell `( … )` stays in effect after
// it, and `popd` is not followed; commands run from script files are not read, so a sourced file that
// changes a followed variable goes unnoticed; without a variable or an unclear target, a program that
// is not modelled (`bash -c "rm …"`, `prettier --write`, `patch`) counts as reading; symlinks are not
// followed; words after an unquoted `$(…)` count as a command of their own, which can block a harmless
// `git diff $(…) -- e2e/acceptance > $S/log`.
import { isAbsolute, relative, resolve } from 'node:path';

/**
 * `substituted` marks a command that lost arguments to an unquoted `$(…)` or backticks: they are not
 * in `words`, because the substitution becomes a command of its own.
 * @typedef {{ words: string[], redirects: string[], substituted?: 'word' | 'redirect' }} SimpleCommand
 */

/**
 * Index of the `)` that closes the `(` at `open`, or the end of the text. Parentheses inside
 * single quotes and heredoc bodies (`1)` in a commit message) do not count.
 */
function matchParen(text, open) {
  let depth = 0;
  const heredocs = [];
  for (let i = open; i < text.length; i += 1) {
    const c = text[i];
    if (c === "'") {
      const end = text.indexOf("'", i + 1);
      i = end === -1 ? text.length : end;
    } else if (c === '<' && text.startsWith('<<', i) && text[i + 2] !== '<') {
      const match = /^<<-?[ \t]*([^\s;&|<>()]+)/.exec(text.slice(i));
      if (match) {
        heredocs.push(match[1].replace(/['"\\]/g, ''));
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
  let words = [];
  let redirects = [];
  /** @type {string | null} */
  let word = null;
  /** @type {false | 'file' | 'dup' | 'input'} what the next word is for */
  let pending = false;
  const heredocs = [];

  const finishWord = () => {
    if (word === null) return;
    const isFile = pending === 'file' || (pending === 'dup' && !/^(\d+|-)$/.test(word));
    if (isFile && word !== '/dev/null') redirects.push(word);
    else if (!pending) words.push(word);
    pending = false;
    word = null;
  };
  const finishCommand = (atSubstitution = false) => {
    finishWord();
    const intoFile = pending === 'file' || pending === 'dup';
    if (words.length || redirects.length || (atSubstitution && intoFile)) {
      const command = { words, redirects };
      if (atSubstitution) command.substituted = intoFile ? 'redirect' : 'word';
      commands.push(command);
    }
    words = [];
    redirects = [];
    pending = false;
  };
  const append = (part) => {
    word = (word ?? '') + part;
  };

  let i = 0;
  while (i < text.length) {
    const c = text[i];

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
          quoted += text[j];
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
      finishCommand(true);
      i += 2;
    } else if (';&|()`'.includes(c)) {
      finishCommand(c === '`');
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
 * out lets the call through).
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
// Commands that never write to a file they name (redirects are read separately). `mkdir` only makes
// empty folders. Not here, because an option makes them write: tree, sort, uniq, awk, rg.
const READERS = new Set(
  (
    'cat ls grep egrep fgrep head tail wc diff cmp cut tr jq date basename dirname du ps ss stat ' +
    'file echo printf test [ [[ true false : wait sleep mkdir cd pushd popd pwd set case esac ' +
    'done fi in }'
  ).split(' '),
);
// Programs that run a task named in their own words, so only those words can lead to a protected path.
const RUNNERS = new Set(['pnpm', 'node', 'docker', 'curl', 'gh', 'trap', '.', 'source']);
const GIT_READS = new Set(
  (
    'add blame branch cat-file commit diff fetch grep log ls-files ls-tree merge-base push ' +
    'rev-list rev-parse show status'
  ).split(' '),
);
const SHELLS = new Set(['sh', 'bash', 'dash', 'zsh']);
// Commands that `find -exec` can point at a destination outside its roots.
const COPIERS = new Set(['cp', 'mv', 'ln', 'install', 'rsync']);
const XARGS_OPTIONS_WITH_VALUE = /^-[adEILnPs]$/;
const GIT_OPTIONS_WITH_VALUE = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace']);
// File writes in inline scripts (`node -e "…"`); grepping for these names is not a write.
const INTERPRETERS = new Set(['node', 'tsx', 'bun', 'deno', 'python', 'python3', 'ruby']);
const INLINE_FS_WRITE =
  /\b(writeFile|appendFile|unlink|rm|rmdir|rename|rmtree|copyFile|truncate|cp|mkdir|cpSync|open)(Sync)?\s*\(/;

/** The words after the options, honouring `--`. */
function operands(args) {
  const result = [];
  let optionsDone = false;
  for (const arg of args) {
    if (!optionsDone && arg === '--') optionsDone = true;
    else if (optionsDone || !arg.startsWith('-')) result.push(arg);
  }
  return result;
}

const isWriteCommand = (name) =>
  WRITE_ALL.has(name) || WRITE_LAST.has(name) || name === 'sed' || name === 'perl';

/** The folder in `-t DIR`, `-rt DIR`, `-tDIR` or `--target-directory[=]DIR` (cp, mv, ln, install). */
function targetDirectory(args) {
  for (const [i, arg] of args.entries()) {
    if (arg === '--') return undefined;
    const match = /^(?:--target-directory(?:=(.*))?|-[a-zA-Z]*?t(.*))$/.exec(arg);
    if (match) return match[1] || match[2] || (args[i + 1] ?? '');
  }
  return undefined;
}

/** The command that `xargs` runs, or undefined when it has none. */
function xargsCommand(args) {
  let i = 0;
  while (i < args.length && args[i].startsWith('-')) {
    i += XARGS_OPTIONS_WITH_VALUE.test(args[i]) ? 2 : 1;
  }
  return args[i];
}

/** Whether a `sed` without `-i` surely writes nothing: one inline script without a `w` in it. */
function sedOnlyReads(args) {
  const options = args.filter((arg) => arg.startsWith('-'));
  return options.every((arg) => /^-[nErsuz]+$/.test(arg)) && !/w/.test(operands(args)[0] ?? '');
}

/**
 * What one simple command writes. `unread` marks a program whose writes this file cannot tell:
 * `'words'` when they can only be among its own words, `'any'` when they could be anything.
 * `reads` means that it writes nothing, whatever its arguments are; `inFolder` means that it writes
 * the folder it runs in; `loop` is the variable of a `for`.
 * @param {string[]} words
 * @returns {{ targets: string[], opaque: boolean, unread?: 'words' | 'any', reads?: boolean,
 *   inFolder?: boolean, cd?: string, gitDir?: string, loop?: { name: string, values: string[] } }}
 */
function analyze(words) {
  let k = 0;
  while (
    k < words.length &&
    (PREFIXES.has(words[k]) ||
      /^\w+=/.test(words[k]) ||
      (k > 0 && words[k].startsWith('-')) ||
      (k > 0 && /^\d+[smhd]?$/.test(words[k])))
  ) {
    k += 1;
  }
  const name = (words[k] ?? '').split('/').pop() ?? '';
  const args = words.slice(k + 1);

  if (name === 'cd' || name === 'pushd') return { targets: [], opaque: false, cd: args[0] };
  if (name === 'xargs') {
    return {
      targets: [],
      opaque: args.some((arg) => isWriteCommand(arg) || arg === 'git'),
      unread: READERS.has(xargsCommand(args) ?? 'echo') ? undefined : 'any',
    };
  }
  if (name === 'find') {
    const execs = args.flatMap((arg, i) =>
      /^-(exec|execdir|ok|okdir)$/.test(arg) ? [args[i + 1] ?? ''] : [],
    );
    const writes = args.includes('-delete') || execs.some(isWriteCommand);
    const firstExpression = args.findIndex((arg) => /^[-(!]/.test(arg));
    const roots = firstExpression === -1 ? args : args.slice(0, firstExpression);
    const unknown =
      execs.some((cmd) => !READERS.has(cmd) && !isWriteCommand(cmd)) ||
      args.some((arg) => /^-(fprint|fls)/.test(arg));
    return {
      targets: writes ? (roots.length ? roots : ['.']) : [],
      // `-exec cp {} dir` writes elsewhere than under the roots.
      opaque: execs.some((cmd) => COPIERS.has(cmd) || (SHELLS.has(cmd) && args.includes('-c'))),
      unread: unknown ? 'any' : undefined,
    };
  }
  if (name === 'git') {
    let j = 0;
    let gitDir;
    while (j < args.length && args[j].startsWith('-')) {
      if (args[j] === '-C') gitDir = args[j + 1];
      j += GIT_OPTIONS_WITH_VALUE.has(args[j]) ? 2 : 1;
    }
    const sub = args[j];
    const rest = args.slice(j + 1);
    // `restore --staged` and path-form `reset` change only the index, not the files.
    const indexOnly =
      (sub === 'restore' &&
        rest.some((arg) => arg === '--staged' || arg === '-S') &&
        !rest.some((arg) => arg === '--worktree' || arg === '-W')) ||
      (sub === 'reset' && !rest.some((arg) => /^--(hard|merge|keep)$/.test(arg)));
    return {
      targets: GIT_WRITES.has(sub) && !indexOnly ? operands(rest) : [],
      // The paths are inside the patch, unless it is only checked or goes to the index.
      opaque:
        sub === 'apply' &&
        (rest.includes('--apply') ||
          !rest.some((arg) => /^--(check|stat|numstat|summary|cached)$/.test(arg))),
      unread:
        GIT_WRITES.has(sub) ||
        (GIT_READS.has(sub) && !rest.some((arg) => /^(--output|--open-files|-O)/.test(arg)))
          ? undefined
          : 'any',
      reads: GIT_READS.has(sub),
      inFolder:
        sub === 'clean' &&
        !operands(rest).length &&
        !rest.some((arg) => /^(--dry-run|-[a-zA-Z]*n[a-zA-Z]*)$/.test(arg)),
      gitDir,
    };
  }
  if (INTERPRETERS.has(name)) {
    return {
      targets: [],
      opaque: args.some((arg) => INLINE_FS_WRITE.test(arg)),
      unread: RUNNERS.has(name) ? 'words' : 'any',
    };
  }
  if (name === 'rsync') {
    const all = args.includes('--remove-source-files');
    return { targets: operands(args).slice(all ? 0 : -1), opaque: false };
  }
  if (WRITE_ALL.has(name)) {
    const folder = name === 'mv' ? targetDirectory(args) : undefined;
    return { targets: [...operands(args), ...(folder ? [folder] : [])], opaque: false };
  }
  if (WRITE_LAST.has(name)) {
    const folder = targetDirectory(args);
    return { targets: folder === undefined ? operands(args).slice(-1) : [folder], opaque: false };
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
  if (name === 'for') {
    return {
      targets: [],
      opaque: false,
      reads: true,
      loop: { name: args[0] ?? '', values: args.slice(2) },
    };
  }
  if (name === '' || READERS.has(name) || (name === 'sed' && sedOnlyReads(args))) {
    return { targets: [], opaque: false, reads: true };
  }
  return { targets: [], opaque: false, unread: RUNNERS.has(name) ? 'words' : 'any' };
}

const ASSIGNMENT = /(?:^|[;\n])[ \t]*([A-Za-z_]\w*)=(["']?)([\w./@+-]+)\2(?=[ \t]*(?:[;\n]|$))/g;
const COMPOUND = /\b(if|then|else|elif|for|while|until|do|case|select|function)\b/;

// Names the shell itself changes, without an assignment in the text (`read` sets REPLY, `cd` sets PWD).
const SHELL_NAMES = new Set(
  (
    '_ REPLY PWD OLDPWD OPTARG OPTIND OPTERR MAPFILE COPROC DIRSTACK PIPESTATUS FUNCNAME LINENO ' +
    'RANDOM SRANDOM SECONDS EPOCHSECONDS EPOCHREALTIME HISTCMD GROUPS UID EUID PPID SHLVL ' +
    'SHELLOPTS HOSTNAME HOSTTYPE MACHTYPE OSTYPE COLUMNS LINES IFS'
  ).split(' '),
);
const isShellName = (name) => SHELL_NAMES.has(name) || /^(BASH|COMP_|READLINE_)/.test(name);

// Put in front of every value that replaced a variable, so that `cd $S` can be told from `cd /tmp/x`.
// A private-use character: it has no meaning in a shell and does not occur in commands.
const FOLLOWED = '\uE000';
const withoutMarks = (text) => text.replaceAll(FOLLOWED, '');

/**
 * Replaces variables whose value is certain: `S=/tmp/x; ls > $S/log` → `S=/tmp/x; ls > /tmp/x/log`.
 *
 * Certain means that the assignment surely runs, in this shell, and nothing else sets the name:
 * - only simple commands separated by `;` or newlines come before it (no `&&`, quotes, subshells or
 *   compound commands);
 * - the value is one plain word, so it cannot split or expand further;
 * - the shell does not set the name by itself;
 * - no `eval` or `export $(…)` could set it from text we cannot see;
 * - the name appears nowhere else except as `$S` or `${S}` (no `read S`, `for S in`, `S+=`, `${S:=…}`).
 * Every other variable stays in the text and counts as unknown. Each value gets the `FOLLOWED` mark.
 * @param {string} text
 */
function expandKnownVariables(text) {
  if (/\beval\b|\b(export|declare|typeset|readonly|local)\b[^\n;]*[$`]\(?/.test(text)) return text;
  let result = text;
  for (const match of text.matchAll(ASSIGNMENT)) {
    const [assignment, name, , value] = match;
    const before = text.slice(0, match.index);
    if (!/^[\w\s./;=@+:,$-]*$/.test(before) || COMPOUND.test(before)) continue;
    if (isShellName(name)) continue;
    const uses = new RegExp(`\\$${name}(?!\\w)|\\$\\{${name}\\}`, 'g');
    const mentions = text.replace(uses, ' ').match(new RegExp(`\\b${name}\\b`, 'g'));
    if (mentions?.length !== 1) continue;
    // Earlier replacements may have moved the assignment, but there is only one with this name.
    const end = result.indexOf(assignment) + assignment.length;
    result = result.slice(0, end) + result.slice(end).replace(uses, () => FOLLOWED + value);
  }
  return result;
}

/** Every part of the words that could be a path, for when the real targets cannot be known. */
function possiblePaths(words) {
  // A glob in the first segment (`*`, or `[w]` from inline code) would stand for the whole working
  // folder, so it is skipped here; as an explicit operand (`rm -rf *`) it still counts.
  return words
    .flatMap((w) => w.split(/[\s;&|<>()'"`=,]+/))
    .filter((w) => w && !w.startsWith('-') && !/^[^/]*[*?[]/.test(w))
    .flatMap((piece) => expandBraces(piece));
}

/**
 * The words a task runner may get, with the values of `for` variables put in, or null
 * when they contain another variable.
 * @param {string[]} words
 * @param {Map<string, string[]>} loops
 */
function visibleWords(words, loops) {
  const result = [...words];
  for (const word of words) {
    if (!isDynamic(word)) continue;
    const rest = word.replace(/\$(?:\{(\w+)\}|(\w+))/g, (use, braced, plain) => {
      const values = loops.get(braced ?? plain);
      if (!values?.length || values.some(isDynamic)) return use;
      result.push(...values);
      return '';
    });
    if (isDynamic(rest)) return null;
  }
  return result;
}

// More folders than an honest command visits; also keeps the time and memory of the hook bounded.
const MAX_FOLDERS = 64;

const resolveFrom = (base, path) => (isAbsolute(path) ? path : resolve(base, path));
const isDynamic = (word) => /[$`]/.test(word);
const hasParentSegment = (word) => /(^|[^\w.])\.\.($|[^\w.])/.test(word);

/** Whether `path` is the folder `dir` or inside it. */
function isWithin(path, dir) {
  const rest = relative(dir, path);
  return rest !== '..' && !/^\.\.[\\/]/.test(rest) && !isAbsolute(rest);
}

/**
 * The absolute paths a shell command may write, resolved against the shell's working folder `cwd`
 * (and any `cd` inside the command). An empty list means the command looks read-only.
 * @param {string} command
 * @param {string} cwd
 * @returns {string[]}
 */
export function writeTargets(command, cwd) {
  const targets = [];
  const fallback = [];
  let opaque = false;
  // The folders the shell may be in. A literal `cd` moves them. A `cd` to a followed variable only adds
  // its folder: it may fail, or run in a subshell or a pipe, and then the shell stays where it was.
  // The first one is where the shell is if no such `cd` counts.
  let bases = [cwd];
  // Every folder so far. A command with a followed variable is checked against all of them, because
  // even a literal `cd` may not have moved the shell: `D=e2e; (cd apps; ls); rm -rf $D`.
  const visited = new Set(bases);
  const text = expandKnownVariables(command);
  // With a `..` anywhere, a variable could lead out of the folder in front of it.
  const canClimb = hasParentSegment(withoutMarks(text));
  // Whether some target is clear only because a variable was followed. Then the programs whose
  // writes we cannot tell count too, as they do when the target is not clear.
  let relies = false;
  const unread = [];
  const everyWord = [];
  let unreadOpaque = false;
  /** @type {Map<string, string[]>} */
  const loops = new Map();

  for (const parsed of parseShell(text)) {
    const words = parsed.words.map(withoutMarks);
    const result = analyze(words);
    const followed = [...parsed.words, ...parsed.redirects].some((word) => word.includes(FOLLOWED));
    const from = followed ? [...visited] : bases;
    const followedPaths = new Set(
      [...parsed.words, ...parsed.redirects]
        .filter((word) => word.includes(FOLLOWED))
        .flatMap((word) => [word, word.replace(/^(-[^=]*|of)=/, '')])
        .map(withoutMarks),
    );
    const gitFrom = result.gitDir ? from.map((base) => resolveFrom(base, result.gitDir)) : from;
    const own = [
      ...result.targets.map((path) => ({ path, folders: gitFrom, redirect: false })),
      ...parsed.redirects.map((path) => ({
        path: withoutMarks(path),
        folders: from,
        redirect: true,
      })),
    ];
    for (const { path, folders, redirect } of own) {
      // An empty word (`sed -i ''`) is not a path; it would resolve to the working folder.
      if (!path) continue;
      relies ||= followedPaths.has(path);
      if (isDynamic(path)) {
        // Its static start still names where it writes: `> e2e/acceptance/$n.md`.
        const prefix = path.slice(0, path.search(/[$`]/));
        const folder = prefix.slice(0, prefix.lastIndexOf('/') + 1);
        // That is all we need for a redirect (one word, never split) into an absolute folder that
        // does not contain the working folder. Any other variable could point anywhere.
        const known = redirect && isAbsolute(folder) && !isWithin(cwd, folder) && !canClimb;
        opaque ||= !known;
        relies ||= known;
        if (folder) targets.push(...folders.map((base) => resolveFrom(base, folder)));
      } else {
        const paths = expandBraces(path);
        targets.push(...folders.flatMap((base) => paths.map((each) => resolveFrom(base, each))));
      }
    }
    opaque ||= result.opaque;
    // Cleaning the working folder or a parent, such as the root, is an ordinary command.
    if (result.inFolder) targets.push(...gitFrom.filter((folder) => !isWithin(cwd, folder)));
    // `rm $(ls …)`: the writer's targets come from the output of another command.
    unreadOpaque ||=
      parsed.substituted === 'redirect' || (parsed.substituted === 'word' && !result.reads);
    if (result.loop) {
      const { name, values } = result.loop;
      // A name that is also set elsewhere may have any value; an empty list means just that.
      const reset = new RegExp(`\\b${name}\\+?=|\\bread\\b[^;\\n]*\\b${name}\\b`).test(text);
      loops.set(name, reset ? [] : [...(loops.get(name) ?? []), ...values]);
    }
    if (result.unread) {
      const visible = visibleWords(words, loops);
      // A runner given a followed path may run a script from there: `node $S/x.mjs`.
      const ownArgs = parsed.words.slice(parsed.words.findIndex((word) => !/^\w+=/.test(word)));
      const runsFollowed =
        !ownArgs.includes('trap') && ownArgs.some((word) => word.includes(FOLLOWED));
      unreadOpaque ||= result.unread === 'any' || visible === null || runsFollowed;
      for (const base of visited) {
        unread.push(...possiblePaths(visible ?? []).map((each) => resolveFrom(base, each)));
      }
    }
    if (result.cd === undefined) {
      const pieces = possiblePaths(words);
      for (const base of visited) everyWord.push(...pieces.map((each) => resolveFrom(base, each)));
      fallback.push(...from.flatMap((base) => pieces.map((each) => resolveFrom(base, each))));
    } else if (result.cd && !isDynamic(result.cd) && !result.cd.startsWith('~')) {
      const moved = from.map((base) => resolveFrom(base, result.cd));
      bases = [...new Set(followed ? [...bases, ...moved] : moved)];
      for (const base of bases) visited.add(base);
      if (visited.size > MAX_FOLDERS) return [cwd];
    }
  }
  // The working folders themselves are never fallback targets: `cd <root> && … | xargs rm`.
  const notFolders = (paths) => paths.filter((path) => path !== cwd && path !== bases[0]);
  if (relies && unreadOpaque) return [...targets, ...notFolders(everyWord)];
  if (opaque) return [...targets, ...notFolders(fallback)];
  return relies ? [...targets, ...notFolders(unread)] : targets;
}
