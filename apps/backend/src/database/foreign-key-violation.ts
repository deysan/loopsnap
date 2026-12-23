import { DrizzleQueryError } from 'drizzle-orm';
import { DatabaseError } from 'pg';

const FOREIGN_KEY_VIOLATION = '23503';

/**
 * Did a query fail because the row that this foreign key points to does not exist? Name the
 * constraint: a table can have several, and only some of them are the client's mistake.
 */
export function violatesForeignKey(error: unknown, constraint: string): boolean {
  // Drizzle wraps the driver's error.
  const cause = error instanceof DrizzleQueryError ? error.cause : undefined;
  return (
    cause instanceof DatabaseError &&
    cause.code === FOREIGN_KEY_VIOLATION &&
    cause.constraint === constraint
  );
}
