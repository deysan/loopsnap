import { userNameSchema } from '@repo/trpc/schemas';
import { APIError } from 'better-auth/api';

/**
 * Better Auth stores a name of any length. Ours follows the rule of the profile
 * (`users.updateProfile`), whichever endpoint writes it, and is stored trimmed: the spaces around a
 * name do not count towards its limit.
 *
 * @returns what a `databaseHooks` function changes: only the name, or nothing when the write is not
 *   about it.
 * @throws APIError (400) for a name that is too short, too long or cannot be stored.
 */
export function checkName(user: { name?: unknown }): { data: { name: string } } | undefined {
  if (user.name === undefined) return undefined;

  const name = userNameSchema.safeParse(user.name);
  if (!name.success) {
    throw new APIError('BAD_REQUEST', { message: name.error.issues[0]?.message ?? 'Invalid name' });
  }
  return { data: { name: name.data } };
}
