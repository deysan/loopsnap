import { z } from 'zod';

/** PostgreSQL cannot store the NUL character in a text; unchecked, it ends as a server error. */
export const isStorable = (text: string) => !text.includes('\0');

/** Something other than spaces. PostgreSQL also counts U+0085 as a space, `\s` and `trim` do not. */
const NOT_BLANK = /[^\s\u0085]/;

type TextOptions = {
  /** What the text is, at the start of a message: "Caption". */
  name: string;
  /** Longest text, counted after trimming. */
  maxLength: number;
};

type RequiredTextOptions = TextOptions & {
  /** Shown when nothing was written. */
  blank: string;
};

/** Not too long, and storable in PostgreSQL. */
const limited = (text: z.ZodString, { name, maxLength }: TextOptions) =>
  text
    .max(maxLength, `${name} is too long`)
    .refine(isStorable, `${name} has a character that is not allowed`);

/** A text the user has to write: trimmed, not blank, not too long, and storable in PostgreSQL. */
export const requiredText = ({ blank, ...options }: RequiredTextOptions) =>
  limited(z.string().trim().regex(NOT_BLANK, blank), options);

/** A text the user may leave out: as `requiredText`, but every blank text becomes `''`. */
export const optionalText = (options: TextOptions) =>
  limited(
    z
      .string()
      .trim()
      .overwrite((text) => (NOT_BLANK.test(text) ? text : '')),
    options,
  );
