import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { type StorageProvider, UPLOADS_ROUTE } from './storage.provider.js';

/** Development storage: files in one folder on disk, served by the app itself (`app.setup.ts`). */
export class LocalStorageProvider implements StorageProvider {
  constructor(private readonly dir: string) {}

  async save(key: string, data: Buffer): Promise<void> {
    const target = this.pathOf(key);
    await mkdir(this.dir, { recursive: true });
    // Written next to the target, then renamed (atomic on one file system): the static route
    // never serves a half-written file, also when a file is written again under its key.
    const temp = join(this.dir, `.${randomUUID()}.tmp`);
    try {
      await writeFile(temp, data, { flag: 'wx' });
      await rename(temp, target);
    } finally {
      await rm(temp, { force: true });
    }
  }

  async read(key: string): Promise<Buffer> {
    return readFile(this.pathOf(key));
  }

  async delete(key: string): Promise<void> {
    await rm(this.pathOf(key), { force: true });
  }

  publicUrl(key: string): string {
    return `${UPLOADS_ROUTE}/${encodeURIComponent(key)}`;
  }

  /**
   * Callers validate keys already (`imageKeySchema`); this is the last line against a path
   * outside the folder. A bad key here is our bug, not the client's, so a plain 500 is right.
   */
  private pathOf(key: string): string {
    if (key.length === 0 || key.startsWith('.') || basename(key) !== key || key.includes('\\')) {
      throw new RangeError(`Not a storage key: ${JSON.stringify(key)}`);
    }
    return join(this.dir, key);
  }
}
