import { boolean, index, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

import { createdAt, updatedAt } from '../database/columns.js';

/**
 * Better Auth's core tables (better-auth 1.7, email and password). Table and field names are
 * the library's model names; the library checks this schema against its own model on the first
 * request and refuses to run if a table or column is missing.
 *
 * Ids are text: Better Auth generates them. Timestamps keep the time zone. Defaults exist both
 * in TypeScript (the library fills them on insert) and in SQL (rows written by hand or by seed
 * scripts get them too).
 */

export const user = pgTable(
  'user',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    // Better Auth lower-cases emails before it writes or looks them up.
    email: text('email').notNull().unique(),
    emailVerified: boolean('email_verified').notNull().default(false),
    image: text('image'),
    // Ours, not Better Auth's: the profile. Sign-up leaves them empty, and only `users/` reads them.
    bio: text('bio'),
    website: text('website'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  // Is a stored file still somebody's picture? File cleanup asks before it deletes one.
  (table) => [index('user_image_idx').on(table.image)],
);

/** One row per signed-in device. Deleting a row signs that device out. */
export const session = pgTable(
  'session',
  {
    id: text('id').primaryKey(),
    // Opaque random value; the cookie carries it with an HMAC signature.
    token: text('token').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index('session_user_id_idx').on(table.userId)],
);

/**
 * A way to sign in. For email and password, `providerId` is `credential` and `password` holds
 * the hash; OAuth providers (not used yet) keep their tokens here.
 */
export const account = pgTable(
  'account',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at', { withTimezone: true }),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at', { withTimezone: true }),
    scope: text('scope'),
    password: text('password'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index('account_user_id_idx').on(table.userId)],
);

/** Short-lived values such as email verification and password reset tokens. */
export const verification = pgTable(
  'verification',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index('verification_identifier_idx').on(table.identifier)],
);
