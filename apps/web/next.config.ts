import type { NextConfig } from 'next';

import { resolveApiUrl } from './src/lib/api-url';

const apiUrl = resolveApiUrl(process.env);

const nextConfig: NextConfig = {
  // Next.js writes an AGENTS.md during `next dev` with rules for coding agents, including
  // following its upgrade reminders. This repo's agent rules live in CLAUDE.md, and versions
  // change only through docs/stack.md and a ticket, so both generators are off.
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
  // The browser calls only this app's origin; the Next.js server forwards `/api/*` to the backend.
  // Same origin: the session cookie needs no CORS or cross-site settings.
  rewrites: () => Promise.resolve([{ source: '/api/:path*', destination: `${apiUrl}/api/:path*` }]),
};

export default nextConfig;
