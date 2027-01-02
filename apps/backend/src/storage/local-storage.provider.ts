import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { assertStorageKey, uploadsPath } from './storage-key.js';
import type { StorageProvider } from './storage.provider.js';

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
    return uploadsPath(key);
  }

  private pathOf(key: string): string {
    assertStorageKey(key);
    return join(this.dir, key);
  }
}
