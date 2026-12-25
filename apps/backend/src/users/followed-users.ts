import { eq } from 'drizzle-orm';
import { unionAll } from 'drizzle-orm/pg-core';

import { user } from '../auth/auth.schema.js';
import type { Database } from '../database/database.tokens.js';
import { follow } from './users.schema.js';

/**
 * A subquery with the ids of the users whom the reader follows, and the reader's own: whose posts
 * and stories they see on the home page. For `inArray(table.userId, …)`.
 *
 * One list on purpose, not `user_id = reader or user_id in (…)`: with an `or` PostgreSQL cannot
 * start from the authors, and would read everybody's rows for a reader who follows nobody.
 */
export function followedAndSelf(db: Database, readerId: string) {
  return unionAll(
    db.select({ id: follow.followingId }).from(follow).where(eq(follow.followerId, readerId)),
    db.select({ id: user.id }).from(user).where(eq(user.id, readerId)),
  );
}
