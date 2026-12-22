'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * A `blob:` address for the file last given to `setFile`, to show it without reading it into
 * memory again (a data URL would copy the whole photo into a base64 string). The previous address
 * is revoked when the file changes or is cleared, and the last one when the component unmounts,
 * so the browser can free the file.
 *
 * The address is made in the event that picks the file, not in an effect, so React's Strict Mode
 * (which runs effects twice) never revokes an address that is still on screen.
 */
export function useObjectUrl(): [url: string | null, setFile: (file: File | null) => void] {
  const current = useRef<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);

  const setFile = useCallback((file: File | null) => {
    if (current.current) URL.revokeObjectURL(current.current);
    current.current = file ? URL.createObjectURL(file) : null;
    setUrl(current.current);
  }, []);

  useEffect(
    () => () => {
      if (current.current) URL.revokeObjectURL(current.current);
      current.current = null;
    },
    [],
  );

  return [url, setFile];
}
