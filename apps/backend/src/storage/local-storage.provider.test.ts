import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { LocalStorageProvider } from './local-storage.provider.js';
import type { StorageProvider } from './storage.provider.js';

describe('LocalStorageProvider', () => {
  let dir: string;
  let storage: StorageProvider;

  beforeEach(async () => {
    // A folder that does not exist yet: save creates it.
    dir = join(await mkdtemp(join(tmpdir(), 'loopsnap-storage-')), 'uploads');
    storage = new LocalStorageProvider(dir);
  });

  afterEach(async () => {
    await rm(join(dir, '..'), { recursive: true, force: true });
  });

  it('writes the file under its key and leaves no temp file behind', async () => {
    await storage.save('a.webp', Buffer.from('bytes'), 'image/webp');

    expect(await readFile(join(dir, 'a.webp'), 'utf8')).toBe('bytes');
    expect(await readdir(dir)).toEqual(['a.webp']);
  });

  it('reads a file, also after it was written again, and fails when there is none', async () => {
    await storage.save('a.webp', Buffer.from('old'), 'image/webp');
    await storage.save('a.webp', Buffer.from('new'), 'image/webp');

    expect((await storage.read('a.webp')).toString()).toBe('new');
    await expect(storage.read('b.webp')).rejects.toThrow(/ENOENT/);
  });

  it('deletes only the file under the key, and does not mind a missing one', async () => {
    await storage.save('a.webp', Buffer.from('a'), 'image/webp');
    await storage.save('b.webp', Buffer.from('b'), 'image/webp');

    await storage.delete('a.webp');
    await storage.delete('a.webp');

    expect(await readdir(dir)).toEqual(['b.webp']);
  });

  it.each(['', '../a.webp', 'sub/a.webp', '.hidden.webp', 'a\\b.webp'])(
    'refuses %j, which is not a bare file name',
    async (key) => {
      await expect(storage.save(key, Buffer.from('x'), 'image/webp')).rejects.toThrow(
        /Not a storage key/,
      );
      await expect(storage.read(key)).rejects.toThrow(/Not a storage key/);
      await expect(storage.delete(key)).rejects.toThrow(/Not a storage key/);
    },
  );

  it('serves keys under /api/uploads, encoded', () => {
    expect(storage.publicUrl('a.webp')).toBe('/api/uploads/a.webp');
    expect(storage.publicUrl('a b?.webp')).toBe('/api/uploads/a%20b%3F.webp');
  });
});
