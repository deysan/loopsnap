'use client';

import { ThemeProvider as NextThemesProvider } from 'next-themes';
import type { ReactNode } from 'react';

/**
 * Light, dark or system theme for the whole app. The choice is a `dark` class on `<html>` (the
 * `dark:` variant and the `.dark` tokens in globals.css read it), kept in localStorage. A small
 * inline script sets the class before the first paint, so there is no flash of the wrong theme.
 */
export function ThemeProvider({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
    >
      {children}
    </NextThemesProvider>
  );
}
