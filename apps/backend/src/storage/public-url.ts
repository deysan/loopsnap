/**
 * The address a browser loads a stored file from, given its storage key. One function, so the
 * storage provider of T-6.4 (local disk now, S3 or a CDN later) can take it over without the
 * callers changing; the database keeps only the key.
 */
export function publicUrl(key: string): string {
  return `/uploads/${encodeURIComponent(key)}`;
}
