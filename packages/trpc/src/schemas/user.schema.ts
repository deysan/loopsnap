import { z } from 'zod';

/** The signed-in user, as `GET /api/me` answers. */
export const meSchema = z.object({
  id: z.string().min(1),
  name: z.string(),
  email: z.email(),
  /** Address of the profile picture (same origin, under `/api`); null when the user has none. */
  image: z.string().min(1).nullable(),
});

export type Me = z.infer<typeof meSchema>;
