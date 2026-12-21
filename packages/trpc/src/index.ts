import type { inferRouterInputs, inferRouterOutputs } from '@trpc/server';

import type { AppRouter } from './server/server.js';

/**
 * The backend's tRPC router type. Import it with `import type` only: the generated router is a
 * type source with placeholder resolvers, never runtime code.
 */
export type { AppRouter };

/** Input types of every procedure, e.g. `RouterInputs['posts']['create']`. */
export type RouterInputs = inferRouterInputs<AppRouter>;

/** Output types of every procedure, e.g. `RouterOutputs['posts']['findAll']`. */
export type RouterOutputs = inferRouterOutputs<AppRouter>;
