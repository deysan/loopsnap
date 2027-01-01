// Starts Docker for the scripts in this folder. Only Node built-ins.
import { execFile } from 'node:child_process';

/**
 * @typedef {{ stdout: string, stderr: string }} Output
 * @typedef {(args: string[], signal?: AbortSignal) => Promise<Output>} Docker
 */

/** Rejects with what Docker wrote when it fails. @type {Docker} */
export const docker = (args, signal) =>
  new Promise((done, fail) => {
    execFile(
      'docker',
      args,
      { encoding: 'utf8', maxBuffer: 256 * 1024 ** 2, signal },
      (error, stdout, stderr) => {
        if (!error) return done({ stdout, stderr });
        const reason = (stderr.trim() || stdout.trim() || error.message).slice(-2_000);
        fail(new Error(`docker ${args[0]} failed: ${reason}`, { cause: error }));
      },
    );
  });

/** @param {unknown} error */
export const messageOf = (error) => (error instanceof Error ? error.message : String(error));
