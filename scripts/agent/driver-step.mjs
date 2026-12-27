// Is this process inside a step of the ticket driver? A step neither merges nor posts to Slack: the
// human merges its PR, and the driver posts by itself.

/** The driver sets this for every process of a step (scripts/factory/claude.mjs). */
export const RUN_ID_VARIABLE = 'LOOPSNAP_FACTORY_RUN';

/**
 * For the command line of a script, however it was started. Not for its functions: the driver imports
 * them, and their tests run inside the verify step.
 * @param {string} what
 * @param {NodeJS.ProcessEnv} [env]
 */
export function refuseInDriverStep(what, env = process.env) {
  if (env[RUN_ID_VARIABLE] === undefined) return;
  throw new Error(`${what} does not run inside a step of the ticket driver`);
}
