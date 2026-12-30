// What `pnpm dev` runs after each build: the API and the worker, as two processes like in production.
// `nest start --watch` can restart only one program, and a second one would delete the `dist` of the
// first. Each process also restarts when @repo/trpc is built again (ADR 0008), and when one crashes the
// other goes on.
import { spawn } from 'node:child_process';

const NODE_OPTIONS = [
  '--watch-path=../../packages/trpc/dist',
  '--watch-preserve-output',
  '--enable-source-maps',
];

const children = ['dist/main.js', 'dist/worker.js'].map((entry) =>
  spawn(process.execPath, [...NODE_OPTIONS, entry], { cwd: import.meta.dirname, stdio: 'inherit' }),
);

// The terminal sends Ctrl+C to all of them. This process waits, and ends when both have ended.
process.on('SIGINT', () => {});
process.on('SIGTERM', () => {
  for (const child of children) child.kill('SIGTERM');
});
