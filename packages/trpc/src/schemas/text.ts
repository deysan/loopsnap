import { z } from 'zod';

type RequiredTextOptions = {
  /** What the text is, at the start of a message: "Caption". */
  name: string;
  /** Shown when nothing was written. */
  blank: string;
  /** Longest text, counted after trimming. */
  maxLength: number;
};

/** A text the user has to write: trimmed, not blank, not too long, and storable in PostgreSQL. */
export const requiredText = ({ name, blank, maxLength }: RequiredTextOptions) =>
  z
    .string()
    .trim()
    // Not `min(1)`: PostgreSQL also counts U+0085 as a space, `trim` does not.
    .regex(/[^\s\u0085]/, blank)
    .max(maxLength, `${name} is too long`)
    // PostgreSQL cannot store this character in a text.
    .refine((text) => !text.includes('\0'), `${name} has a character that is not allowed`);
