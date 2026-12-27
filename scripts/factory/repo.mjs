// What the ticket driver asks git and GitHub. It reads, commits and pushes; there is no merge here.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { OWNER, REPO } from '../agent/github-app.mjs';
import { checkProblems } from '../agent/merge-pr.mjs';
import { isDocsOnly } from '../ci/docs-only.mjs';
import { parseNameStatus } from '../ci/guards.mjs';
import { ownedPaths } from '../ci/owners.mjs';

const MAIN = 'origin/main';

/** git or GitHub did not answer, or refused, also after some time. */
export class RemoteError extends Error {}

/**
 * @typedef {(file: string, args: string[], input?: string) => string} Exec
 * @typedef {{ number: number, state: string, headRefOid: string, url: string, title: string }} PullRequest
 */

/** A connection that hangs would hold the driver for ever. */
const NETWORK_TIMEOUT_MS = 2 * 60_000;
/** @param {string} file @param {string[]} args */
const usesNetwork = (file, args) =>
  file === 'gh' || ['fetch', 'push', 'ls-remote'].includes(args[0] ?? '');

/** @param {string} cwd @returns {Exec} */
export const execIn = (cwd) => (file, args, input) =>
  execFileSync(file, args, {
    cwd,
    input,
    encoding: 'utf8',
    timeout: usesNetwork(file, args) ? NETWORK_TIMEOUT_MS : undefined,
    maxBuffer: 256 * 1024 * 1024,
    stdio: ['pipe', 'pipe', 'pipe'],
  });

/**
 * @param {string} root
 * @param {Exec} [exec]
 * @param {number[]} [pauses] ms before each new try of a call over the network
 */
export function createRepo(root, exec = execIn(root), pauses = [5_000, 20_000]) {
  /** @param {string[]} args */
  const git = (...args) => exec('git', args);

  /**
   * A call over the network. One failed answer must not end a run of hours.
   * @template T @param {() => T} call @returns {T}
   */
  const remote = (call) => {
    for (let i = 0; ; i += 1) {
      try {
        return call();
      } catch (error) {
        const pause = pauses[i];
        if (pause === undefined) {
          const { stderr, message } = /** @type {Error & { stderr?: string }} */ (error);
          throw new RemoteError((stderr || message).trim().slice(0, 300), { cause: error });
        }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, pause);
      }
    }
  };
  /** @param {string[]} args */
  const gh = (...args) => remote(() => JSON.parse(exec('gh', args)));

  const branch = () => git('rev-parse', '--abbrev-ref', 'HEAD').trim();
  const head = () => git('rev-parse', 'HEAD').trim();

  /** Files that are not committed, with both names of a rename. */
  const dirty = () => {
    const parts = git('status', '--porcelain', '-z', '--untracked-files=all').split('\0');
    /** @type {string[]} */
    const paths = [];
    for (let i = 0; i < parts.length; i += 1) {
      const entry = parts[i] ?? '';
      if (entry === '') continue;
      paths.push(entry.slice(3));
      if (/^(.R|.C|R|C)/.test(entry)) paths.push(parts[(i += 1)] ?? '');
    }
    return paths;
  };

  const changes = () => parseNameStatus(git('diff', '--name-status', '-z', '-M', `${MAIN}...HEAD`));

  /** Everything that the branch changes, committed or not. */
  const changedPaths = () => [
    ...new Set([
      ...changes().flatMap(({ path, oldPath }) => (oldPath ? [oldPath, path] : [path])),
      ...dirty(),
    ]),
  ];

  /** A file on `main`, or null. @param {string} path */
  const onMain = (path) => {
    const found = git('ls-tree', '--full-tree', '--name-only', MAIN, '--', path).trim();
    return found === '' ? null : git('show', `${MAIN}:${path}`);
  };

  return {
    branch,
    head,
    dirty,
    changedPaths,
    onMain,
    fetch: () => remote(() => git('fetch', '--quiet', '--prune', 'origin')),

    /** The files that are not committed, each with a hash of its content. @returns {Record<string, string>} */
    dirtyFiles() {
      const entries = dirty().map((path) => {
        const full = join(root, path);
        const content = existsSync(full) ? readFileSync(full) : 'deleted';
        return [path, createHash('sha256').update(content).digest('hex')];
      });
      return Object.fromEntries(entries);
    },

    /** @param {string} path */
    read: (path) => (existsSync(join(root, path)) ? readFileSync(join(root, path), 'utf8') : null),

    /** Branches of a ticket, local or on GitHub, without the remote's name. @param {string} id */
    ticketBranches(id) {
      const refs = git('for-each-ref', '--format=%(refname)', 'refs/heads', 'refs/remotes/origin');
      const names = refs
        .split('\n')
        .map((ref) => ref.replace(/^refs\/(heads|remotes\/origin)\//, ''))
        .filter((name) => name.split('/')[1]?.startsWith(`${id}-`));
      return [...new Set(names)];
    },

    /** Checks out a branch of the ticket, or starts it from `main`. @param {string} name */
    switchTo(name, isNew = false) {
      git('switch', '--quiet', ...(isNew ? ['--no-track', '--create', name, MAIN] : [name]));
    },

    /** GitHub has the last commit of the branch. */
    pushed() {
      const ref = `refs/heads/${branch()}`;
      return remote(() => git('ls-remote', 'origin', ref)).split('\t')[0] === head();
    },

    /** Changed paths that have a code owner on `main`. */
    ownedChanges() {
      const codeowners = onMain('.github/CODEOWNERS');
      if (codeowners === null) throw new Error('there is no .github/CODEOWNERS on main');
      return ownedPaths(changedPaths(), codeowners);
    },

    /**
     * A fingerprint of the branch's changes without documentation. It stays the same when `main` is
     * merged into the branch, and changes with every other change of the code, also of white space.
     */
    codeId() {
      const base = git('merge-base', MAIN, 'HEAD').trim();
      const range = ['--no-renames', base, 'HEAD', '--', '.', ':(exclude)docs'];
      const patch = exec('git', ['patch-id', '--verbatim'], git('diff', ...range)).split(' ')[0];
      // patch-id does not see the content of binary files.
      const binaries = git('diff', '--numstat', '-z', ...range)
        .split('\0')
        .filter((line) => line.startsWith('-\t-\t'))
        .map((line) => git('ls-tree', 'HEAD', '--', line.slice(4)));
      const hash = createHash('sha256')
        .update([patch, ...binaries].join('\n'))
        .digest('hex');
      return hash.slice(0, 12);
    },

    /** Commits of the branch itself, without merges. */
    commits: () => Number(git('rev-list', '--count', '--no-merges', `${MAIN}..HEAD`)),

    /**
     * Merges what is new on GitHub: `main`, or the branch itself (the "Update branch" button, a commit
     * by the human). False when it does not merge and somebody has to solve a conflict.
     * @param {'main' | 'branch'} from
     */
    updateFrom(from) {
      const own = `refs/remotes/origin/${branch()}`;
      const ref =
        from === 'main' ? MAIN : git('for-each-ref', '--format=%(refname:short)', own).trim();
      if (ref === '' || git('rev-list', '--count', `HEAD..${ref}`).trim() === '0') return true;
      try {
        git('merge', '--no-edit', '--quiet', ref);
        return true;
      } catch {
        git('merge', '--abort');
        return false;
      }
    },

    /** Commits exactly these files. @param {string[]} paths @param {string} message */
    commit(paths, message) {
      git('add', '--', ...paths);
      git('commit', '--quiet', '-m', message, '--', ...paths);
    },

    /** @param {string} name the branch that has to be checked out */
    push(name) {
      if (name === 'main' || branch() !== name) throw new Error(`${branch()} is not ${name}`);
      remote(() => git('push', '--quiet', '--set-upstream', 'origin', name));
    },

    /** What the reviewer gets, because it cannot run git. */
    reviewInput: () => ({
      commits: git('log', '--reverse', '--format=%h %s%n%b', `${MAIN}..HEAD`),
      stat: git('diff', '--stat=200', `${MAIN}...HEAD`),
      diff: git('diff', `${MAIN}...HEAD`, '--', '.', ':(exclude)pnpm-lock.yaml'),
    }),

    /** The newest PR of the current branch. @returns {PullRequest | null} */
    pullRequest() {
      const fields = 'number,state,headRefOid,url,title';
      const where = ['--repo', `${OWNER}/${REPO}`, '--head', branch(), '--state', 'all'];
      /** @type {PullRequest[]} */
      const found = gh('pr', 'list', ...where, '--json', fields);
      return found.sort((a, b) => b.number - a.number)[0] ?? null;
    },

    /**
     * The checks that the ruleset of `main` requires, for the last commit.
     * @returns {{ state: 'green' | 'running' | 'red', problems: string[] }}
     */
    ciState() {
      const api = `repos/${OWNER}/${REPO}`;
      const required = gh('api', `${api}/rules/branches/main`).flatMap((/** @type {any} */ rule) =>
        rule.type === 'required_status_checks' ? rule.parameters.required_status_checks : [],
      );
      const runs = gh('api', `${api}/commits/${head()}/check-runs?filter=latest&per_page=100`);
      const problems = checkProblems(required, runs.check_runs, isDocsOnly(changes()));
      if (problems.length === 0) return { state: 'green', problems };
      // A check that has not started yet looks like a missing one, so the caller's time limit decides.
      const failed = problems.filter((problem) => !/ is missing$| has not finished$/.test(problem));
      return failed.length > 0
        ? { state: 'red', problems: failed }
        : { state: 'running', problems };
    },
  };
}

/** @typedef {ReturnType<typeof createRepo>} Repo */
