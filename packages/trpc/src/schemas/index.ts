// Files of this package import each other by package name, never relatively: the backend's
// emitting type check rejects a relative `.ts` import, and Node cannot run a `.js` one from
// source (docs/stack.md, "Shared contracts package").
export * from '@repo/trpc/schemas/comment';
export * from '@repo/trpc/schemas/media';
export * from '@repo/trpc/schemas/post';
export * from '@repo/trpc/schemas/user';
