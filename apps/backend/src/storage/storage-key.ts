import { basename } from 'node:path';

import { UPLOADS_ROUTE } from './storage.provider.js';

/**
 * Callers validate keys already (`imageKeySchema`); this is the last line against a path outside
 * the folder, and both providers refuse the same keys. A bad key here is our bug, not the client's,
 * so a plain 500 is right.
 */
export function assertStorageKey(key: string): void {
  if (key.length === 0 || key.startsWith('.') || basename(key) !== key || key.includes('\\')) {
    throw new RangeError(`Not a storage key: ${JSON.stringify(key)}`);
  }
}

/** The address of a file that the API serves itself, whatever provider keeps it. */
export const uploadsPath = (key: string): string => `${UPLOADS_ROUTE}/${encodeURIComponent(key)}`;
