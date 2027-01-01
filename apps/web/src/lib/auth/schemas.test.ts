import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { loginSchema, signupSchema } from './schemas';

const validSignup = {
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  password: 'password123',
  confirmPassword: 'password123',
  isAdult: true,
};

const ADULT_REQUIRED = 'You must confirm that you are 18 or older to sign up';

/** Field name → messages, or `{}` when the input is valid. */
function fieldErrors(schema: z.ZodType, input: unknown) {
  const result = schema.safeParse(input);
  return result.success ? {} : z.flattenError(result.error).fieldErrors;
}

describe('signupSchema', () => {
  it('accepts valid data and trims the name and the email', () => {
    expect(
      signupSchema.parse({ ...validSignup, name: '  Ada Lovelace ', email: ' ada@example.com  ' }),
    ).toEqual(validSignup);
  });

  it('reports every field of an empty form', () => {
    expect(
      fieldErrors(signupSchema, {
        name: '',
        email: '',
        password: '',
        confirmPassword: '',
        isAdult: false,
      }),
    ).toEqual({
      name: ['Name must be at least 2 characters'],
      email: ['Please enter a valid email address'],
      password: ['Password must be at least 8 characters'],
      confirmPassword: ['Please confirm your password'],
      isAdult: [ADULT_REQUIRED],
    });
  });

  it.each([
    ['a one-letter name', { name: 'A' }],
    ['a name of spaces only', { name: '   ' }],
  ])('rejects %s', (_case, override) => {
    expect(fieldErrors(signupSchema, { ...validSignup, ...override })).toEqual({
      name: ['Name must be at least 2 characters'],
    });
  });

  it('allows a name of 100 characters, not one more', () => {
    const named = (length: number) =>
      fieldErrors(signupSchema, { ...validSignup, name: 'n'.repeat(length) });

    expect(named(100)).toEqual({});
    expect(named(101)).toEqual({ name: ['Name must be at most 100 characters'] });
  });

  it.each(['not-an-email', 'ada@', '@example.com', 'ada example@example.com'])(
    'rejects the email %j',
    (value) => {
      expect(fieldErrors(signupSchema, { ...validSignup, email: value })).toEqual({
        email: ['Please enter a valid email address'],
      });
    },
  );

  it('accepts a password of exactly 8 characters and rejects 7', () => {
    expect(
      fieldErrors(signupSchema, {
        ...validSignup,
        password: 'pass1234',
        confirmPassword: 'pass1234',
      }),
    ).toEqual({});
    expect(
      fieldErrors(signupSchema, {
        ...validSignup,
        password: 'short12',
        confirmPassword: 'short12',
      }),
    ).toEqual({ password: ['Password must be at least 8 characters'] });
  });

  it('accepts a password of 128 characters and rejects 129', () => {
    const max = 'a'.repeat(128);
    const tooLong = 'a'.repeat(129);
    expect(
      fieldErrors(signupSchema, { ...validSignup, password: max, confirmPassword: max }),
    ).toEqual({});
    expect(
      fieldErrors(signupSchema, { ...validSignup, password: tooLong, confirmPassword: tooLong }),
    ).toEqual({ password: ['Password must be at most 128 characters'] });
  });

  it('reports a mismatch on the confirmation only', () => {
    expect(fieldErrors(signupSchema, { ...validSignup, confirmPassword: 'password124' })).toEqual({
      confirmPassword: ['Passwords do not match'],
    });
  });

  it('reports an empty confirmation with one message, not two', () => {
    expect(fieldErrors(signupSchema, { ...validSignup, confirmPassword: '' })).toEqual({
      confirmPassword: ['Please confirm your password'],
    });
  });

  it('still reports a mismatch when another field is invalid', () => {
    expect(
      fieldErrors(signupSchema, { ...validSignup, name: 'A', confirmPassword: 'password124' }),
    ).toEqual({
      name: ['Name must be at least 2 characters'],
      confirmPassword: ['Passwords do not match'],
    });
  });

  it('reports an open age on that field only', () => {
    expect(fieldErrors(signupSchema, { ...validSignup, isAdult: false })).toEqual({
      isAdult: [ADULT_REQUIRED],
    });
  });

  it('still reports a mismatch when the age is open', () => {
    expect(
      fieldErrors(signupSchema, {
        ...validSignup,
        confirmPassword: 'password124',
        isAdult: false,
      }),
    ).toEqual({
      confirmPassword: ['Passwords do not match'],
      isAdult: [ADULT_REQUIRED],
    });
  });
});

describe('loginSchema', () => {
  it('accepts valid data and trims the email', () => {
    expect(loginSchema.parse({ email: ' ada@example.com ', password: 'password123' })).toEqual({
      email: 'ada@example.com',
      password: 'password123',
    });
  });

  it('reports both fields of an empty form', () => {
    expect(fieldErrors(loginSchema, { email: '', password: '' })).toEqual({
      email: ['Please enter a valid email address'],
      password: ['Password must be at least 8 characters'],
    });
  });

  it('rejects an invalid email', () => {
    expect(fieldErrors(loginSchema, { email: 'ada@', password: 'password123' })).toEqual({
      email: ['Please enter a valid email address'],
    });
  });

  it('rejects a short password', () => {
    expect(fieldErrors(loginSchema, { email: 'ada@example.com', password: 'short' })).toEqual({
      password: ['Password must be at least 8 characters'],
    });
  });

  it('does not cap the password length', () => {
    expect(
      fieldErrors(loginSchema, { email: 'ada@example.com', password: 'a'.repeat(200) }),
    ).toEqual({});
  });
});
