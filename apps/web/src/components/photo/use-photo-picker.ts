'use client';

import { useState } from 'react';

import { checkPhoto } from '@/lib/photo/schemas';

import { useObjectUrl } from './use-object-url';

/**
 * The state behind a "pick a photo, see it, maybe remove it" part of a form. The form keeps the
 * file (`onChange`); this hook keeps what is shown: the preview's address, or why a picked file
 * was refused. A refused file never reaches the form.
 */
export function usePhotoPicker(onChange: (photo: File | null) => void) {
  const [previewUrl, setPreviewFile] = useObjectUrl();
  const [error, setError] = useState<string | null>(null);

  const select = (file: File) => {
    const problem = checkPhoto(file);
    setError(problem);
    if (problem) return;
    onChange(file);
    setPreviewFile(file);
  };

  const clear = () => {
    setError(null);
    onChange(null);
    setPreviewFile(null);
  };

  return { previewUrl, error, select, clear };
}
