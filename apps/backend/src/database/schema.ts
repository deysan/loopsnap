/**
 * The single list of database tables. Every feature schema is re-exported from here, and both
 * the app (`drizzle(pool, { schema })`) and drizzle-kit (`drizzle.config.ts`) read this file,
 * so a table can never be migrated without the typed query API knowing it, or the other way round.
 */
export * from '../animations/animations.schema.js';
export * from '../auth/auth.schema.js';
export * from '../comments/comments.schema.js';
export * from '../posts/posts.schema.js';
export * from '../stories/stories.schema.js';
export * from '../uploads/uploads.schema.js';
export * from '../users/users.schema.js';
