/**
 * Where uploaded files live (strategy pattern). The local provider writes to disk; an S3
 * provider (T-14.1) will implement the same interface, so callers never change. The database
 * keeps only keys; `publicUrl` turns a key into the address a browser loads.
 */
export interface StorageProvider {
  /** Stores `data` under `key`. Keys are bare file names (`imageKeySchema`). */
  save(key: string, data: Buffer, contentType: string): Promise<void>;
  /** The file under `key`. Rejects when there is none. */
  read(key: string): Promise<Buffer>;
  /** Deletes the file under `key`. A file that is not there is not an error. */
  delete(key: string): Promise<void>;
  /** The address a browser loads the file from. */
  publicUrl(key: string): string;
}

/** Injection token: `@Inject(STORAGE_PROVIDER) storage: StorageProvider`. */
export const STORAGE_PROVIDER = Symbol('STORAGE_PROVIDER');

/** The path the stored files are served under (same origin, so the web app's `/api` rewrite applies). */
export const UPLOADS_ROUTE = '/api/uploads';
