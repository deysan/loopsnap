/** Counts while it reads: `Content-Length` can be missing or wrong. */
export async function readAtMost(response: Response, limit: number): Promise<Buffer | 'too_large'> {
  const chunks: Uint8Array[] = [];
  let length = 0;
  // The type of the stream in Node does not say what it holds.
  const stream = (response.body ?? []) as AsyncIterable<Uint8Array>;
  // Leaving the loop early also ends the download.
  for await (const chunk of stream) {
    length += chunk.byteLength;
    if (length > limit) return 'too_large';
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** The body of an answer, or undefined when it is not JSON or was too large. */
export function parseJson(text: Buffer | 'too_large'): unknown {
  if (text === 'too_large') return undefined;
  try {
    return JSON.parse(text.toString('utf8'));
  } catch {
    return undefined;
  }
}
