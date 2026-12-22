// Failures that read the same whatever the user was doing when they happened.

export const OFFLINE_MESSAGE = 'Could not reach the server. Check your connection and try again.';

/** The request got no answer at all: no connection, or the server is down. */
export class OfflineError extends Error {
  constructor(options?: ErrorOptions) {
    super(OFFLINE_MESSAGE, options);
    this.name = 'OfflineError';
  }
}

export const SESSION_ENDED_MESSAGE = 'Your session has ended. Sign in again to continue.';
