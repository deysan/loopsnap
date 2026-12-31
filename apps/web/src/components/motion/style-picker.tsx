import type { AnimationPreset } from '@repo/trpc/schemas';
import { useId } from 'react';

import { MOTION_STYLES } from '@/lib/motion/styles';

type StylePickerProps = {
  value: AnimationPreset;
  onChange: (preset: AnimationPreset) => void;
  isAvailable: (preset: AnimationPreset) => boolean;
};

/**
 * The styles of a loop as native radio buttons: Tab reaches one of them, the arrow keys the others,
 * and they skip a style that is not available.
 */
export function StylePicker({ value, onChange, isAvailable }: StylePickerProps) {
  const id = useId();

  return (
    <div role="radiogroup" aria-labelledby={id} className="grid gap-1.5">
      <p id={id} className="font-medium">
        Style
      </p>
      {MOTION_STYLES.map(({ preset, name, description }) => {
        const isOff = !isAvailable(preset);
        return (
          <label
            key={preset}
            className="flex cursor-pointer items-center gap-2.5 rounded-lg border px-2.5 py-2 has-checked:border-primary has-checked:bg-muted has-focus-visible:ring-3 has-focus-visible:ring-ring/50 has-disabled:cursor-not-allowed has-disabled:opacity-60"
          >
            <input
              type="radio"
              name={id}
              value={preset}
              checked={preset === value}
              // The chosen one stays reachable: the keyboard could not enter the group without it.
              disabled={isOff && preset !== value}
              onChange={() => onChange(preset)}
              className="size-4 shrink-0 accent-primary outline-none"
            />
            <span className="min-w-0">
              <span className="font-medium">{name}</span>{' '}
              <span className="block text-xs text-muted-foreground">
                {isOff ? 'Not available' : description}
              </span>
            </span>
          </label>
        );
      })}
    </div>
  );
}
