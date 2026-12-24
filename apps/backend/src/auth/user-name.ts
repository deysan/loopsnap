import { userNameSchema } from '@repo/trpc/schemas';
import { APIError } from 'better-auth/api';

/**
 * Better Auth stores a name of any length. Ours follows the rule of the profile
 * (`users.updateProfile`), whichever endpoint writes it, and is stored trimmed: the spaces around a
 * name do not count towards its limit.
 *
 * @throws APIError (400) for a name that is too short, too long or cannot be stored.
 */
export function withValidName<User extends { name?: unknown }>(user: User): User {
  // The write is not about the name.
  if (user.name === undefined) return user;

  const name = userNameSchema.safeParse(user.name);
  if (!name.success) {
    throw new APIError('BAD_REQUEST', { message: name.error.issues[0]?.message ?? 'Invalid name' });
  }
  return { ...user, name: name.data };
}
