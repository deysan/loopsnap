import { DrizzleQueryError } from 'drizzle-orm';
import { DatabaseError } from 'pg';
import { describe, expect, it } from 'vitest';

import { describeError } from './describe-error.js';

const PROMPT = 'my secret garden\n    at night (garden.ts:1:1)\n    at the lake';

function driverError(): DatabaseError {
  const error = new DatabaseError(`invalid value "${PROMPT}"`, 100, 'error');
  error.code = '23514';
  error.constraint = 'animation_prompt_matches_preset';
  error.detail = `Failing row contains (${PROMPT}).`;
  return error;
}

const drizzleError = (cause: Error = driverError()) =>
  new DrizzleQueryError('insert into "animation" values ($1)', [PROMPT], cause);

/** Neither the prompt nor any part of it. */
function expectPrivate(text: string): void {
  for (const part of ['secret', 'night', 'lake', 'Failing row', 'params']) {
    expect(text).not.toContain(part);
  }
}

describe('describeError', () => {
  it.each([
    ['an error of Drizzle', drizzleError()],
    ['an error of the driver', driverError()],
    ['one that is the cause of another', new Error(`failed: ${PROMPT}`, { cause: drizzleError() })],
  ])('gives the code, the constraint and the place of %s', (_name, error) => {
    const text = describeError(error);

    expect(text).toMatch(/^Failed query: 23514 \(animation_prompt_matches_preset\)\n {4}at /);
    expect(text).toContain('describe-error.test.ts');
    expectPrivate(text);
  });

  it('has no stack when the message was changed after the stack was made', () => {
    const [longer, shorter, empty] = [drizzleError(), drizzleError(), drizzleError()];
    // V8 writes the stack when it is read for the first time.
    for (const error of [longer, shorter, empty]) expect(error.stack).toContain(PROMPT);
    longer.message += ' (Queue: animation)';
    shorter.message = shorter.message.slice(0, shorter.message.indexOf('secret'));
    empty.message = '';

    for (const error of [longer, shorter, empty]) {
      expect(describeError(error)).toBe('Failed query: 23514 (animation_prompt_matches_preset)');
    }
  });

  it('knows a failed query that was copied into a plain object', () => {
    const error = drizzleError();
    const copy = { ...error, message: error.message, stack: error.stack, queue: 'animation' };

    expect(describeError(copy)).toBe('Failed query: 23514 (animation_prompt_matches_preset)');
  });

  it('does not repeat a code or a constraint that looks like free text', () => {
    const error = driverError();
    error.code = PROMPT;
    error.constraint = PROMPT;

    const text = describeError(error);

    expect(text).toMatch(/^Failed query: without a code\n/);
    expectPrivate(text);
  });

  it('names a lost connection', () => {
    const cause = Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });

    expect(describeError(drizzleError(cause))).toMatch(/^Failed query: ECONNREFUSED\n/);
  });

  it('keeps the message and the stack of any other error', () => {
    const error = new Error('no such file', { cause: new Error('disk') });

    expect(describeError(error)).toBe(error.stack);
  });

  it('ends when an error is its own cause, and with things that are no errors', () => {
    const error = new Error('round');
    error.cause = error;

    expect(describeError(error)).toBe(error.stack);
    expect(describeError(PROMPT)).toBe('Unknown error');
    expect(describeError(undefined)).toBe('Unknown error');
  });
});
