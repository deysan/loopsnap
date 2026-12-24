import { z } from 'zod';

/** PostgreSQL cannot store the NUL character in a text; unchecked, it ends as a server error. */
export const isStorable = (text: string) => !text.includes('\0');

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
    .refine(isStorable, `${name} has a character that is not allowed`);
