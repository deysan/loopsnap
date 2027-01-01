import { isAdultSchema, userNameSchema } from '@repo/trpc/schemas';
import { z } from 'zod';

// Matches Better Auth's default `maxPasswordLength`, so the limit shows up as a field error, not a server error.
export const PASSWORD_MAX_LENGTH = 128;
export const PASSWORD_MIN_LENGTH = 8;

// Trim first: autofill on phones often adds a trailing space, which would fail the email check.
const email = z.string().trim().pipe(z.email('Please enter a valid email address'));

const passwordMinMessage = `Password must be at least ${PASSWORD_MIN_LENGTH} characters`;

export const signupSchema = z
  .object({
    name: userNameSchema,
    email,
    password: z
      .string()
      .min(PASSWORD_MIN_LENGTH, passwordMinMessage)
      .max(PASSWORD_MAX_LENGTH, `Password must be at most ${PASSWORD_MAX_LENGTH} characters`),
    // `"" === ""` would pass the match check below, so an empty confirmation needs its own rule.
    confirmPassword: z.string().min(1, 'Please confirm your password'),
    isAdult: isAdultSchema,
  })
  // An empty confirmation already has an error above; skip it here so the field shows one message.
  .refine((data) => data.confirmPassword === '' || data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

// No upper bound on sign-in: a password that is too long simply does not match.
export const loginSchema = z.object({
  email,
  password: z.string().min(PASSWORD_MIN_LENGTH, passwordMinMessage),
});

/** What the form fields hold. */
export type SignupFormValues = z.input<typeof signupSchema>;
/** What the submit handler receives after validation (trimmed). */
export type SignupData = z.output<typeof signupSchema>;
export type LoginFormValues = z.input<typeof loginSchema>;
export type LoginData = z.output<typeof loginSchema>;
