'use client';

import { MoonIcon, SunIcon } from 'lucide-react';
import { useTheme } from 'next-themes';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

const THEMES = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
] as const;

/**
 * Menu to choose the light, dark or system theme. The icon is swapped by CSS (`dark:`), not by
 * the theme value, so the server and the first client render produce the same markup. The menu
 * only opens after hydration, when `theme` is known, so the checked item is always right. Base UI
 * keeps a menu open after a radio choice by default; this one closes, like a plain menu item.
 *
 * It closes without the fade-out: Base UI keeps a closing popup mounted until its exit animation
 * ends, and with it the hidden focus-trap guards (`tabindex="0"` with `aria-hidden`), which axe
 * reports as `aria-hidden-focus`. The theme change itself is the feedback that the choice worked.
 */
export function ThemeToggle() {
  const { theme, setTheme } = useTheme();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="outline" size="icon" aria-label="Toggle theme" />}
      >
        <SunIcon
          aria-hidden
          className="scale-100 rotate-0 transition-transform dark:scale-0 dark:-rotate-90"
        />
        <MoonIcon
          aria-hidden
          className="absolute scale-0 rotate-90 transition-transform dark:scale-100 dark:rotate-0"
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto data-closed:animate-none!">
        <DropdownMenuRadioGroup value={theme} onValueChange={(value: string) => setTheme(value)}>
          {THEMES.map(({ value, label }) => (
            <DropdownMenuRadioItem key={value} value={value} closeOnClick>
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
