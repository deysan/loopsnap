import { DrizzleQueryError } from 'drizzle-orm';
import { DatabaseError } from 'pg';

const CODE = /^\w{1,40}$/;
/** PostgreSQL cuts longer names off. */
const CONSTRAINT = /^\w{1,63}$/;

/**
 * What may be logged about an error. Of a failed query only the error code, the constraint and where it
 * happened: the message has the parameters, and the detail the whole row, which can hold a user's
 * prompt. Any other error keeps its message and its stack.
 */
export function describeError(error: unknown): string {
  const chain = causesOf(error);
  if (!chain.some(isFailedQuery)) {
    // Not `String(error)`: nobody knows what is in it.
    return error instanceof Error ? (error.stack ?? error.message) : 'Unknown error';
  }
  const code = find(chain, 'code', CODE) ?? 'without a code';
  const constraint = find(chain, 'constraint', CONSTRAINT);
  const title = `Failed query: ${code}${constraint ? ` (${constraint})` : ''}`;
  return `${title}${error instanceof Error ? placeOf(error) : ''}`;
}

/** The error, its cause, the cause of that, and so on. */
function causesOf(error: unknown): object[] {
  const chain = new Set<object>();
  let next = error;
  while (typeof next === 'object' && next !== null && !chain.has(next)) {
    chain.add(next);
    next = 'cause' in next ? next.cause : undefined;
  }
  return [...chain];
}

/** Also a copy of such an error in a plain object: pg-boss makes them for its `error` event. */
const isFailedQuery = (error: object) =>
  error instanceof DrizzleQueryError ||
  error instanceof DatabaseError ||
  'params' in error ||
  'severity' in error;

function find(chain: object[], name: string, pattern: RegExp): string | undefined {
  return chain
    .map((error) => (error as Record<string, unknown>)[name])
    .find((value): value is string => typeof value === 'string' && pattern.test(value));
}

/**
 * The stack without the message at its start. Cut by the length of the message, not at the first line
 * that looks like a place in the code: a prompt can look like that, too.
 */
function placeOf({ message, stack = '' }: Error): string {
  const start = message === '' ? -1 : stack.indexOf(message);
  const place = stack.slice(start + message.length);
  // Anything else means that the message was changed later, so the stack still has the old one.
  return start >= 0 && place.startsWith('\n    at ') ? place : '';
}
